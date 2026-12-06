// Conta da avaliação da faceta de imagem (funções puras, testadas em scripts/testar-imagens.mjs).
//
// palavras: [{ pt, tipo, fotos: [{ id, posicao, notas: { imagem_pt, imagem_en, alt_pt } }] }]
// rotulos:  { [pt]: [ids das fotos que servem] }  (palavra sem chave = não rotulada; [] = nenhuma serve)

export const METODOS = {
  primeira: "1ª foto da Pexels (referência)",
  imagem_pt: "Embedding da foto × texto em português",
  imagem_en: "Embedding da foto × busca em inglês",
  alt_pt: "Embedding da descrição (alt) × texto em português",
  gemma2_en: "EmbeddingGemma 2: foto × busca em inglês",
  gemma2_pt: "EmbeddingGemma 2: foto × texto em português",
};

// A foto escolhida por um método (a de maior nota) e a nota dela
export function escolher(fotos, metodo) {
  if (!fotos.length) return null;
  if (metodo === "primeira") return { foto: fotos[0], nota: null };
  const comNota = fotos.filter((f) => typeof f.notas?.[metodo] === "number");
  if (!comNota.length) return { foto: fotos[0], nota: null };
  const foto = comNota.reduce((a, b) => (b.notas[metodo] > a.notas[metodo] ? b : a));
  return { foto, nota: foto.notas[metodo] };
}

// Decide com nota mínima: abaixo dela, a palavra fica sem foto
function decidir(fotos, metodo, limite) {
  const e = escolher(fotos, metodo);
  if (!e) return null;
  if (limite !== null && e.nota !== null && e.nota < limite) return null;
  return e.foto;
}

function medir(itens, metodo, limite) {
  return { ...medirDecisoes(itens, (i) => decidir(i.fotos, metodo, limite)), metodo, limite };
}

// Mede qualquer regra de decisão: (item) → foto escolhida ou null (sem foto)
function medirDecisoes(itens, decidirItem) {
  let acertos = 0, mostradas = 0, boas = 0, semFoto = 0, abstratasSemFoto = 0;
  for (const item of itens) {
    const { servem, tipo } = item;
    const f = decidirItem(item);
    if (!f) {
      semFoto++;
      if (tipo === "abstrata") abstratasSemFoto++;
      if (servem.size === 0) acertos++;
    } else {
      mostradas++;
      if (servem.has(f.id)) { boas++; acertos++; }
    }
  }
  return { acerto: itens.length ? acertos / itens.length : null, fotoBoa: mostradas ? boas / mostradas : null, mostradas, boas, semFoto, abstratasSemFoto };
}

// ── Juiz de IA ──────────────────────────────────────────────
// item.juiz = { todas: id|null, top3: id|null } (null = o juiz disse "nenhuma")
export const METODOS_JUIZ = {
  todas: "Juiz de IA vendo as 5 fotos",
  top3: "Embedding escolhe 3, juiz decide entre elas",
  cascata: "Embedding quando tem folga; juiz quando está em dúvida",
};
const porId = (fotos, id) => fotos.find((f) => f.id === id) ?? null;
export const decisaoJuiz = (item, variante) => porId(item.fotos, item.juiz?.[variante] ?? null);

// Folga do embedding: diferença entre a 1ª e a 2ª maior nota (foto × busca em inglês)
export function folga(fotos) {
  const notas = fotos.map((f) => f.notas?.imagem_en).filter((n) => typeof n === "number").sort((a, b) => b - a);
  return notas.length >= 2 ? notas[0] - notas[1] : Infinity;
}
// Cascata: com folga ≥ margem, confia no embedding (barato); senão, pergunta ao juiz
export function decisaoCascata(item, margem) {
  return folga(item.fotos) >= margem ? escolher(item.fotos, "imagem_en")?.foto ?? null : decisaoJuiz(item, "todas");
}
function melhorCascata(itens) {
  const margens = [0, ...new Set(itens.map((i) => folga(i.fotos)).filter(Number.isFinite))].sort((a, b) => a - b);
  let melhor = null;
  for (const m of margens) {
    const r = { ...medirDecisoes(itens, (i) => decisaoCascata(i, m)), margem: m, perguntasAoJuiz: itens.filter((i) => folga(i.fotos) < m).length };
    if (!melhor || r.acerto > melhor.acerto || (r.acerto === melhor.acerto && r.perguntasAoJuiz < melhor.perguntasAoJuiz)) melhor = r;
  }
  return melhor;
}

