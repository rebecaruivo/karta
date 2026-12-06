// Banco de imagens: a escolha de foto de cada palavra é feita uma vez e reaproveitada por qualquer pessoa.
// Guarda também o "nenhuma foto serve", para não pagar de novo a mesma busca sem resultado.
// Só o endereço e o crédito da foto ficam guardados; o arquivo continua na Pexels.
// A fila (imagens_fila) é o que o worker do GitHub Actions processa (worker/imagens.py).

export const ESQUEMA_IMAGENS = [
  `CREATE TABLE IF NOT EXISTS imagens_geradas (
    chave          text PRIMARY KEY,   -- img: + sha256(versão + o que a pessoa digitou + sentido)
    gloss          text NOT NULL,
    sentido        text,
    termo_busca    text,               -- a busca em inglês feita na Pexels
    foto           jsonb,              -- null = nenhuma das fotos servia
    motivo         text,               -- o que o juiz disse
    embedding      text,               -- modelo que separou as 3 melhores
    modelo_juiz    text,
    tokens_entrada integer,            -- do juiz e dos termos de busca (o custo é calculado no painel)
    tokens_saida   integer,
    usos           integer NOT NULL DEFAULT 0,
    criado_em      timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS imagens_fila (
    chave         text PRIMARY KEY,
    gloss         text NOT NULL,
    sentido       text,
    significado   text,
    status        text NOT NULL DEFAULT 'pendente',  -- pendente | feito | erro
    tentativas    integer NOT NULL DEFAULT 0,
    erro          text,
    criado_em     timestamptz NOT NULL DEFAULT now(),
    atualizado_em timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS imagens_fila_pendentes ON imagens_fila (status, criado_em)`,
];

export const MAX_TENTATIVAS = 3;

export function criarBancoImagens(sql) {
  let pronto = null;
  const garantir = () => (pronto ??= (async () => { for (const c of ESQUEMA_IMAGENS) await sql.query(c); })());
  return {
    // chaves → Map(chave → { foto, motivo }) com as escolhas já feitas (e conta o uso)
    async buscar(chaves) {
      await garantir();
      if (!chaves.length) return new Map();
      const linhas = await sql.query(`UPDATE imagens_geradas SET usos = usos + 1 WHERE chave = ANY($1) RETURNING chave, foto, motivo`, [chaves]);
      return new Map(linhas.map((l) => [l.chave, { foto: l.foto ?? null, motivo: l.motivo }]));
    },
    // Põe na fila as que faltam. Devolve quantas entraram agora (as que já estavam esperando não contam).
    // Uma que deu erro volta para a fila, até MAX_TENTATIVAS.
    async enfileirar(itens) {
      await garantir();
      let novas = 0;
      for (const i of itens) {
        const linhas = await sql.query(
          `INSERT INTO imagens_fila (chave, gloss, sentido, significado) VALUES ($1, $2, $3, $4)
           ON CONFLICT (chave) DO UPDATE SET status = 'pendente', atualizado_em = now()
             WHERE imagens_fila.status = 'erro' AND imagens_fila.tentativas < ${MAX_TENTATIVAS}
           RETURNING chave`,
          [i.chave, i.gloss, i.sense_hint ?? null, i.significado ?? null]
        );
        novas += linhas.length;
      }
      return novas;
    },
  };
}

export async function bancoImagensProducao() {
  if (!process.env.DATABASE_URL) return null;
  const { neon } = await import("@neondatabase/serverless");
  return criarBancoImagens(neon(process.env.DATABASE_URL));
}
