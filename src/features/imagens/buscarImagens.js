"use client";
// Completa as imagens de um baralho: pergunta à rota /api/v2/imagens pelas facetas de imagem pendentes.
// As que já foram escolhidas (por esta pessoa ou por qualquer outra) chegam na hora; as outras entram na
// fila do worker (GitHub Actions) e chegam numa próxima chamada, alguns minutos depois.
import { facetasDoBaralho } from "../criacao/modulo3-pontes.js";

const POR_VEZ = 100; // limite da rota

export async function completarImagensDoBaralho(repo, deck) {
  if (!facetasDoBaralho(deck).includes("IMAGE")) return { prontas: 0, semFoto: 0, pendentes: 0, criadas: 0 };
  // Palavra sem faceta de imagem (entrou antes de a imagem ser ligada, ou por outro caminho): cria a pendente
  await repo.garantirFacetasImagem(deck.id);
  const pendentes = await repo.imagensPendentes(deck.id);
  const total = { prontas: 0, semFoto: 0, pendentes: 0, criadas: 0 };
  // Foto já pronta mas carta ainda não criada: completarImagens sem resultados só monta as cartas que faltam
  if (!pendentes.length) total.criadas = (await repo.completarImagens(deck.id, [])).criadas;
  for (let i = 0; i < pendentes.length; i += POR_VEZ) {
    const lote = pendentes.slice(i, i + POR_VEZ);
    const resp = await fetch("/api/v2/imagens", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ palavras: lote }) });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.erro || "Não consegui buscar as imagens agora.");
    if (dados.worker && !dados.worker.disparado) console.warn("[imagens] worker não foi acordado:", dados.worker.motivo);
    const prontas = dados.resultados.filter((r) => r.pronta);
    const r = prontas.length ? await repo.completarImagens(deck.id, prontas) : { prontas: 0, semFoto: 0, criadas: 0 };
    total.prontas += r.prontas; total.semFoto += r.semFoto; total.criadas += r.criadas;
    total.pendentes += dados.resultados.length - prontas.length;
  }
  return total;
}
