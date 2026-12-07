// Quem gera o texto, em ordem: OpenAI primeiro (se houver OPENAI_API_KEY) e o Gemini como reserva.
// Cada rota percorre a lista até um responder. Ex.: [gpt-6-luna (OpenAI), gemini-3.5-flash-lite, ...].
import { GoogleGenAI } from "@google/genai";
import { criarClienteOpenAI } from "./openai.js";

const lista = (texto) => String(texto || "").split(",").map((m) => m.trim()).filter(Boolean);
const semRepetir = (l) => l.filter((m, i) => l.indexOf(m) === i);

// O modelo da OpenAI padrão é o mais barato da geração atual; mude por OPENAI_TEXT_MODEL (aceita lista)
export const MODELOS_OPENAI = semRepetir(lista(process.env.OPENAI_TEXT_MODEL || "gpt-6-luna,gpt-5.4-mini"));

// chaveGemini: a do visitante ou a do servidor (lib/chaveServidor.js). Sem nenhuma das duas chaves, lista vazia.
export function candidatos({ chaveGemini, modelosGemini, chaveOpenAI = process.env.OPENAI_API_KEY, modelosOpenAI = MODELOS_OPENAI }) {
  const r = [];
  if (chaveOpenAI) {
    const ai = criarClienteOpenAI({ apiKey: chaveOpenAI.trim() });
    for (const modelo of modelosOpenAI) r.push({ ai, modelo, provedor: "openai" });
  }
  if (chaveGemini) {
    const ai = new GoogleGenAI({ apiKey: chaveGemini });
    for (const modelo of semRepetir(modelosGemini)) r.push({ ai, modelo, provedor: "gemini" });
  }
  return r;
}

// Chave recusada: só é o fim da linha se foi a do Gemini (a da OpenAI recusada passa para o Gemini)
export const chaveRecusada = (provedor, status) => provedor === "gemini" && (status === 401 || status === 403);
