// PROTÓTIPO DA FACETA DE IMAGEM: a melhor foto entre as 5 primeiras da Pexels, escolhida por embedding.
//
// Para cada palavra da lista abaixo:
//   1. busca 5 fotos na Pexels (em inglês, onde há mais fotos);
//   2. gera o embedding de cada foto e do texto da palavra com o Gemini Embedding 2
//      (texto e imagem caem no mesmo espaço, então dá para comparar direto);
//   3. guarda as notas de semelhança (cosseno) de cada foto.
// No fim, gera uma página para você marcar, sem ver as notas, quais fotos servem para cada palavra.
// Depois, `npm run avaliar:imagens` compara os jeitos de escolher contra as suas marcações.
//
// Uso: npm run prototipo:imagens          (precisa de GEMINI_API_KEY e PEXELS_API_KEY no .env.local)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";

// No WSL, o fetch do Node às vezes desiste cedo demais ao tentar IPv6 e IPv4 (erro ETIMEDOUT agregado).
// Dar mais tempo a cada tentativa de endereço resolve na maioria dos casos.
net.setDefaultAutoSelectFamilyAttemptTimeout?.(2000);

// 40 palavras de propósito difíceis em partes: concretas, ambíguas, ações e abstratas.
// pt = o que a pessoa vê no baralho (significado + sentido); en = a busca na Pexels.
export const PALAVRAS = [
  // concretas
  { pt: "maçã", en: "apple fruit", tipo: "concreta" },
  { pt: "cachorro", en: "dog", tipo: "concreta" },
  { pt: "bicicleta", en: "bicycle", tipo: "concreta" },
  { pt: "cadeira", en: "chair", tipo: "concreta" },
  { pt: "relógio de pulso", en: "wristwatch", tipo: "concreta" },
  { pt: "pão", en: "bread", tipo: "concreta" },
  { pt: "chuva", en: "rain", tipo: "concreta" },
  { pt: "montanha", en: "mountain", tipo: "concreta" },
  { pt: "médico", en: "doctor", tipo: "concreta" },
  { pt: "cozinha", en: "kitchen", tipo: "concreta" },
  { pt: "chave (de porta)", en: "door key", tipo: "concreta" },
  { pt: "ovo", en: "egg", tipo: "concreta" },
  // ambíguas: o sentido certo vem entre parênteses
  { pt: "banco (instituição financeira)", en: "bank", tipo: "ambígua" },
  { pt: "banco (assento)", en: "bench", tipo: "ambígua" },
  { pt: "manga (fruta)", en: "mango", tipo: "ambígua" },
  { pt: "manga (da camisa)", en: "shirt sleeve", tipo: "ambígua" },
  { pt: "pilha (bateria)", en: "battery", tipo: "ambígua" },
  { pt: "folha (de papel)", en: "sheet of paper", tipo: "ambígua" },
  { pt: "planta (vegetal)", en: "plant", tipo: "ambígua" },
  { pt: "rede (de dormir)", en: "hammock", tipo: "ambígua" },
  { pt: "prato (comida)", en: "dish meal", tipo: "ambígua" },
  { pt: "carta (correspondência)", en: "letter mail", tipo: "ambígua" },
  // ações
  { pt: "correr", en: "running", tipo: "ação" },
  { pt: "comer", en: "eating", tipo: "ação" },
  { pt: "dormir", en: "sleeping", tipo: "ação" },
  { pt: "nadar", en: "swimming", tipo: "ação" },
  { pt: "ler", en: "reading", tipo: "ação" },
  { pt: "esperar", en: "waiting", tipo: "ação" },
  { pt: "esquecer", en: "forget", tipo: "ação" },
  // abstratas
  { pt: "ontem", en: "yesterday", tipo: "abstrata" },
  { pt: "ideia", en: "idea", tipo: "abstrata" },
  { pt: "liberdade", en: "freedom", tipo: "abstrata" },
  { pt: "mas (conjunção)", en: "but", tipo: "abstrata" },
  { pt: "achar (ter opinião)", en: "opinion", tipo: "abstrata" },
  { pt: "saudade", en: "longing nostalgia", tipo: "abstrata" },
  { pt: "rápido", en: "fast", tipo: "abstrata" },
  { pt: "sorte", en: "luck", tipo: "abstrata" },
  { pt: "problema", en: "problem", tipo: "abstrata" },
  { pt: "talvez", en: "maybe", tipo: "abstrata" },
  { pt: "importante", en: "important", tipo: "abstrata" },
];

