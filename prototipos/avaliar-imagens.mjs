// AVALIAÇÃO DO PROTÓTIPO DE IMAGEM: compara jeitos de escolher a foto contra as suas marcações.
//
// Uso: npm run avaliar:imagens -- prototipos/imagens-AAAA-MM-DD.json caminho/rotulos-imagens.json
//
// Para cada palavra rotulada, cada método decide: mostrar uma das 5 fotos, ou nenhuma (quando tem nota mínima).
// Acerto = mostrou uma foto que serve, ou não mostrou nada quando nenhuma servia.
import { readFileSync, writeFileSync } from "node:fs";
import { avaliar, METODOS, METODOS_JUIZ } from "../src/features/imagens/avaliacaoImagens.js";

const [arqResultados, arqRotulos] = process.argv.slice(2);
if (!arqResultados || !arqRotulos) { console.log("Uso: npm run avaliar:imagens -- prototipos/imagens-AAAA-MM-DD.json rotulos-imagens.json"); process.exit(1); }
const resultados = JSON.parse(readFileSync(arqResultados, "utf8"));
const rotulos = JSON.parse(readFileSync(arqRotulos, "utf8"));

const r = avaliar(resultados.palavras, rotulos);
const pct = (v) => (v === null ? "—" : `${Math.round(v * 100)}%`);

const linhas = [];
const l = (s = "") => { linhas.push(s); console.log(s); };
l(`# Faceta de imagem: avaliação (${new Date().toISOString().slice(0, 10)})`);
l();
l(`${r.n} palavras rotuladas (${r.semRotulo} sem rótulo, fora da conta). Em ${r.nenhumaServe} delas nenhuma das 5 fotos servia; em ${r.n - r.nenhumaServe}, pelo menos uma servia.`);
l(`Modelo: ${resultados.modelo} · custo estimado do protótipo: US$ ${resultados.custo_estimado_usd.toFixed(4)}`);
l();
l("## Sem nota mínima: sempre mostra uma foto");
l("| Método | A foto mostrada serve |");
l("|---|---|");
for (const m of r.semLimite) l(`| ${METODOS[m.metodo]} | ${pct(m.fotoBoa)} (${m.boas} de ${m.mostradas}) |`);
l();
l("## Com nota mínima: pode não mostrar nada");
l("Acerto geral = mostrou uma foto boa ou não mostrou nada quando nenhuma servia. A nota mínima foi escolhida nestas mesmas palavras, então o número é otimista: confirme numa segunda lista.");
l("| Método | Nota mínima | Acerto geral | Foto boa quando mostra | Sem foto | Abstratas sem foto |");
l("|---|---|---|---|---|---|");
// limite null = nenhuma nota mínima melhorou o acerto: o melhor é sempre mostrar a foto
for (const m of r.comLimite) l(`| ${METODOS[m.metodo]} | ${m.limite === null ? "nenhuma ajuda" : m.limite.toFixed(3)} | ${pct(m.acerto)} | ${pct(m.fotoBoa)} | ${m.semFoto} | ${m.abstratasSemFoto} de ${r.abstratas} |`);
l();
if (r.juiz) {
  const cj = resultados.juiz_custo;
  l("## Juiz de IA");
  l(`Modelo: ${resultados.palavras[0].juiz.modelo}${cj ? ` · ${cj.chamadas} chamadas · ${cj.estimado && !cj.usd ? "modelo fora da tabela de preços" : `US$ ${cj.usd.toFixed(4)} no total (≈ US$ ${(cj.usd / cj.chamadas).toFixed(5)} por chamada)`}` : ""}. O juiz pode responder "nenhuma": acerto geral conta isso como certo quando nenhuma foto servia.`);
  l("| Método | Acerto geral | Foto boa quando mostra | Sem foto | Abstratas sem foto |");
  l("|---|---|---|---|---|");
  for (const m of r.juiz) {
    const extra = m.metodo === "cascata" ? ` (folga mínima ${m.margem.toFixed(3)}; juiz chamado em ${m.perguntasAoJuiz} de ${r.n})` : "";
    l(`| ${METODOS_JUIZ[m.metodo]}${extra} | ${pct(m.acerto)} | ${pct(m.fotoBoa)} | ${m.semFoto} | ${m.abstratasSemFoto} de ${r.abstratas} |`);
  }
  l();
}
l("## Por tipo de palavra");
l(`| Tipo | Palavras | Alguma serve | 1ª foto serve | Embedding (inglês) serve |${r.juiz ? " Juiz (5 fotos) acerta |" : ""}`);
l(`|---|---|---|---|---|${r.juiz ? "---|" : ""}`);
for (const t of r.porTipo) l(`| ${t.tipo} | ${t.n} | ${t.algumaServe} | ${t.primeira} | ${t.melhor} |${r.juiz ? ` ${t.juiz} |` : ""}`);
l();
l("## Onde o embedding (português) e a 1ª foto discordaram");
for (const d of r.discordancias) l(`- **${d.pt}**: 1ª foto ${d.primeira ? "serve" : "não serve"}, escolhida (posição ${d.posicao + 1}) ${d.escolhida ? "serve" : "não serve"}`);

const saida = arqResultados.replace(/\.json$/, "-avaliacao.md");
writeFileSync(saida, linhas.join("\n") + "\n");
console.log(`\nRelatório em ${saida}`);
