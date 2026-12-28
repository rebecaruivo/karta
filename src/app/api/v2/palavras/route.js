// POST /api/v2/palavras  { theme, level, count, existing_words? }  ->  WordList (Módulo 1)
import { candidatos, chaveRecusada } from "@/lib/ia/provedores.js";
import { gerarPalavras, VERSAO_PROMPT_M1 } from "@/features/criacao/modulo1-palavras.js";
import { validarTema, LIMITES } from "@/features/criacao/portaEntrada.js";
import { escolherChave, respostaSemChave } from "@/lib/ia/chaveServidor";
import { idiomaOpcional } from "@/lib/idiomas.js";
import dicionario from "@/features/criacao/dados/hsk.js";

export const maxDuration = 60;

// Módulo 1: escolher as palavras do tema pede um modelo mais forte (só com Flash-Lite as sugestões
// fugiam do tema). É uma chamada por baralho, então cabe no limite diário do 3.5 Flash no plano grátis.
// Ele dava 503/504 e levava ~45 s para desistir: agora o tempo-limite é 25 s e os Flash-Lite assumem.
// (Lembrete: com o lite antigo aparecia caractere trocado em chinês, ex. 戹果 por 苹果; o dicionário HSK confere.)
const MODELOS = [
  process.env.GEMINI_THEME_MODEL || "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  ...(process.env.GEMINI_FALLBACK_MODEL || "gemini-3.1-flash-lite,gemini-flash-lite-latest").split(","),
].map((m) => m.trim()).filter((m, i, l) => m && l.indexOf(m) === i);

export async function POST(request) {
  const { chave } = escolherChave(request);
  const fila = candidatos({ chaveGemini: chave, modelosGemini: MODELOS }); // Groq (grátis) primeiro, Gemini de reserva
  if (!fila.length) return respostaSemChave();

  const corpo = (await request.json().catch(() => ({}))) || {};
  const { tema, erro } = validarTema(corpo.theme);
  if (erro) return Response.json({ erro }, { status: 400 });
  const cfg = idiomaOpcional(corpo.target_language);
  if (!cfg) return Response.json({ erro: "Idioma inválido." }, { status: 400 });
  const nivel = corpo.level || cfg.niveis[0];
  if (!cfg.niveis.includes(nivel)) return Response.json({ erro: "Nível inválido para esse idioma." }, { status: 400 });
  const count = Number(corpo.count);
  if (!Number.isInteger(count) || count < LIMITES.minPalavras || count > LIMITES.maxPalavras) {
    return Response.json({ erro: `A quantidade precisa ser entre ${LIMITES.minPalavras} e ${LIMITES.maxPalavras}.` }, { status: 400 });
  }
  const existing_words = Array.isArray(corpo.existing_words) ? corpo.existing_words.slice(0, 500) : [];

  let ultimo = null;
  for (const { ai, modelo, provedor } of fila) {
    try {
      const r = await gerarPalavras(ai, modelo, { theme: tema, level: nivel, count, existing_words, target_language: cfg.codigo }, { dicionario: cfg.codigo === "zh" ? dicionario : null });
      return Response.json({ ...r, modelo, versaoPrompt: VERSAO_PROMPT_M1 });
    } catch (e) {
      const status = Number(e?.status) || 0;
      ultimo = { status, detalhe: e?.message };
      console.error(`[v2/palavras] ${modelo} falhou (${provedor}, status ${status}): ${e?.message}`);
      if (chaveRecusada(provedor, status)) return Response.json({ erro: "O Google recusou a chave da API. Confira em Configurações." }, { status: 502 });
    }
  }
  return Response.json(
    { erro: ultimo?.status === 429 ? "Limite gratuito do Gemini atingido. Tente em um minuto." : "A IA não respondeu agora. Tente de novo.", detalhe: ultimo?.detalhe },
    { status: 502 }
  );
}