const MODELO_EMBEDDING = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-2";
const FOTOS_POR_PALAVRA = 5;
const PAUSA_MS = 700; // folga para o limite de requisições por minuto da faixa grátis
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Rede instável: tenta de novo até 4 vezes, esperando cada vez mais (2 s, 4 s, 8 s)
async function comRetentativa(rotulo, fazer) {
  for (let t = 1; ; t++) {
    try { return await fazer(); }
    catch (e) {
      const status = Number(e?.status) || 0;
      if (t >= 4 || (status >= 400 && status < 500 && status !== 429)) throw e;
      const ms = 2000 * 2 ** (t - 1);
      process.stdout.write(`(${rotulo} falhou: ${e?.cause?.code || e?.message}; de novo em ${ms / 1000} s) `);
      await esperar(ms);
    }
  }
}
const buscar = (url, opcoes = {}) => fetch(url, { ...opcoes, signal: AbortSignal.timeout(20_000) });

export const cosseno = (a, b) => {
  let p = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { p += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return p / (Math.sqrt(na) * Math.sqrt(nb));
};

async function buscarPexels(consulta, chave) {
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(consulta)}&per_page=${FOTOS_POR_PALAVRA}`;
  const r = await comRetentativa("Pexels", () => buscar(url, { headers: { Authorization: chave } }));
  if (!r.ok) throw Object.assign(new Error(`Pexels respondeu ${r.status} para "${consulta}"`), { status: r.status });
  const dados = await r.json();
  return (dados.photos || []).map((f, posicao) => ({
    id: f.id, posicao, alt: f.alt || "", fotografo: f.photographer, pagina: f.url,
    imagem: f.src.medium, miniatura: f.src.small,
  }));
}

async function embedding(ai, conteudo) {
  const r = await comRetentativa("embedding", () => ai.models.embedContent({ model: MODELO_EMBEDDING, contents: [conteudo], config: { outputDimensionality: 768 } }));
  await esperar(PAUSA_MS);
  return r.embeddings[0].values;
}
const texto = (t) => ({ parts: [{ text: t }] });
async function imagem(url) {
  const r = await comRetentativa("download da foto", async () => {
    const resp = await buscar(url);
    if (!resp.ok) throw Object.assign(new Error(`imagem respondeu ${resp.status}`), { status: resp.status });
    return resp;
  });
  return { parts: [{ inlineData: { mimeType: r.headers.get("content-type") || "image/jpeg", data: Buffer.from(await r.arrayBuffer()).toString("base64") } }] };
}

async function principal() {
  const chaveGemini = process.env.GEMINI_API_KEY;
  const chavePexels = process.env.PEXELS_API_KEY;
  if (!chaveGemini || !chavePexels) { console.log("Faltam GEMINI_API_KEY e/ou PEXELS_API_KEY no .env.local"); process.exit(1); }
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey: chaveGemini });

  // Progresso salvo a cada palavra: se cair no meio, rodar de novo continua de onde parou
  mkdirSync("prototipos", { recursive: true });
  const PARCIAL = "prototipos/imagens-parcial.json";
  const texto0 = existsSync(PARCIAL) ? readFileSync(PARCIAL, "utf8") : "";
  const salvo = texto0 ? JSON.parse(texto0) : { resultados: [], imagens: 0, textos: 0 };
  const inicio = Date.now();
  const resultados = salvo.resultados;
  let { imagens, textos } = salvo;
  if (resultados.length) console.log(`Continuando: ${resultados.length} palavras já feitas.`);
  for (const [i, p] of PALAVRAS.entries()) {
    if (resultados.some((r) => r.pt === p.pt)) continue;
    process.stdout.write(`[${i + 1}/${PALAVRAS.length}] ${p.pt}… `);
    const fotos = await buscarPexels(p.en, chavePexels);
    // Textos comparados com as fotos: o que a pessoa vê (pt) e a própria busca (en)
    const vetorPt = await embedding(ai, texto(p.pt)); textos++;
    const vetorEn = await embedding(ai, texto(p.en)); textos++;
    for (const f of fotos) {
      const vFoto = await embedding(ai, await imagem(f.imagem)); imagens++;
      // Alternativa barata: comparar só a descrição (alt) da foto, que é texto, com o texto da palavra
      const vAlt = f.alt ? await embedding(ai, texto(f.alt)) : null; if (f.alt) textos++;
      f.notas = {
        imagem_pt: cosseno(vetorPt, vFoto), imagem_en: cosseno(vetorEn, vFoto),
        alt_pt: vAlt ? cosseno(vetorPt, vAlt) : null,
      };
    }
    resultados.push({ ...p, fotos });
    writeFileSync(PARCIAL, JSON.stringify({ resultados, imagens, textos }));
    console.log(`${fotos.length} fotos`);
  }

  // Custo estimado (o embedding não devolve tokens): 258 tokens por imagem; texto ≈ 8 tokens.
  // Preço: US$ 0,20 por milhão para texto; imagem estimada em US$ 0,45 por milhão (o dobro do preço em lote publicado).
  const usd = (imagens * 258 * 0.45 + textos * 8 * 0.2) / 1e6;
  const saida = {
    gerado_em: new Date().toISOString(), modelo: MODELO_EMBEDDING, fotos_por_palavra: FOTOS_POR_PALAVRA,
    segundos: Math.round((Date.now() - inicio) / 1000), chamadas: { imagens, textos }, custo_estimado_usd: usd,
    palavras: resultados,
  };
  const base = `prototipos/imagens-${new Date().toISOString().slice(0, 10)}`;
  writeFileSync(`${base}.json`, JSON.stringify(saida, null, 2));
  writeFileSync(`${base}-rotular.html`, paginaDeRotulos(resultados));
  writeFileSync(PARCIAL, ""); // terminou: a próxima rodada começa do zero

  console.log(`\n${imagens} imagens e ${textos} textos em ${saida.segundos} s · custo estimado US$ ${usd.toFixed(4)} (≈ US$ ${(usd / PALAVRAS.length).toFixed(5)} por palavra)`);
  console.log(`\nAgora abra ${base}-rotular.html no navegador, marque as fotos que servem e baixe os rótulos.`);
  console.log(`Depois: npm run avaliar:imagens -- ${base}.json caminho/do/rotulos-imagens.json`);
}

// Página para rotular às cegas: as fotos aparecem na ordem da Pexels, sem notas e sem dizer qual foi escolhida.
export function paginaDeRotulos(resultados) {
  const dados = resultados.map((p) => ({ pt: p.pt, fotos: p.fotos.map((f) => ({ id: f.id, src: f.miniatura, fotografo: f.fotografo })) }));
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Rotular fotos · Karta</title>
<style>
body{font-family:system-ui,sans-serif;max-width:1100px;margin:24px auto;padding:0 16px;color:#1D1B2E}
.p{margin:28px 0;border-bottom:1px solid #E4E4EA;padding-bottom:20px}.p h2{font-size:20px;margin:0 0 4px}
.g{display:flex;gap:10px;flex-wrap:wrap}.f{position:relative;cursor:pointer;border:4px solid transparent;border-radius:10px;overflow:hidden}
.f img{display:block;height:150px}.f.on{border-color:#2246BE}.f.on::after{content:"✓ serve";position:absolute;left:6px;top:6px;background:#2246BE;color:#fff;font-weight:700;padding:2px 8px;border-radius:6px}
.f small{position:absolute;bottom:4px;left:6px;color:#fff;text-shadow:0 1px 2px #000;font-size:11px}
.barra{position:sticky;top:0;background:#fff;padding:12px 0;border-bottom:1px solid #E4E4EA;display:flex;gap:16px;align-items:center;z-index:2}
button{font:inherit;padding:8px 16px;border-radius:999px;border:0;background:#1D1B2E;color:#fff;cursor:pointer}
</style></head><body>
<div class="barra"><strong>Marque as fotos que servem para ensinar cada palavra</strong><span id="cont"></span><button id="baixar">Baixar rótulos</button></div>
<p>Critério: a foto ajudaria alguém a lembrar <em>esta</em> palavra, <em>neste</em> sentido? Se nenhuma servir, não marque nada. As marcações ficam salvas neste navegador.</p>
<div id="lista"></div>
<p style="font-size:13px;color:#4A4760">Fotos fornecidas pela <a href="https://www.pexels.com">Pexels</a>.</p>
<script>
const DADOS=${JSON.stringify(dados)};
const CHAVE="karta-rotulos-imagens";let rot={};try{rot=JSON.parse(localStorage.getItem(CHAVE))||{}}catch{}
const salvar=()=>{try{localStorage.setItem(CHAVE,JSON.stringify(rot))}catch{};document.getElementById("cont").textContent=Object.keys(rot).length+" de "+DADOS.length+" palavras vistas"};
const lista=document.getElementById("lista");
for(const p of DADOS){const d=document.createElement("div");d.className="p";d.innerHTML="<h2>"+p.pt+"</h2>";const g=document.createElement("div");g.className="g";
 for(const f of p.fotos){const e=document.createElement("div");e.className="f"+((rot[p.pt]||[]).includes(f.id)?" on":"");e.innerHTML='<img loading="lazy" src="'+f.src+'" alt=""><small>'+f.fotografo+"</small>";
  e.onclick=()=>{const s=new Set(rot[p.pt]||[]);s.has(f.id)?s.delete(f.id):s.add(f.id);rot[p.pt]=[...s];e.classList.toggle("on");salvar()};g.appendChild(e)}
 d.appendChild(g);const n=document.createElement("button");n.textContent="Nenhuma serve";n.style.marginTop="10px";n.style.background="#4A4760";
 n.onclick=()=>{rot[p.pt]=[];g.querySelectorAll(".f").forEach(x=>x.classList.remove("on"));salvar()};d.appendChild(n);lista.appendChild(d)}
document.getElementById("baixar").onclick=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(rot,null,1)],{type:"application/json"}));a.download="rotulos-imagens.json";a.click()};
salvar();
</script></body></html>`;
}

if (import.meta.url === `file://${process.argv[1]}`) principal();
