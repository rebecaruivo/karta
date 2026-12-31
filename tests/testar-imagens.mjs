// Testes da conta da avaliação de imagens (sem rede)
import { escolher, melhorLimite, avaliar } from "../src/features/imagens/avaliacaoImagens.js";
import { chaveImagem, dispararWorker } from "../src/features/imagens/imagens.js";
import { criarRepositorio } from "../src/features/baralhos/repositorio.js";
import { adaptadorMemoria } from "../src/lib/dados/adaptadores.js";
import { montarPalavraEnriquecida } from "../src/features/criacao/facetas.js";
import { cartasPorPalavra } from "../src/features/criacao/modulo3-pontes.js";
import { completarImagensDoBaralho } from "../src/features/imagens/buscarImagens.js";

let falhas = 0;
const conferir = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) falhas++; };
const foto = (id, posicao, nota) => ({ id, posicao, notas: { imagem_pt: nota, imagem_en: nota, alt_pt: null } });

const palavras = [
  // a 1ª foto não serve, a de maior nota serve
  { pt: "banco (instituição financeira)", tipo: "ambígua", fotos: [foto(1, 0, 0.20), foto(2, 1, 0.45), foto(3, 2, 0.30)] },
  // concreta: 1ª serve e é a melhor
  { pt: "maçã", tipo: "concreta", fotos: [foto(4, 0, 0.50), foto(5, 1, 0.40)] },
  // abstrata: nenhuma serve, notas baixas
  { pt: "ontem", tipo: "abstrata", fotos: [foto(6, 0, 0.12), foto(7, 1, 0.15)] },
  // não rotulada
  { pt: "talvez", tipo: "abstrata", fotos: [foto(8, 0, 0.1)] },
];
const rotulos = { "banco (instituição financeira)": [2], "maçã": [4, 5], "ontem": [] };

console.log("— Escolha");
conferir(escolher(palavras[0].fotos, "primeira").foto.id === 1, "a referência pega sempre a 1ª foto");
conferir(escolher(palavras[0].fotos, "imagem_pt").foto.id === 2, "o embedding pega a foto de maior nota");
conferir(escolher(palavras[0].fotos, "alt_pt").foto.id === 1, "sem nota (alt vazio), cai na 1ª foto");

console.log("\n— Avaliação");
const r = avaliar(palavras, rotulos);
conferir(r.n === 3 && r.semRotulo === 1 && r.nenhumaServe === 1, "palavra sem rótulo fica fora da conta; [] conta como 'nenhuma serve'");
const prim = r.semLimite.find((m) => m.metodo === "primeira");
const emb = r.semLimite.find((m) => m.metodo === "imagem_pt");
conferir(prim.boas === 1 && emb.boas === 2, "sem nota mínima: a 1ª acerta 1 de 3, o embedding 2 de 3");
const lim = r.comLimite.find((m) => m.metodo === "imagem_pt");
conferir(lim.acerto === 1 && lim.semFoto === 1 && lim.abstratasSemFoto === 1, "com nota mínima: a abstrata fica sem foto e o acerto geral vai a 100%");
conferir(lim.limite > 0.15 && lim.limite <= 0.45, "a nota mínima escolhida separa a abstrata das outras");
conferir(r.discordancias.length === 2 && r.discordancias.find((d) => d.pt.startsWith("banco")).escolhida, "lista onde o embedding discordou da 1ª foto");
conferir(r.porTipo.find((t) => t.tipo === "ambígua").melhor === 1 && r.porTipo.find((t) => t.tipo === "ambígua").primeira === 0, "por tipo: nas ambíguas, o embedding ganhou da 1ª foto");

console.log("\n— Nota mínima");
const itens = [{ fotos: [foto(1, 0, 0.3)], servem: new Set(), tipo: "abstrata" }, { fotos: [foto(2, 0, 0.6)], servem: new Set([2]), tipo: "concreta" }];
const m = melhorLimite(itens, "imagem_pt");
conferir(m.acerto === 1 && m.limite === 0.6, "testa as notas observadas como limite e fica com o maior acerto");

console.log("\n— Métodos opcionais");
conferir(!r.semLimite.some((m) => m.metodo.startsWith("gemma2")), "sem notas do EmbeddingGemma 2 no arquivo, ele não aparece no relatório");
const comGemma = palavras.map((p) => ({ ...p, fotos: p.fotos.map((f, i) => ({ ...f, notas: { ...f.notas, gemma2_en: i === 0 ? 0.9 : 0.1 } })) }));
conferir(avaliar(comGemma, rotulos).semLimite.some((m) => m.metodo === "gemma2_en"), "com as notas, ele entra na comparação");

