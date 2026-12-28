// JUIZ DE IA PARA A FACETA DE IMAGEM: um modelo vê as fotos e escolhe a que ajuda a lembrar a palavra (ou nenhuma).
//
// Reaproveita as fotos do protótipo (prototipos/imagens-AAAA-MM-DD.json): não chama a Pexels de novo,
// só baixa as mesmas fotos do site dela. Roda duas variantes por palavra:
//   - "todas": o juiz vê as 5 fotos;
//   - "top3":  o embedding (foto × busca em inglês) escolhe as 3 melhores e o juiz decide entre elas.
// As escolhas e o custo são gravados no próprio JSON; depois, `npm run avaliar:imagens` compara tudo.
//
// Uso: npm run juiz:imagens -- prototipos/imagens-AAAA-MM-DD.json [arquivo-de-saida.json]
// Outro modelo de juiz: GEMINI_JUDGE_MODEL=gemma-4-26b-a4b-it npm run juiz:imagens -- entrada.json prototipos/imagens-gemma.json
// (com um arquivo de saída, o resultado do juiz anterior fica intacto na entrada, para comparar)

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { Type } from "@google/genai";
import { usoDaResposta, custoDaChamada, somarCustos, formatarUsd } from "../src/lib/ia/custos.js";

net.setDefaultAutoSelectFamilyAttemptTimeout?.(2000);

const MODELO = process.env.GEMINI_JUDGE_MODEL || process.env.GEMINI_TEXT_MODEL || "gemini-flash-lite-latest";
// Os modelos Gemma na API do Gemini não aceitam instrução de sistema nem schema de saída:
// a instrução vai no próprio pedido e a resposta é lida do texto.
const EH_GEMMA = MODELO.startsWith("gemma");
// Qual embedding ordena as fotos para a variante "top3" (imagem_en = Gemini Embedding 2; gemma2_en = EmbeddingGemma 2)
const ORDEM = process.env.ORDEM_EMBEDDING || "imagem_en";
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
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

export const INSTRUCAO = `Você escolhe a foto de um flashcard de idiomas.
A pessoa vai ver a foto e tentar lembrar a palavra. Escolha a foto que mais ajuda a lembrar ESTA palavra, NESTE sentido.
- Prefira a foto em que o significado é o assunto principal e óbvio, sem precisar de explicação.
- Para palavras abstratas, vale uma cena que a maioria das pessoas associaria à palavra.
- Se nenhuma foto ajudaria de verdade (ou todas mostram outro sentido), responda 0.
Responda com o número da foto (1 a N) ou 0, e um motivo curto.`;

const ESQUEMA = {
  type: Type.OBJECT,
  properties: { foto: { type: Type.INTEGER }, motivo: { type: Type.STRING } },
  required: ["foto", "motivo"],
};

