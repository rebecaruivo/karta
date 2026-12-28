"""Testes do worker de imagens (sem rede, sem modelo, sem banco). Uso: python3 worker/testar_imagens.py"""

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import imagens as w  # noqa: E402

falhas = 0


def conferir(ok: bool, msg: str) -> None:
    global falhas
    print(("✓ " if ok else "✗ ") + msg)
    if not ok:
        falhas += 1


print("— Lógica")
conferir(w.rotulo({"gloss": "banco", "sentido": "assento", "significado": None}) == "banco (assento)", "o juiz recebe a palavra com o sentido")
conferir(w.pedido_termos([{"chave": "img:1", "gloss": "banco", "sentido": "assento", "significado": "banco"}]) == "- id img:1: banco (assento)",
         "o pedido de termos usa a chave como id e não repete o significado igual")
conferir(w.tres_melhores([0.1, 0.9, 0.5, 0.7, 0.2]) == [1, 3, 2], "as 3 fotos de maior nota, da maior para a menor")

fotos = [{"id": 100 + i, "url": f"u{i}", "miniatura": "m", "pagina": "p", "fotografo": f"F{i}", "fotografo_url": None, "alt": ""} for i in range(5)]


class Falso:
    def __init__(self, indice):
        self.indice, self.vistas = indice, []

    def buscar_fotos(self, termo):
        return fotos

    def notas(self, termo, fs):
        return [0.1, 0.9, 0.5, 0.7, 0.2]

    def julgar(self, rotulo, fs):
        self.vistas.append([f["url"] for f in fs])
        return self.indice, "ok", w.Uso(3000, 20)


d = Falso(0)
e = w.escolher_foto({"gloss": "banco", "sentido": "assento"}, "park bench", d)
conferir(d.vistas[0] == ["u1", "u3", "u2"], "o juiz vê só as 3 fotos de maior nota")
conferir(e.foto["id"] == 101 and e.foto["fotografo"] == "F1" and e.termo == "park bench", "a foto escolhida vem com o crédito do fotógrafo")
conferir(w.escolher_foto({"gloss": "talvez"}, "maybe", Falso(None)).foto is None, "juiz responde 'nenhuma': sem foto")


class SemFotos(Falso):
    def buscar_fotos(self, termo):
        return []


s = SemFotos(0)
conferir(w.escolher_foto({"gloss": "x"}, "x", s).foto is None and not s.vistas, "busca vazia: sem foto e sem chamar o juiz")

print("\n— Rodada (com um banco de mentira)")


class BancoFalso:
    def __init__(self):
        self.gravadas, self.erros = [], []


banco = BancoFalso()
w.gravar = lambda conn, p, e, uso: banco.gravadas.append((p["chave"], e.foto and e.foto["id"], uso))
w.marcar_erro = lambda conn, p, erro: banco.erros.append(p["chave"])


class Rodada(Falso):
    def termos(self, palavras):
        return {"img:a": "park bench"}, w.Uso(100, 10)

    def buscar_fotos(self, termo):
        if termo == "quebra":
            raise RuntimeError("Pexels fora do ar")
        if termo == "limite":
            raise w.LimitePexels()
        return fotos


palavras = [{"chave": "img:a", "gloss": "banco", "sentido": "assento", "significado": None},
            {"chave": "img:b", "gloss": "quebra", "sentido": None, "significado": None},
            {"chave": "img:c", "gloss": "limite", "sentido": None, "significado": None},
            {"chave": "img:d", "gloss": "nunca chega", "sentido": None, "significado": None}]
r = w.processar(None, Rodada(0), palavras)
conferir(r == {"feitos": 1, "erros": 1}, "uma feita, uma com erro; a rodada para no limite da Pexels")
conferir([g[0] for g in banco.gravadas] == ["img:a"] and banco.erros == ["img:b"], "a de erro volta para a fila; a seguinte ao limite nem é tentada")
conferir(banco.gravadas[0][2].entrada == 3000 + 100 // 4, "o custo dos termos é dividido entre as palavras da rodada")

print("\n— Coerência com o site")
versao_js = re.search(r"VERSAO_IMAGEM = (\d+)", (w.RAIZ / "src/features/imagens/imagens.js").read_text(encoding="utf-8")).group(1)
conferir(int(versao_js) == w.PROMPTS["versao"], "a versão em src/features/imagens/imagens.js é a mesma de prompts-imagem.json")
max_js = re.search(r"MAX_TENTATIVAS = (\d+)", (w.RAIZ / "src/features/imagens/bancoImagens.js").read_text(encoding="utf-8")).group(1)
conferir(int(max_js) == w.MAX_TENTATIVAS, "o limite de tentativas é o mesmo no site e no worker")

print("\nTodos os testes passaram." if not falhas else f"\n{falhas} verificação(ões) falharam.")
sys.exit(1 if falhas else 0)