console.log("\n— Juiz de IA e cascata");
const comJuiz = [
  { ...palavras[0], juiz: { todas: 2, top3: 2 } },  // juiz acerta a ambígua
  { ...palavras[1], juiz: { todas: 4, top3: 5 } },
  { ...palavras[2], juiz: { todas: null, top3: 7 } }, // juiz diz "nenhuma" na abstrata: certo
];
const rj = avaliar(comJuiz, rotulos);
const todas = rj.juiz.find((m) => m.metodo === "todas");
conferir(todas.acerto === 1 && todas.semFoto === 1, "juiz que responde 'nenhuma' quando nada serve conta como acerto");
conferir(rj.juiz.find((m) => m.metodo === "top3").acerto < 1, "a variante top3 é medida separada (aqui errou a abstrata)");
const casc = rj.juiz.find((m) => m.metodo === "cascata");
conferir(casc.acerto === 1 && casc.perguntasAoJuiz <= 3, "cascata acha a folga que dá o melhor acerto chamando o juiz o mínimo possível");
conferir(avaliar(palavras, rotulos).juiz === null, "sem dados do juiz, a seção não aparece");

console.log("\n— Faceta de imagem no site (chave e disparo do worker)");
conferir(chaveImagem({ gloss: "Banco", sense_hint: "assento" }) === chaveImagem({ gloss: " banco ", sense_hint: "Assento" }), "a chave ignora maiúsculas e espaços nas pontas");
conferir(chaveImagem({ gloss: "banco", sense_hint: "dinheiro" }) !== chaveImagem({ gloss: "banco", sense_hint: "assento" }), "sentidos diferentes, escolhas diferentes");
conferir((await dispararWorker({ token: "", repo: "" })).disparado === false, "sem token configurado, não dispara (o agendamento pega a fila depois)");
let pedido = null;
const r204 = await dispararWorker({ token: "t", repo: "dona/karta", fetchFn: async (url, op) => { pedido = { url, op }; return { status: 204 }; } });
conferir(r204.disparado && pedido.url.endsWith("/repos/dona/karta/actions/workflows/imagens.yml/dispatches") && JSON.parse(pedido.op.body).ref === "main", "dispara o workflow imagens.yml no main");
conferir((await dispararWorker({ token: "t", repo: "d/k", fetchFn: async () => ({ status: 403 }) })).motivo === "GitHub respondeu 403", "token sem permissão: não quebra, só registra o motivo");

console.log("\n— Faceta de imagem no baralho (repositório em memória)");
conferir(cartasPorPalavra(["AUDIO", "SENTENCE"]) === 7 && cartasPorPalavra(["AUDIO", "SENTENCE", "IMAGE"]) === 8, "com imagem, a palavra pode ter 8 cartas (sem imagem, as mesmas 7)");
const adaptadorUsado = adaptadorMemoria();
const repo = criarRepositorio(adaptadorUsado); await repo.iniciar();
const boa = { lemma: "水", pinyin: "shuǐ", pos: "substantivo", meaning: "água", sentence: "我喝水。", target_in_sentence: "水", sentence_pinyin: "wǒ hē shuǐ.", sentence_translation: "Eu bebo água." };
const deckImg = await repo.criarBaralho({ name: "Com imagem", creation_mode: "words", target_language: "zh", level: "HSK 1", facetas_opcionais: ["SENTENCE", "IMAGE"] });
const pal = (g, ajuste = {}) => montarPalavraEnriquecida({ id: g, gloss: g, sense_hint: g === "banco" ? "assento" : null }, { ...boa, ...ajuste }, { deck_id: deckImg.id, language: "zh", origin: "user" });
await repo.adicionarPalavras(deckImg.id, [pal("água"), pal("banco", { lemma: "长椅", target_in_sentence: "长椅", sentence: "我坐长椅。" })]);
const pend = await repo.imagensPendentes(deckImg.id);
conferir(pend.length === 2 && pend.find((p) => p.gloss === "banco").sense_hint === "assento" && pend[0].significado === "água", "palavras novas de um baralho com imagem ganham a faceta pendente, com sentido e significado");
let b1 = await repo.carregarBaralho(deckImg.id);
conferir(!b1.cartas.some((c) => c.bridge_template_id === "IMAGE_TO_WORD"), "sem foto ainda, nenhuma carta de imagem");
const fotoBanco = { id: 9, url: "https://images.pexels.com/9.jpeg", fotografo: "Ana", pagina: "https://www.pexels.com/photo/9" };
const idBanco = pend.find((p) => p.gloss === "banco").id, idAgua = pend.find((p) => p.gloss === "água").id;
const rc = await repo.completarImagens(deckImg.id, [{ id: idBanco, foto: fotoBanco, motivo: "banco de praça" }, { id: idAgua, foto: null, motivo: "nenhuma" }]);
conferir(rc.prontas === 1 && rc.semFoto === 1 && rc.criadas === 1, "foto escolhida vira a carta Imagem → palavra; 'nenhuma' não cria carta");
b1 = await repo.carregarBaralho(deckImg.id);
const facetaBanco = b1.palavras.flatMap((p) => p.facets).find((f) => f.id === idBanco);
conferir(facetaBanco.status === "ready" && facetaBanco.value === fotoBanco.url && facetaBanco.metadata.fotografo === "Ana", "a faceta guarda o endereço e o crédito do fotógrafo");
const depois = await repo.imagensPendentes(deckImg.id);
conferir(depois.length === 1 && depois[0].id === idAgua, "depois de completar, só a 'sem foto' volta a ser consultada (a com foto não)");
const fotoAgua = { id: 7, url: "https://images.pexels.com/7.jpeg", fotografo: "Bia", pagina: "https://www.pexels.com/photo/7" };
const rAgua = await repo.completarImagens(deckImg.id, [{ id: idAgua, foto: fotoAgua, motivo: "agora tem" }]);
conferir(rAgua.prontas === 1 && rAgua.criadas === 1 && (await repo.imagensPendentes(deckImg.id)).length === 0, "uma palavra que tinha falhado ganha a foto e a carta quando o banco passa a ter a escolha");
conferir((await repo.completarImagens(deckImg.id, [{ id: idBanco, foto: fotoBanco }])).criadas === 0, "completar de novo não duplica cartas");