// JSON direto, ou o primeiro {...} do texto (o Gemma às vezes escreve antes ou usa ```json)
export function lerResposta(texto) {
  try { return JSON.parse(texto); } catch {}
  const m = String(texto ?? "").match(/\{[\s\S]*?\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  const n = String(texto ?? "").match(/\b([0-5])\b/);
  return { foto: n ? Number(n[1]) : 0, motivo: `(resposta fora do formato) ${String(texto ?? "").slice(0, 120)}` };
}

async function baixar(url) {
  const r = await comRetentativa("download da foto", async () => {
    const resp = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!resp.ok) throw Object.assign(new Error(`foto respondeu ${resp.status}`), { status: resp.status });
    return resp;
  });
  return { mimeType: r.headers.get("content-type") || "image/jpeg", data: Buffer.from(await r.arrayBuffer()).toString("base64") };
}

// Pergunta ao juiz. fotos: [{ id, imagem }]. Devolve { id | null, motivo, custo }
async function julgar(ai, palavra, fotos, imagens) {
  const partes = [{ text: `${EH_GEMMA ? INSTRUCAO + '\nResponda só com JSON: {"foto": número, "motivo": "texto"}\n\n' : ""}Palavra (sentido): ${palavra}\nFotos: ${fotos.length}` }];
  fotos.forEach((f, i) => { partes.push({ text: `Foto ${i + 1}:` }); partes.push({ inlineData: imagens.get(f.id) }); });
  const r = await comRetentativa("juiz", () => ai.models.generateContent({
    model: MODELO,
    contents: [{ role: "user", parts: partes }],
    config: EH_GEMMA
      ? { temperature: 0, httpOptions: { timeout: 90_000 } }
      : { systemInstruction: INSTRUCAO, responseMimeType: "application/json", responseSchema: ESQUEMA, temperature: 0, httpOptions: { timeout: 45_000 } },
  }));
  const { foto, motivo } = lerResposta(r.text);
  const escolhida = foto >= 1 && foto <= fotos.length ? fotos[foto - 1].id : null;
  return { id: escolhida, motivo, custo: custoDaChamada(usoDaResposta(r, MODELO)) };
}

async function principal() {
  const [entrada, saidaArg] = process.argv.slice(2);
  const arquivo = saidaArg || entrada;
  if (!entrada) { console.log("Uso: npm run juiz:imagens -- prototipos/imagens-AAAA-MM-DD.json"); process.exit(1); }
  if (!process.env.GEMINI_API_KEY) { console.log("Falta GEMINI_API_KEY no .env.local"); process.exit(1); }
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  // Com arquivo de saída: continua dele se já existir; senão, parte da entrada sem as respostas do juiz anterior
  const dados = saidaArg && existsSync(saidaArg)
    ? JSON.parse(readFileSync(saidaArg, "utf8"))
    : JSON.parse(readFileSync(entrada, "utf8"));
  if (saidaArg && !existsSync(saidaArg)) { for (const p of dados.palavras) delete p.juiz; delete dados.juiz_custo; }

  const custos = [];
  for (const [i, p] of dados.palavras.entries()) {
    if (p.juiz?.todas !== undefined && p.juiz?.top3 !== undefined) { custos.push(...(p.juiz.custos || [])); continue; } // já feito
    process.stdout.write(`[${i + 1}/${dados.palavras.length}] ${p.pt}… `);
    const imagens = new Map();
    for (const f of p.fotos) imagens.set(f.id, await baixar(f.imagem));
    const top3 = [...p.fotos].sort((a, b) => (b.notas?.[ORDEM] ?? -1) - (a.notas?.[ORDEM] ?? -1)).slice(0, 3);
    const todas = await julgar(ai, p.pt, p.fotos, imagens);
    const entre3 = await julgar(ai, p.pt, top3, imagens);
    p.juiz = { modelo: todas.custo.modelo, ordem: ORDEM, todas: todas.id, top3: entre3.id, motivoTodas: todas.motivo, motivoTop3: entre3.motivo, custos: [todas.custo, entre3.custo] };
    custos.push(todas.custo, entre3.custo);
    writeFileSync(arquivo, JSON.stringify(dados, null, 2)); // progresso salvo a cada palavra
    console.log(`todas: ${todas.id ? `foto ${p.fotos.findIndex((f) => f.id === todas.id) + 1}` : "nenhuma"} · top3: ${entre3.id ? `foto ${p.fotos.findIndex((f) => f.id === entre3.id) + 1}` : "nenhuma"}`);
  }
  const total = somarCustos(custos);
  dados.juiz_custo = { usd: total.usd, tokens: total.tokens, chamadas: total.chamadas, estimado: total.estimado };
  writeFileSync(arquivo, JSON.stringify(dados, null, 2));
  console.log(`\nJuiz (${dados.palavras[0]?.juiz?.modelo}): ${total.chamadas} chamadas, ${total.tokens} tokens, ${total.estimado ? "preço fora da tabela (ver docs de preços)" : `${formatarUsd(total.usd)} (≈ ${formatarUsd(total.usd / dados.palavras.length / 2)} por palavra e variante)`}`);
  console.log(`Agora: npm run avaliar:imagens -- ${arquivo} prototipos/rotulos-imagens.json`);
}

if (import.meta.url === `file://${process.argv[1]}`) principal();
