"""EmbeddingGemma 2 no lugar do Gemini Embedding 2, nas mesmas fotos e com os mesmos rótulos.

O EmbeddingGemma 2 é aberto e roda no seu computador (de graça, sem API): texto e imagem
caem no mesmo espaço de 768 dimensões, então dá para comparar a foto com o termo de busca.
Este script lê o JSON do protótipo, calcula as notas com ele e grava ao lado das notas do
Gemini (campos gemma2_en e gemma2_pt). Depois, `npm run avaliar:imagens` compara os dois.

Instalação (uma vez):
  pip install -U "sentence-transformers>=6.1" transformers pillow torch
  O modelo fica no Hugging Face (google/embeddinggemma-2). Se pedir login, aceite a licença
  na página do modelo e rode `hf auth login`.

Uso:
  python3 prototipos/embeddinggemma_imagens.py prototipos/imagens-2026-12-06.json
"""

import json
import os
import sys
import time

import torch
from sentence_transformers import SentenceTransformer

MODELO = "google/embeddinggemma-2"


def main() -> None:
    if len(sys.argv) < 2:
        print("Uso: python3 prototipos/embeddinggemma_imagens.py prototipos/imagens-AAAA-MM-DD.json")
        sys.exit(1)
    arquivo = sys.argv[1]
    with open(arquivo, encoding="utf-8") as f:
        dados = json.load(f)

    # Precisão: na placa de vídeo, bfloat16 é rápido; no processador (o caso do WSL sem GPU), a maioria
    # dos processadores não faz bfloat16 de forma nativa e ele fica lento. Ali, float32 é mais rápido,
    # usa o dobro de memória (~2 GB, folgado) e dá o mesmo resultado. Dá para forçar com KARTA_DTYPE.
    tem_gpu = torch.cuda.is_available()
    nome_dtype = os.environ.get("KARTA_DTYPE") or ("bfloat16" if tem_gpu else "float32")
    dtype = getattr(torch, nome_dtype)

    # Só texto + visão (440M parâmetros): o encoder de áudio não é carregado
    inicio = time.time()
    modelo = SentenceTransformer(MODELO, config_kwargs={"audio_config": None}, model_kwargs={"torch_dtype": dtype})
    print(f"Modelo carregado em {time.time() - inicio:.0f} s (dispositivo: {modelo.device}, precisão: {nome_dtype})")

    inicio = time.time()
    for i, p in enumerate(dados["palavras"], start=1):
        fotos = p["fotos"]
        if not fotos or all("gemma2_en" in (f.get("notas") or {}) for f in fotos):
            continue  # já feita numa rodada anterior
        t0 = time.time()
        print(f"[{i}/{len(dados['palavras'])}] {p['pt']}…", end=" ", flush=True)
        # Textos são buscas (SearchQuery); as fotos são o que é buscado, sem instrução
        textos = modelo.encode([p["en"], p["pt"]], prompt_name="SearchQuery")
        imagens = modelo.encode([{"image": f["imagem"]} for f in fotos])
        notas = modelo.similarity(textos, imagens)  # 2 x N: linha 0 = inglês, linha 1 = português
        for j, f in enumerate(fotos):
            f.setdefault("notas", {})
            f["notas"]["gemma2_en"] = float(notas[0][j])
            f["notas"]["gemma2_pt"] = float(notas[1][j])
        # Progresso salvo a cada palavra: se parar no meio, rodar de novo continua de onde parou
        with open(arquivo, "w", encoding="utf-8") as f:
            json.dump(dados, f, ensure_ascii=False, indent=2)
        print(f"ok ({time.time() - t0:.1f} s)")

    dados["embeddinggemma2"] = {"modelo": MODELO, "segundos": round(time.time() - inicio), "custo_usd": 0}
    with open(arquivo, "w", encoding="utf-8") as f:
        json.dump(dados, f, ensure_ascii=False, indent=2)
    print(f"\nNotas gravadas em {arquivo} ({dados['embeddinggemma2']['segundos']} s, custo zero: roda no seu computador).")
    print(f"Agora: npm run avaliar:imagens -- {arquivo} prototipos/rotulos-imagens.json")


if __name__ == "__main__":
    main()
