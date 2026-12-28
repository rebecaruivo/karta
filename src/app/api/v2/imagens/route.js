// POST /api/v2/imagens  { palavras: [{ id, gloss, sense_hint, significado }] }
//   → { resultados: [{ id, pronta, foto | null, motivo }], pendentes, worker }
//
// Não chama IA nenhuma: só consulta o banco de imagens e põe na fila o que falta.
// A escolha de verdade acontece no worker do GitHub Actions (worker/imagens.py), com o EmbeddingGemma 2.
// O baralho chama esta rota de novo depois de alguns minutos para pegar as que ficaram prontas.

import { chaveImagem, dispararWorker } from "@/features/imagens/imagens.js";
import { bancoImagensProducao } from "@/features/imagens/bancoImagens.js";

const MAX_PALAVRAS = 100;

export async function POST(request) {
  const { palavras } = (await request.json().catch(() => ({}))) || {};
  if (!Array.isArray(palavras) || !palavras.length || palavras.length > MAX_PALAVRAS) {
    return Response.json({ erro: `Envie de 1 a ${MAX_PALAVRAS} palavras.` }, { status: 400 });
  }
  const lista = palavras
    .filter((p) => p && typeof p.gloss === "string" && p.gloss.trim())
    .map((p) => ({ id: String(p.id), gloss: p.gloss.trim().slice(0, 80), sense_hint: String(p.sense_hint ?? "").slice(0, 80) || null, significado: String(p.significado ?? "").slice(0, 120) || null }))
    .map((p) => ({ ...p, chave: chaveImagem(p) }));

  let banco;
  try { banco = await bancoImagensProducao(); } catch (e) { console.error("[imagens] banco indisponível:", e?.message); }
  if (!banco) return Response.json({ erro: "Imagens indisponíveis agora (banco de dados fora do ar)." }, { status: 503 });

  try {
    const prontas = await banco.buscar([...new Set(lista.map((p) => p.chave))]);
    const faltam = lista.filter((p) => !prontas.has(p.chave));
    let worker = null;
    if (faltam.length) {
      const novas = await banco.enfileirar(faltam);
      // Só acorda o worker se entrou coisa nova (as que já estavam na fila ele já vai pegar)
      if (novas) worker = await dispararWorker().catch((e) => ({ disparado: false, motivo: e?.message }));
      if (worker && !worker.disparado) console.warn("[imagens] worker não foi acordado:", worker.motivo);
    }
    return Response.json({
      resultados: lista.map((p) => (prontas.has(p.chave) ? { id: p.id, pronta: true, ...prontas.get(p.chave) } : { id: p.id, pronta: false })),
      pendentes: faltam.length,
      worker,
    });
  } catch (e) {
    console.error("[imagens] falhou:", e?.message);
    return Response.json({ erro: "Não consegui consultar as imagens agora." }, { status: 500 });
  }
}
