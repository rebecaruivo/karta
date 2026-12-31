// Testes do banco de áudios (sem rede): chave, encontrou/não encontrou, só guarda texto do banco de palavras,
// e falha ao guardar não quebra nada.
import { chaveAudio, criarBancoAudios, VERSAO_VOZ } from "../src/features/audio/bancoAudios.js";

let falhas = 0;
const conferir = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) falhas++; };

// Um "Postgres" de mentira que entende só as consultas do banco de áudios
function sqlFalso(palavras) {
  const audios = new Map();
  return {
    audios,
    async query(texto, v = []) {
      if (texto.startsWith("CREATE")) return [];
      if (texto.startsWith("UPDATE audios_gerados")) {
        const a = audios.get(v[0]); if (!a) return [];
        a.usos++; return [{ url: a.url }];
      }
      if (texto.includes("FROM palavras_geradas")) {
        const [idioma, t] = v;
        return palavras.some((p) => p.idioma === idioma && (p.lemma === t || p.frase === t || (p.leitura ?? "").split(" (")[0] === t)) ? [{ ok: 1 }] : [];
      }
      if (texto.startsWith("INSERT INTO audios_gerados")) {
        if (!audios.has(v[0])) audios.set(v[0], { url: v[5], usos: 0, modelo: v[4] });
        return [];
      }
      throw new Error("consulta inesperada: " + texto.slice(0, 40));
    },
  };
}

console.log("— Chave");
const k = chaveAudio({ idioma: "zh", texto: "水果", voz: "Kore" });
conferir(k === chaveAudio({ idioma: "zh", texto: "  水果 ", voz: "Kore" }) && /^[0-9a-f]{64}$/.test(k), "a mesma gravação tem a mesma chave (espaços nas pontas não contam)");
conferir(k !== chaveAudio({ idioma: "ja", texto: "水果", voz: "Kore" }), "o mesmo texto em outro idioma é outra gravação (水 em japonês soa diferente)");
conferir(k !== chaveAudio({ idioma: "zh", texto: "水果", voz: "Puck" }), "outra voz, outra gravação");
conferir(VERSAO_VOZ >= 1, "a chave tem versão, para trocar o jeito de gerar sem misturar gravações antigas");

console.log("\n— Encontrou / não encontrou");
const palavras = [
  { idioma: "zh", lemma: "水果", frase: "我喜欢吃水果。", leitura: "shuǐguǒ" },
  { idioma: "ja", lemma: "水", frase: "水を飲みます。", leitura: "みず (mizu)" },
];
const sql = sqlFalso(palavras);
const arquivos = new Map();
let envios = 0;
const banco = criarBancoAudios({
  sql,
  guardarArquivo: async (caminho, bytes) => { envios++; arquivos.set(caminho, bytes); return `https://blob/${caminho}`; },
  baixar: async (url) => arquivos.get(url.replace("https://blob/", "")),
});
const wav = Buffer.from("RIFF-de-mentira");
conferir((await banco.buscar({ idioma: "zh", texto: "水果", voz: "Kore" })) === null, "antes de gerar, o banco não tem a gravação");
conferir(await banco.guardar({ idioma: "zh", texto: "水果", voz: "Kore", modelo: "tts", bytes: wav }), "gravação de uma palavra do banco de palavras é guardada");
const achado = await banco.buscar({ idioma: "zh", texto: "水果", voz: "Kore" });
conferir(achado?.bytes.equals(wav), "a segunda pessoa recebe a mesma gravação, sem chamar o Gemini");
conferir([...sql.audios.values()][0].usos === 1, "cada reaproveitamento é contado");

console.log("\n— Só guarda o que é do banco de palavras");
conferir(await banco.guardar({ idioma: "zh", texto: "我喜欢吃水果。", voz: "Kore", modelo: "tts", bytes: wav }), "a frase do banco de palavras também entra");
conferir(await banco.guardar({ idioma: "ja", texto: "みず", voz: "Kore", modelo: "tts", bytes: wav }), "japonês: a leitura em kana (o que vai para a voz) entra");
const antes = envios;
conferir(!(await banco.guardar({ idioma: "zh", texto: "qualquer texto que alguém mandou", voz: "Kore", modelo: "tts", bytes: wav })) && envios === antes, "texto fora do banco de palavras não é guardado nem enviado ao Blob");
conferir(!(await banco.guardar({ idioma: "ja", texto: "水果", voz: "Kore", modelo: "tts", bytes: wav })), "a palavra precisa ser do mesmo idioma");

console.log("\n— Falhas não quebram");
const quebrado = criarBancoAudios({ sql: sqlFalso(palavras), guardarArquivo: async () => { throw new Error("limite do Blob"); }, baixar: async () => null });
let lancou = false;
try { await quebrado.guardar({ idioma: "zh", texto: "水果", voz: "Kore", modelo: "tts", bytes: wav }); } catch { lancou = true; }
conferir(lancou, "falha no Blob chega a quem chamou, que registra e segue (a rota responde o áudio antes de guardar)");
const semBanco = criarBancoAudios({ sql: { query: async (t) => { if (t.startsWith("CREATE")) return []; throw new Error("sem tabela"); } }, guardarArquivo: async () => "x", baixar: async () => null });
conferir(!(await semBanco.podeGuardar({ idioma: "zh", texto: "水果" })), "sem banco de palavras, nada é guardado");

console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : "\nTodos os testes passaram.");
process.exit(falhas ? 1 : 0);
