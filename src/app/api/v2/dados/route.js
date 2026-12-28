// POST /api/v2/dados  { op, tabela, ... }  ->  dados de quem está logado (baralhos no banco, fase 2)
// O usuário vem da sessão do login; o navegador nunca diz de quem são os dados.
import { usuarioAtual } from "@/lib/auth/server";
import { executar } from "@/lib/dados/dadosServidor.js";

export async function POST(request) {
  const usuario = await usuarioAtual();
  if (!usuario) return Response.json({ erro: "Entre na sua conta para usar os baralhos salvos." }, { status: 401 });
  if (!process.env.DATABASE_URL) return Response.json({ erro: "Banco não configurado." }, { status: 503 });

  const pedido = (await request.json().catch(() => null)) || {};
  try {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(process.env.DATABASE_URL.trim());
    let resultado;
    try {
      resultado = await executar(sql, usuario.id, pedido);
    } catch (e) {
      // Falha de rede (o Neon acorda do repouso, ou a conexão caiu): tenta mais uma vez antes de desistir
      if (!/fetch failed|ETIMEDOUT|ECONNRESET|socket|network|timeout/i.test(`${e?.message} ${e?.cause?.message ?? ""}`)) throw e;
      console.warn("[v2/dados] rede falhou, tentando de novo:", e?.message);
      await new Promise((r) => setTimeout(r, 800));
      resultado = await executar(sql, usuario.id, pedido);
    }
    return Response.json({ resultado: resultado ?? null });
  } catch (e) {
    const detalhe = [e?.message, e?.cause?.message].filter(Boolean).join(" · ");
    console.error("[v2/dados]", pedido.op, pedido.tabela, detalhe);
    const conhecido = /desconhecid/.test(e?.message || "");
    // Em desenvolvimento o motivo real aparece na tela; em produção, só a mensagem genérica
    const generica = process.env.NODE_ENV === "production" ? "Não consegui acessar o banco agora." : `Não consegui acessar o banco agora (${pedido.op} ${pedido.tabela}: ${detalhe}).`;
    return Response.json({ erro: conhecido ? e.message : generica }, { status: conhecido ? 400 : 500 });
  }
}
