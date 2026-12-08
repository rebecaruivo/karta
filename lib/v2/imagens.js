// Faceta de imagem: o lado do site.
//
// Desenho validado no protótipo (docs/processo.md, 05 e 06/12), 40 palavras rotuladas às cegas:
//   1ª foto da Pexels 70% · Gemini Embedding 2 78% · juiz vendo as 5 fotos 88% ·
//   EmbeddingGemma 2 separa as 3 melhores + juiz decide 95%.
// O EmbeddingGemma 2 é aberto e roda de graça, mas não cabe nas funções da Vercel. Por isso a escolha
// acontece num worker no GitHub Actions (worker/imagens.py), fora do site:
//   1. o site consulta o banco de imagens (escolha já feita por alguém = na hora, custo zero);
//   2. o que falta entra na fila (imagens_fila) e o site dispara o worker;
//   3. o worker faz termo de busca → Pexels → EmbeddingGemma 2 → 3 melhores → juiz, e grava no banco;
//   4. o baralho busca de novo e completa as imagens (como os áudios, chegam alguns minutos depois).
import { createHash } from "node:crypto";

// Subir quando mudar o jeito de escolher: as escolhas antigas deixam de valer.
// Tem que ser igual ao "versao" de prompts-imagem.json, que o worker lê (um teste confere).
export const VERSAO_IMAGEM = 2; // 2: termos e juiz preferem o objeto sozinho, em close (as de moda vinham de editorial)

// Chave da escolha: o que a pessoa digitou + o sentido. A imagem não depende do idioma nem do nível:
// "banco (assento)" tem a mesma foto em mandarim e em francês.
const normal = (t) => String(t ?? "").normalize("NFC").trim().toLowerCase();
export const chaveImagem = ({ gloss, sense_hint }) =>
  "img:" + createHash("sha256").update(`v${VERSAO_IMAGEM}|${normal(gloss)}|${normal(sense_hint)}`).digest("hex").slice(0, 32);

// Dispara o worker no GitHub Actions (workflow_dispatch). Sem configuração, não faz nada:
// o agendamento do próprio workflow pega a fila depois.
export async function dispararWorker({ token = process.env.GH_WORKFLOW_TOKEN, repo = process.env.GH_REPO, fetchFn = fetch } = {}) {
  if (!token || !repo) return { disparado: false, motivo: "sem GH_WORKFLOW_TOKEN/GH_REPO" };
  const r = await fetchFn(`https://api.github.com/repos/${repo}/actions/workflows/imagens.yml/dispatches`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    body: JSON.stringify({ ref: "main" }),
    signal: AbortSignal.timeout(8_000),
  });
  return { disparado: r.status === 204, motivo: r.status === 204 ? null : `GitHub respondeu ${r.status}` };
}
