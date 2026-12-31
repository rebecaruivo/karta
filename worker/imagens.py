"""Worker da faceta de imagem: roda no GitHub Actions (.github/workflows/imagens.yml).

Pega as palavras da fila (imagens_fila, no Postgres) e, para cada uma:
  termo de busca em inglês (Gemini, uma chamada para todas) → 5 fotos da Pexels →
  EmbeddingGemma 2 dá uma nota a cada foto contra o termo → as 3 melhores vão ao juiz (Gemini) →
  o juiz escolhe uma ou responde "nenhuma" → a escolha vai para imagens_geradas.

Por que aqui e não no site: o EmbeddingGemma 2 é aberto e de graça, mas não cabe nas funções da Vercel.
No protótipo (docs/processo.md), separar as 3 fotos com ele levou o juiz a 95% de acerto.

Variáveis (segredos do repositório): DATABASE_URL, PEXELS_API_KEY, GEMINI_API_KEY.
O EmbeddingGemma 2 é baixado do Hugging Face sem login (fica em cache entre as rodadas).
Uso local: python3 worker/imagens.py            (processa a fila)
           python3 worker/imagens.py --contar   (só diz quantas estão esperando; usado pelo workflow)
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PROMPTS = json.loads((RAIZ / "src" / "features" / "imagens" / "prompts-imagem.json").read_text(encoding="utf-8"))

FOTOS_BUSCADAS = 5
FOTOS_PARA_O_JUIZ = 3
LOTE = 40                 # palavras por rodada (a Pexels permite 200 buscas por hora)
MAX_TENTATIVAS = 3        # igual a src/features/imagens/bancoImagens.js
# Em ordem de preferência. O alias "gemini-flash-lite-latest" não é aceito pela API em Python (404),
# então vêm primeiro os ids explícitos; o primeiro que responder fica para a rodada inteira.
MODELOS_JUIZ = [m.strip() for m in os.environ.get("GEMINI_JUDGE_MODEL", "gemini-3.1-flash-lite,gemini-3.5-flash-lite,gemini-flash-lite-latest").split(",") if m.strip()]
MODELO_JUIZ = MODELOS_JUIZ[0]  # atualizado para o modelo que de fato respondeu (é o que vai para o banco)
MODELO_EMBEDDING = "google/embeddinggemma-2"


@dataclass
class Uso:
    """Tokens gastos com o Gemini (o custo em dinheiro é calculado no painel, com a tabela de preços)."""
    entrada: int = 0
    saida: int = 0

    def somar(self, outro: "Uso") -> "Uso":
        return Uso(self.entrada + outro.entrada, self.saida + outro.saida)


@dataclass
class Escolha:
    foto: dict | None
    motivo: str
    termo: str
    uso: Uso = field(default_factory=Uso)


class LimitePexels(Exception):
    """A Pexels respondeu 429 (limite por hora): o resto da fila fica para a próxima rodada."""


# ── Lógica pura (testada em worker/testar_imagens.py, sem rede) ──────────────

def rotulo(palavra: dict) -> str:
    base = palavra.get("significado") or palavra["gloss"]
    return f"{base} ({palavra['sentido']})" if palavra.get("sentido") else base


def pedido_termos(palavras: list[dict]) -> str:
    linhas = []
    for p in palavras:
        extra = f" ({p['sentido']})" if p.get("sentido") else ""
        sig = p.get("significado")
        if sig and sig != p["gloss"]:
            extra += f" · significado: {sig}"
        linhas.append(f"- id {p.get('_n', p['chave'])}: {p['gloss']}{extra}")
    return "\n".join(linhas)


def tres_melhores(notas: list[float]) -> list[int]:
    """Índices das 3 fotos de maior nota, da maior para a menor."""
    return sorted(range(len(notas)), key=lambda i: -notas[i])[:FOTOS_PARA_O_JUIZ]


def metadados(f: dict) -> dict:
    """O que fica guardado e vai para a carta: endereço e crédito, não o arquivo."""
    return {k: f.get(k) for k in ("id", "url", "miniatura", "pagina", "fotografo", "fotografo_url", "alt")}


def escolher_foto(palavra: dict, termo: str, deps) -> Escolha:
    """deps: buscar_fotos(termo) → [foto], notas(termo, fotos) → [float], julgar(rotulo, fotos) → (índice|None, motivo, Uso)."""
    fotos = deps.buscar_fotos(termo)[:FOTOS_BUSCADAS]
    if not fotos:
        return Escolha(None, "a busca não trouxe fotos", termo)
    ordem = tres_melhores(deps.notas(termo, fotos))
    indice, motivo, uso = deps.julgar(rotulo(palavra), [fotos[i] for i in ordem])
    foto = metadados(fotos[ordem[indice]]) if indice is not None else None
    return Escolha(foto, motivo, termo, uso)


# ── Dependências de produção ─────────────────────────────────────────────────

class Producao:
    def __init__(self):
        from google import genai
        self.genai = genai
        self.cliente = genai.Client(api_key=segredo("GEMINI_API_KEY"))
        self.chave_pexels = segredo("PEXELS_API_KEY")
        self._modelo_emb = None
        self._fotos_baixadas: dict[str, tuple[bytes, str]] = {}

    # Pexels
    def buscar_fotos(self, termo: str) -> list[dict]:
        url = f"https://api.pexels.com/v1/search?query={urllib.parse.quote(termo)}&per_page={FOTOS_BUSCADAS}"
        req = urllib.request.Request(url, headers={"Authorization": self.chave_pexels, "User-Agent": "karta-worker"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                dados = json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                raise LimitePexels() from e
            raise
        return [{
            "id": f["id"], "url": f["src"]["medium"], "miniatura": f["src"]["small"], "pagina": f["url"],
            "fotografo": f["photographer"], "fotografo_url": f.get("photographer_url"), "alt": f.get("alt") or "",
        } for f in dados.get("photos", [])]

    def _baixar(self, url: str) -> tuple[bytes, str]:
        # Baixa uma vez só (com tempo-limite) e reaproveita no embedding e no juiz
        if url not in self._fotos_baixadas:
            req = urllib.request.Request(url, headers={"User-Agent": "karta-worker"})
            with urllib.request.urlopen(req, timeout=20) as r:
                self._fotos_baixadas[url] = (r.read(), r.headers.get("Content-Type", "image/jpeg"))
        return self._fotos_baixadas[url]

    # EmbeddingGemma 2 (no processador: float32 é bem mais rápido que bfloat16)
    def notas(self, termo: str, fotos: list[dict]) -> list[float]:
        if self._modelo_emb is None:
            import torch
            from sentence_transformers import SentenceTransformer
            self._modelo_emb = SentenceTransformer(
                MODELO_EMBEDDING, config_kwargs={"audio_config": None},
                model_kwargs={"torch_dtype": torch.bfloat16 if torch.cuda.is_available() else torch.float32},
            )
        m = self._modelo_emb
        texto = m.encode([termo], prompt_name="SearchQuery")
        # A foto vai já aberta: passar a URL deixava o download por conta da biblioteca, sem tempo-limite
        from io import BytesIO
        from PIL import Image
        abertas = [Image.open(BytesIO(self._baixar(f["url"])[0])).convert("RGB") for f in fotos]
        imagens = m.encode([{"image": img} for img in abertas])
        return [float(x) for x in m.similarity(texto, imagens)[0]]

    # Gemini
    def _json(self, partes, instrucao: str, esquema: dict) -> tuple[dict, Uso]:
        global MODELO_JUIZ
        tipos = self.genai.types
        config = tipos.GenerateContentConfig(system_instruction=instrucao, response_mime_type="application/json",
                                             response_schema=esquema, temperature=0)
        candidatos = [MODELO_JUIZ] + [m for m in MODELOS_JUIZ if m != MODELO_JUIZ]
        for i, modelo in enumerate(candidatos):
            try:
                r = self.cliente.models.generate_content(model=modelo, contents=partes, config=config)
                MODELO_JUIZ = modelo
                break
            except Exception as e:
                # 404 = modelo não existe para esta chave; 429/500/503/504 = fora do ar agora. Tenta o próximo.
                codigo = getattr(e, "code", None)
                if i == len(candidatos) - 1 or codigo not in (404, 429, 500, 503, 504):
                    raise
                print(f"  {modelo} falhou ({codigo}); tentando {candidatos[i + 1]}")
        u = r.usage_metadata
        uso = Uso((u.prompt_token_count or 0) if u else 0, ((u.candidates_token_count or 0) + (u.thoughts_token_count or 0)) if u else 0)
        return json.loads(r.text), uso

    def termos(self, palavras: list[dict]) -> tuple[dict[str, str], Uso]:
        esquema = {"type": "OBJECT", "properties": {"termos": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
            "id": {"type": "STRING"}, "busca": {"type": "STRING"}}, "required": ["id", "busca"]}}}, "required": ["termos"]}
        # Ids curtos (1, 2, 3…): com a chave sha256 como id o modelo errava/abreviava e a busca caía no português
        numeradas = [{**p, "_n": i} for i, p in enumerate(palavras, start=1)]
        dados, uso = self._json(pedido_termos(numeradas), PROMPTS["termos"], esquema)
        por_n = {str(p["_n"]): p["chave"] for p in numeradas}
        termos = {por_n[str(t["id"]).strip()]: t["busca"].strip()[:60] for t in dados.get("termos", [])
                  if str(t.get("id", "")).strip() in por_n and t.get("busca", "").strip()}
        print(f"termos em inglês: {len(termos)} de {len(palavras)}")
        return termos, uso

    def julgar(self, rotulo_palavra: str, fotos: list[dict]):
        tipos = self.genai.types
        partes = [f"Palavra (sentido): {rotulo_palavra}\nFotos: {len(fotos)}"]
        for i, f in enumerate(fotos, start=1):
            dados, mime = self._baixar(f["url"])
            partes += [f"Foto {i}:", tipos.Part.from_bytes(data=dados, mime_type=mime)]
        esquema = {"type": "OBJECT", "properties": {"foto": {"type": "INTEGER"}, "motivo": {"type": "STRING"}}, "required": ["foto", "motivo"]}
        r, uso = self._json(partes, PROMPTS["juiz"], esquema)
        n = r.get("foto")
        indice = n - 1 if isinstance(n, int) and 1 <= n <= len(fotos) else None
        return indice, str(r.get("motivo", ""))[:300], uso


def segredo(nome: str) -> str:
    """Lê um segredo do ambiente sem espaços nem quebra de linha nas pontas
    (colar no GitHub costuma trazer um Enter no fim, e o psycopg recusa "sslmode=require\\n")."""
    return os.environ[nome].strip()


# ── Banco ────────────────────────────────────────────────────────────────────

def conectar():
    import psycopg
    return psycopg.connect(segredo("DATABASE_URL"), autocommit=True)


def pendentes(conn, limite: int = LOTE) -> list[dict]:
    import psycopg
    with conn.cursor() as c:
        try:
            c.execute("""SELECT chave, gloss, sentido, significado FROM imagens_fila
                     WHERE status = 'pendente' AND tentativas < %s ORDER BY criado_em LIMIT %s""", (MAX_TENTATIVAS, limite))
        except psycopg.errors.UndefinedTable:
            return []  # o site ainda não criou a fila (nenhum baralho com imagem até agora)
        return [dict(zip(("chave", "gloss", "sentido", "significado"), linha)) for linha in c.fetchall()]


def gravar(conn, p: dict, e: Escolha, uso: Uso) -> None:
    with conn.cursor() as c:
        c.execute("""INSERT INTO imagens_geradas (chave, gloss, sentido, termo_busca, foto, motivo, embedding, modelo_juiz, tokens_entrada, tokens_saida)
                     VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (chave) DO NOTHING""",
                  (p["chave"], p["gloss"], p.get("sentido"), e.termo, json.dumps(e.foto) if e.foto else None, e.motivo,
                   MODELO_EMBEDDING, MODELO_JUIZ, uso.entrada, uso.saida))
        c.execute("UPDATE imagens_fila SET status = 'feito', atualizado_em = now() WHERE chave = %s", (p["chave"],))


def marcar_erro(conn, p: dict, erro: str) -> None:
    with conn.cursor() as c:
        c.execute("""UPDATE imagens_fila SET tentativas = tentativas + 1, erro = %s, atualizado_em = now(),
                     status = CASE WHEN tentativas + 1 >= %s THEN 'erro' ELSE 'pendente' END WHERE chave = %s""",
                  (erro[:300], MAX_TENTATIVAS, p["chave"]))


# ── Rodada ───────────────────────────────────────────────────────────────────

def processar(conn, deps, palavras: list[dict]) -> dict:
    """Uma rodada: termos para todas, depois uma por vez. Para na Pexels se o limite por hora estourar."""
    feitos = erros = 0
    try:
        termos, uso_termos = deps.termos(palavras)
    except Exception as e:  # sem termos, busca pelo próprio texto
        print(f"termos de busca falharam ({e}); usando o português")
        termos, uso_termos = {}, Uso()
    # O custo dos termos é dividido entre as palavras da rodada
    parte = Uso(uso_termos.entrada // max(len(palavras), 1), uso_termos.saida // max(len(palavras), 1))
    for p in palavras:
        termo = termos.get(p["chave"]) or p.get("significado") or p["gloss"]
        try:
            t0 = time.time()
            print(f"… {p['gloss']} → {termo}")
            e = escolher_foto(p, termo, deps)
            gravar(conn, p, e, e.uso.somar(parte))
            feitos += 1
            print(f"✓ {p['gloss']}: {'foto ' + str(e.foto['id']) if e.foto else 'nenhuma'} ({time.time() - t0:.0f} s)")
        except LimitePexels:
            print("Limite por hora da Pexels: o resto fica para a próxima rodada.")
            break
        except Exception as e:
            erros += 1
            marcar_erro(conn, p, str(e))
            print(f"✗ {p['gloss']}: {e}")
    return {"feitos": feitos, "erros": erros}


def main() -> None:
    # Sem isto, no GitHub Actions o print só aparece quando o processo termina
    sys.stdout.reconfigure(line_buffering=True)
    conn = conectar()
    if "--contar" in sys.argv:
        print(len(pendentes(conn, 1000)))
        return
    palavras = pendentes(conn)
    if not palavras:
        print("Fila vazia.")
        return
    inicio = time.time()
    r = processar(conn, Producao(), palavras)
    print(f"\n{r['feitos']} feitas, {r['erros']} com erro, em {time.time() - inicio:.0f} s.")


if __name__ == "__main__":
    main()