const deckSem = await repo.criarBaralho({ name: "Sem imagem", creation_mode: "words", target_language: "zh", level: "HSK 1", facetas_opcionais: ["SENTENCE"] });
await repo.adicionarPalavras(deckSem.id, [montarPalavraEnriquecida({ id: "x", gloss: "chá" }, boa, { deck_id: deckSem.id, language: "zh", origin: "user" })]);
conferir((await repo.imagensPendentes(deckSem.id)).length === 0, "baralho sem imagem não ganha faceta de imagem");
await repo.definirFacetas(deckSem.id, { IMAGE: true });
conferir((await repo.imagensPendentes(deckSem.id)).length === 1, "ligar a imagem depois cria as facetas pendentes");

console.log("\n— Ocultar cartas");
const cartaImg = (await repo.carregarBaralho(deckImg.id)).cartas.find((c) => c.bridge_template_id === "IMAGE_TO_WORD");
await repo.suspenderCarta(cartaImg.id, true);
let oc = (await repo.carregarBaralho(deckImg.id)).cartas.find((c) => c.id === cartaImg.id);
conferir(oc.suspended && oc.suspensa_por === "pessoa", "ocultar marca a carta como suspensa pela pessoa");
await repo.definirFacetas(deckImg.id, { AUDIO: true });
oc = (await repo.carregarBaralho(deckImg.id)).cartas.find((c) => c.id === cartaImg.id);
conferir(oc.suspended, "ligar uma faceta não desfaz uma carta que a pessoa ocultou");
await repo.suspenderCarta(cartaImg.id, false);
oc = (await repo.carregarBaralho(deckImg.id)).cartas.find((c) => c.id === cartaImg.id);
conferir(!oc.suspended && !("suspensa_por" in oc), "mostrar de novo devolve a carta ao estudo");

console.log("\n— Busca das fotos pelo navegador (rota simulada)");
const deckFluxo = await repo.criarBaralho({ name: "Fluxo", creation_mode: "words", target_language: "zh", level: "HSK 1", facetas_opcionais: ["SENTENCE"] });
await repo.adicionarPalavras(deckFluxo.id, [montarPalavraEnriquecida({ id: "f1", gloss: "flor" }, { ...boa, lemma: "花", target_in_sentence: "花", sentence: "我买花。" }, { deck_id: deckFluxo.id, language: "zh", origin: "user" })]);
// Baralho que ganhou a imagem sem passar por definirFacetas (dado antigo): a palavra não tem faceta de imagem
const dFluxo = (await repo.carregarBaralho(deckFluxo.id)).deck;
const deckComImagem = { ...dFluxo, facetas_opcionais: ["SENTENCE", "IMAGE"], facetas_versao: 2 };
await adaptadorUsado.salvar("decks", [deckComImagem]);
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (url, op) => {
  const { palavras } = JSON.parse(op.body);
  return new Response(JSON.stringify({ resultados: palavras.map((p) => ({ id: p.id, pronta: true, foto: { id: 3, url: "https://images.pexels.com/3.jpeg", fotografo: "Caio" }, motivo: "flor" })), pendentes: 0, worker: null }), { status: 200 });
};
const rFluxo = await completarImagensDoBaralho(repo, deckComImagem);
globalThis.fetch = fetchOriginal;
const cartasFluxo = (await repo.carregarBaralho(deckFluxo.id)).cartas;
conferir(rFluxo.prontas === 1 && cartasFluxo.some((c) => c.bridge_template_id === "IMAGE_TO_WORD"), "palavra sem faceta de imagem ganha a faceta, a foto e a carta Imagem → palavra");

console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : "\nTodos os testes passaram.");
process.exit(falhas ? 1 : 0);
