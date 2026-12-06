// Testes da conta da avaliação de imagens (sem rede)
import { escolher, melhorLimite, avaliar } from "../lib/v2/avaliacaoImagens.js";
import { chaveImagem, dispararWorker } from "../lib/v2/imagens.js";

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

console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : "\nTodos os testes passaram.");
process.exit(falhas ? 1 : 0);