// Melhor nota mínima: testa como limite cada nota observada (e "sem limite"), fica com o maior acerto geral
export function melhorLimite(itens, metodo) {
  const notas = [...new Set(itens.map(({ fotos }) => escolher(fotos, metodo)?.nota).filter((n) => typeof n === "number"))].sort((a, b) => a - b);
  let melhor = medir(itens, metodo, null);
  for (const n of notas) {
    const m = medir(itens, metodo, n);
    if (m.acerto > melhor.acerto) melhor = m;
  }
  return melhor;
}

export function avaliar(palavras, rotulos) {
  const itens = palavras
    .filter((p) => Array.isArray(rotulos[p.pt]))
    .map((p) => ({ pt: p.pt, tipo: p.tipo, fotos: p.fotos, juiz: p.juiz, servem: new Set(rotulos[p.pt]) }));
  const temJuiz = itens.length > 0 && itens.every((i) => i.juiz && "todas" in i.juiz && "top3" in i.juiz);
  // Só entram os métodos com notas no arquivo (o EmbeddingGemma 2 é opcional)
  const temNota = (m) => m === "primeira" || itens.some((i) => i.fotos.some((f) => typeof f.notas?.[m] === "number"));
  const metodos = Object.keys(METODOS).filter(temNota);
  const comNota = metodos.filter((m) => m !== "primeira");

  const porTipo = [...new Set(itens.map((i) => i.tipo))].map((tipo) => {
    const doTipo = itens.filter((i) => i.tipo === tipo);
    const serve = (i, m) => { const e = escolher(i.fotos, m); return e && i.servem.has(e.foto.id); };
    return {
      tipo, n: doTipo.length,
      algumaServe: doTipo.filter((i) => i.servem.size > 0).length,
      primeira: doTipo.filter((i) => serve(i, "primeira")).length,
      melhor: doTipo.filter((i) => serve(i, "imagem_en")).length,
      juiz: temJuiz ? doTipo.filter((i) => { const f = decisaoJuiz(i, "todas"); return f ? i.servem.has(f.id) : i.servem.size === 0; }).length : null,
    };
  });

  const discordancias = itens
    .map((i) => ({ i, e: escolher(i.fotos, "imagem_pt") }))
    .filter(({ i, e }) => e && i.fotos[0] && e.foto.id !== i.fotos[0].id)
    .map(({ i, e }) => ({ pt: i.pt, posicao: e.foto.posicao, primeira: i.servem.has(i.fotos[0].id), escolhida: i.servem.has(e.foto.id) }));

  return {
    n: itens.length,
    semRotulo: palavras.length - itens.length,
    nenhumaServe: itens.filter((i) => i.servem.size === 0).length,
    abstratas: itens.filter((i) => i.tipo === "abstrata").length,
    semLimite: metodos.map((m) => medir(itens, m, null)),
    comLimite: comNota.map((m) => melhorLimite(itens, m)),
    porTipo,
    discordancias,
    juiz: temJuiz ? [
      { metodo: "todas", ...medirDecisoes(itens, (i) => decisaoJuiz(i, "todas")) },
      { metodo: "top3", ...medirDecisoes(itens, (i) => decisaoJuiz(i, "top3")) },
      { metodo: "cascata", ...melhorCascata(itens) },
    ] : null,
  };
}
