// POST /api/v2/voz  { texto }  ->  áudio WAV
// Mesma estratégia da geração de texto: modelo principal, reservas,
// novas tentativas em sobrecarga e tempo limite por chamada.

import { GoogleGenAI } from "@google/genai";
import { pcmParaWav, removerCertificadoC2PA } from "@/features/audio/wav";
import { escolherChave, respostaSemChave } from "@/lib/ia/chaveServidor";
import { idiomaOpcional } from "@/lib/idiomas.js";
import { usoDaResposta, custoDaChamada } from "@/lib/ia/custos.js";
import { bancoAudiosProducao } from "@/features/audio/bancoAudios.js";
import { after } from "next/server";

export const maxDuration = 60;

const MODELOS = [
  process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts",
  ...(process.env.GEMINI_TTS_FALLBACK || "gemini-2.5-flash-preview-tts,gemini-3.1-flash-tts-preview").split(","),
]
  .map((m) => m.trim())
  .filter((m, i, lista) => m && lista.indexOf(m) === i);

const VOZ = process.env.GEMINI_TTS_VOICE || "Kore";
const LIMITE_TEXTO = 200; // caracteres: evita uso abusivo da rota
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

export async function POST(request) {
  const { texto, idioma } = (await request.json().catch(() => ({}))) || {};
  // Idioma explícito: sem ele, um kanji como 水 pode sair em mandarim
  const cfgIdioma = idiomaOpcional(idioma);
  const codigoIdioma = cfgIdioma?.codigoVoz;
  if (typeof texto !== "string" || !texto.trim() || texto.length > LIMITE_TEXTO) {
    return Response.json({ erro: `Texto inválido (1 a ${LIMITE_TEXTO} caracteres).` }, { status: 400 });
  }

  // 1. Banco de áudios: se alguém já gerou este texto com esta voz, devolve a mesma gravação.
  //    Não chama o Gemini, custa zero e funciona até para quem não tem chave.
  let banco = null;
  if (cfgIdioma) {
    try { banco = await bancoAudiosProducao(); } catch (e) { console.error("[voz] banco de áudios indisponível:", e?.message); }
  }
  const pedidoBanco = { idioma: cfgIdioma?.codigo, texto, voz: VOZ };
  if (banco) {
    try {
      const achado = await banco.buscar(pedidoBanco);
      if (achado) {
        return new Response(achado.bytes, {
          headers: { "Content-Type": "audio/wav", "X-Modelo": "banco de áudios", "Cache-Control": "no-store", "X-Custo-Usd": "0", "X-Tokens": "0", "X-Do-Banco": "1" },
        });
      }
    } catch (e) { console.error("[voz] falhou ao consultar o banco de áudios, gerando:", e?.message); }
  }

  // 2. Não estava no banco: gera com o Gemini (precisa de chave)
  const { chave } = escolherChave(request);
  if (!chave) return respostaSemChave();

  const ai = new GoogleGenAI({ apiKey: chave });
  let ultimo = null;

  for (const modelo of MODELOS) {
    let comIdioma = Boolean(codigoIdioma);
    for (let t = 1; t <= 2; t++) {
      try {
        const r = await ai.models.generateContent({
          model: modelo,
          contents: texto.trim(),
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: VOZ } },
              ...(comIdioma ? { languageCode: codigoIdioma } : {}),
            },
            httpOptions: { timeout: 20_000 },
          },
        });
        const dados = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
        if (!dados) throw Object.assign(new Error("Resposta sem áudio."), { status: 500 });

        // Remove o certificado C2PA que alguns modelos colam no fim do áudio (senão vira chiado)
        const { pcm, removidos } = removerCertificadoC2PA(Buffer.from(dados, "base64"));
        if (removidos) console.log(`[voz] ${modelo}: ${removidos} bytes de certificado C2PA removidos`);
        const wav = pcmParaWav(pcm);
        // A resposta é o próprio áudio, então o custo da chamada vai nos cabeçalhos
        const custo = custoDaChamada(usoDaResposta(r, modelo));
        // Guarda no banco de áudios depois de responder (a pessoa não espera o upload).
        // Só entra se o texto for do banco de palavras; falha aqui não afeta quem pediu.
        if (banco) {
          after(async () => {
            try { await banco.guardar({ ...pedidoBanco, modelo: custo.modelo, bytes: wav }); }
            catch (e) { console.error("[voz] não consegui guardar no banco de áudios:", e?.message); }
          });
        }
        return new Response(wav, {
          headers: {
            "Content-Type": "audio/wav", "X-Modelo": custo.modelo, "Cache-Control": "no-store",
            "X-Custo-Usd": custo.usd === null ? "" : String(custo.usd), "X-Tokens": String(custo.tokens),
            ...(custo.estimado ? { "X-Custo-Estimado": "1" } : {}),
          },
        });
      } catch (e) {
        const status = Number(e?.status) || 0;
        ultimo = { status, detalhe: e?.message || String(e) };
        console.error(`[voz] ${modelo} tentativa ${t} falhou (status ${status}): ${ultimo.detalhe}`);

        if (status === 401 || status === 403) {
          return Response.json({ erro: "O Google recusou a chave da API. Confira a chave em Configurações.", detalhe: ultimo.detalhe }, { status: 502 });
        }
        if (status === 429) break; // cota deste modelo acabou: tenta o próximo
        // Se o modelo recusar o campo de idioma (400), tenta de novo sem ele
        if (status === 400 && comIdioma) { comIdioma = false; t--; continue; }
        const temporario = status === 503 || status === 500 || status === 0;
        if (!temporario) break;
        if (t === 1) await esperar(1000);
      }
    }
  }

  const semCota = ultimo?.status === 429;
  return Response.json(
    {
      erro: semCota
        ? "Limite gratuito de voz atingido. Os áudios já gerados ficaram salvos; tente de novo em um minuto."
        : "Não foi possível gerar o áudio agora.",
      detalhe: ultimo?.detalhe,
    },
    { status: semCota ? 429 : 502 }
  );
}
