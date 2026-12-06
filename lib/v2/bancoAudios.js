// Banco de áudios: cada gravação é gerada uma vez e reaproveitada por qualquer pessoa.
//
// Mesma ideia do banco de palavras, aplicada à voz, que é 80% do custo de um baralho (docs/custos.md).
// - Chave: idioma + texto exato + voz + versão. O modelo que gerou não entra: qualquer gravação boa
//   do mesmo texto com a mesma voz serve. Trocar a voz ou o jeito de gerar = subir VERSAO_VOZ.
// - Só entra no banco o texto que existe no banco de palavras (a palavra, a leitura ou a frase).
//   Assim ninguém usa a rota para guardar um texto qualquer, e o banco cresce só com vocabulário real.
// - Os arquivos ficam no Vercel Blob (público, por endereço); o Postgres guarda a chave e o endereço.
// - Tudo que falha aqui (banco fora, limite do Blob) só desliga o reaproveitamento: o áudio
//   continua sendo gerado e tocado normalmente.
import { createHash } from "node:crypto";

export const VERSAO_VOZ = 1;

export function chaveAudio({ idioma, texto, voz }) {
  const normal = String(texto ?? "").normalize("NFC").trim();
  return createHash("sha256").update(`v${VERSAO_VOZ}|${idioma}|${voz}|${normal}`).digest("hex");
}

export const ESQUEMA_AUDIOS = [
  `CREATE TABLE IF NOT EXISTS audios_gerados (
    chave      text PRIMARY KEY,        -- sha256 de versão + idioma + voz + texto
    idioma     text NOT NULL,
    texto      text NOT NULL,
    voz        text NOT NULL,
    modelo     text,                    -- modelo que gerou (informativo)
    url        text NOT NULL,           -- arquivo no Vercel Blob
    bytes      integer,
    usos       integer NOT NULL DEFAULT 0, -- quantas vezes foi reaproveitada
    criado_em  timestamptz NOT NULL DEFAULT now()
  )`,
];

// sql: cliente do Neon (sql.query). guardarArquivo(caminho, bytes) → url. baixar(url) → bytes.
// Injetados para os testes rodarem sem rede (scripts/testar-audios.mjs).
export function criarBancoAudios({ sql, guardarArquivo, baixar }) {
  let pronto = null;
  const garantir = () => (pronto ??= Promise.all(ESQUEMA_AUDIOS.map((c) => sql.query(c))));

  return {
    // Gravação já existente: devolve os bytes e conta o uso. null se não houver.
    async buscar({ idioma, texto, voz }) {
      await garantir();
      const chave = chaveAudio({ idioma, texto, voz });
      const [linha] = await sql.query(`UPDATE audios_gerados SET usos = usos + 1 WHERE chave = $1 RETURNING url`, [chave]);
      if (!linha) return null;
      return { bytes: await baixar(linha.url), chave };
    },

    // O texto pertence ao banco de palavras? (palavra, leitura em kana ou frase)
    async podeGuardar({ idioma, texto }) {
      const normal = String(texto ?? "").normalize("NFC").trim();
      try {
        const [linha] = await sql.query(
          `SELECT 1 AS ok FROM palavras_geradas
           WHERE idioma = $1 AND (lemma = $2 OR frase = $2 OR split_part(leitura, ' (', 1) = $2) LIMIT 1`,
          [idioma, normal]
        );
        return Boolean(linha);
      } catch {
        return false; // sem banco de palavras, nada é guardado
      }
    },

    // Guarda uma gravação nova (só se o texto for do banco de palavras). Devolve true se guardou.
    async guardar({ idioma, texto, voz, modelo, bytes }) {
      await garantir();
      if (!(await this.podeGuardar({ idioma, texto }))) return false;
      const chave = chaveAudio({ idioma, texto, voz });
      const url = await guardarArquivo(`voz/${chave}.wav`, bytes);
      await sql.query(
        `INSERT INTO audios_gerados (chave, idioma, texto, voz, modelo, url, bytes) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (chave) DO NOTHING`,
        [chave, idioma, String(texto).normalize("NFC").trim(), voz, modelo, url, bytes.length]
      );
      return true;
    },
  };
}

// Versão de produção: Neon + Vercel Blob. null quando falta configuração (o app segue sem o banco de áudios).
export async function bancoAudiosProducao() {
  if (!process.env.DATABASE_URL || !process.env.BLOB_READ_WRITE_TOKEN) return null;
  const { neon } = await import("@neondatabase/serverless");
  const { put } = await import("@vercel/blob");
  return criarBancoAudios({
    sql: neon(process.env.DATABASE_URL),
    guardarArquivo: async (caminho, bytes) =>
      (await put(caminho, bytes, { access: "public", contentType: "audio/wav", addRandomSuffix: false, allowOverwrite: true })).url,
    baixar: async (url) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Blob respondeu ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    },
  });
}
