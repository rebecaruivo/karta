// Quem gera o texto, em ordem: OpenRouter (modelos grátis) se houver OPENROUTER_API_KEY, Groq se houver
// GROQ_API_KEY, OpenAI se houver OPENAI_API_KEY, e o Gemini como reserva. Cada rota percorre a lista até um responder.
import { GoogleGenAI } from "@google/genai";
import { criarClienteOpenAI, URL_GROQ, URL_OPENAI, URL_OPENROUTER } from "./openai.js";

const lista = (texto) => String(texto || "").split(",").map((m) => m.trim()).filter(Boolean);
const semRepetir = (l) => l.filter((m, i) => l.indexOf(m) === i);

// Groq: modelos abertos no plano grátis (com limite por minuto e por dia). O Qwen vem primeiro por ser
// mais forte em chinês e japonês; os dois aceitam saída com esquema JSON. Mude por GROQ_TEXT_MODEL.
// OpenRouter: "openrouter/free" sorteia entre os modelos grátis e só usa os que aceitam o que o pedido
// precisa (aqui, saída com esquema JSON). Mude por OPENROUTER_TEXT_MODEL (aceita lista).
export const MODELOS_OPENROUTER = semRepetir(lista(process.env.OPENROUTER_TEXT_MODEL || "openrouter/free"));
export const MODELOS_GROQ = semRepetir(lista(process.env.GROQ_TEXT_MODEL || "qwen/qwen3.8-27b,openai/gpt-oss-120b"));
export const MODELOS_OPENAI = semRepetir(lista(process.env.OPENAI_TEXT_MODEL || "gpt-6-luna"));

// chaveGemini: a do visitante ou a do servidor (src/lib/ia/chaveServidor.js)
export function candidatos({
  chaveGemini, modelosGemini,
  chaveOpenRouter = process.env.OPENROUTER_API_KEY, modelosOpenRouter = MODELOS_OPENROUTER,
  chaveGroq = process.env.GROQ_API_KEY, modelosGroq = MODELOS_GROQ,
  chaveOpenAI = process.env.OPENAI_API_KEY, modelosOpenAI = MODELOS_OPENAI,
}) {
  const r = [];
  if (chaveOpenRouter) {
    const ai = criarClienteOpenAI({ apiKey: chaveOpenRouter.trim(), url: URL_OPENROUTER, provedor: "openrouter" });
    for (const modelo of modelosOpenRouter) r.push({ ai, modelo, provedor: "openrouter" });
  }
  if (chaveGroq) {
    const ai = criarClienteOpenAI({ apiKey: chaveGroq.trim(), url: URL_GROQ, provedor: "groq" });
    for (const modelo of modelosGroq) r.push({ ai, modelo, provedor: "groq" });
  }
  if (chaveOpenAI) {
    const ai = criarClienteOpenAI({ apiKey: chaveOpenAI.trim(), url: URL_OPENAI, provedor: "openai" });
    for (const modelo of modelosOpenAI) r.push({ ai, modelo, provedor: "openai" });
  }
  if (chaveGemini) {
    const ai = new GoogleGenAI({ apiKey: chaveGemini });
    for (const modelo of semRepetir(modelosGemini)) r.push({ ai, modelo, provedor: "gemini" });
  }
  return r;
}

// Chave recusada: só é o fim da linha se foi a do Gemini (as outras recusadas passam para o próximo)
export const chaveRecusada = (provedor, status) => provedor === "gemini" && (status === 401 || status === 403);
