// Testa o cliente no formato da OpenAI (OpenAI e Groq) com a "cara" do Gemini (sem rede: fetch simulado)
import { criarClienteOpenAI, paraJsonSchema } from "../src/lib/ia/openai.js";
import { candidatos, chaveRecusada } from "../src/lib/ia/provedores.js";
import { usoDaResposta, custoDaChamada } from "../src/lib/ia/custos.js";

let falhas = 0;
const conferir = (ok, nome) => { console.log(`${ok ? "✓" : "✗"} ${nome}`); if (!ok) falhas++; };

const esquema = paraJsonSchema({ type: "OBJECT", properties: { words: { type: "ARRAY", items: { type: "OBJECT", properties: { lemma: { type: "STRING" } }, propertyOrdering: ["lemma"] } }, x: { type: "STRING", nullable: true } }, required: ["words"], propertyOrdering: ["words"] });
conferir(esquema.type === "object" && esquema.properties.words.items.properties.lemma.type === "string" && !("propertyOrdering" in esquema), "esquema do Gemini vira JSON Schema");
conferir(JSON.stringify(esquema.properties.x.type) === '["string","null"]', "nullable vira [tipo, null]");

let pedido = null;
const fetchOk = async (url, init) => { pedido = { url, ...init, corpo: JSON.parse(init.body) }; return new Response(JSON.stringify({ model: "gpt-6-luna-2026-11-01", choices: [{ message: { content: '{"words":[]}' } }], usage: { prompt_tokens: 1000, completion_tokens: 300, completion_tokens_details: { reasoning_tokens: 100 } } }), { status: 200 }); };
const ai = criarClienteOpenAI({ apiKey: "k", fetchFn: fetchOk });
const r = await ai.models.generateContent({ model: "gpt-6-luna", contents: "oi", config: { systemInstruction: "sis", responseMimeType: "application/json", responseSchema: { type: "OBJECT", properties: {} } } });
conferir(r.text === '{"words":[]}' && JSON.parse(r.text).words.length === 0, "devolve o texto como o Gemini (r.text)");
conferir(pedido.corpo.messages[0].role === "system" && pedido.corpo.messages[1].content === "oi", "instrução de sistema e pedido viram mensagens");
conferir(pedido.corpo.response_format.type === "json_schema", "pede saída no formato do esquema");
conferir(pedido.headers.Authorization === "Bearer k", "manda a chave no cabeçalho");
const uso = usoDaResposta(r, "gpt-6-luna");
conferir(uso.modelo === "gpt-6-luna-2026-11-01" && uso.entrada === 1000 && uso.saida === 200 && uso.pensamento === 100, "tokens lidos como no Gemini (raciocínio separado)");
const c = custoDaChamada(uso);
conferir(Math.abs(c.usd - (1000 * 0.1 + 300 * 0.5) / 1e6) < 1e-12 && c.estimado === false, "custo com o preço do GPT-6 Luna");

const fetch503 = async () => new Response(JSON.stringify({ error: { message: "sobrecarregado" } }), { status: 503 });
try { await criarClienteOpenAI({ apiKey: "k", fetchFn: fetch503 }).models.generateContent({ model: "m", contents: "x" }); conferir(false, "erro vira exceção"); }
catch (e) { conferir(e.status === 503 && e.provedor === "openai", "erro da OpenAI vira exceção com status (a rota passa para o próximo)"); }

const fila = candidatos({ chaveGemini: "g", modelosGemini: ["gemini-a", "gemini-a", "gemini-b"], chaveGroq: "q", modelosGroq: ["qwen/qwen3.8-27b"], chaveOpenAI: "" });
conferir(fila.map((f) => `${f.provedor}:${f.modelo}`).join(",") === "groq:qwen/qwen3.8-27b,gemini:gemini-a,gemini:gemini-b", "Groq primeiro, Gemini de reserva, sem repetir");
conferir(candidatos({ chaveGemini: "g", modelosGemini: ["gemini-a"], chaveGroq: "", chaveOpenAI: "" }).every((f) => f.provedor === "gemini"), "sem chave da Groq: só Gemini, como antes");
conferir(candidatos({ chaveGemini: null, modelosGemini: ["x"], chaveGroq: "q", modelosGroq: ["m"], chaveOpenAI: "" }).length === 1, "só com a chave da Groq também funciona");

let urlGroq = null;
const fetchGroq = async (url) => { urlGroq = url; return new Response(JSON.stringify({ model: "qwen/qwen3.8-27b", choices: [{ message: { content: '<think>hmm</think>\n{"ok":true}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 }); };
const rg = await criarClienteOpenAI({ apiKey: "q", url: "https://api.groq.com/openai/v1/chat/completions", provedor: "groq", fetchFn: fetchGroq }).models.generateContent({ model: "qwen/qwen3.8-27b", contents: "x" });
conferir(urlGroq.includes("api.groq.com") && JSON.parse(rg.text).ok === true, "Groq: mesma API, e o raciocínio <think> é removido antes do JSON");
conferir(custoDaChamada(usoDaResposta(rg, "qwen/qwen3.8-27b")).usd === 0, "Groq no plano grátis custa zero no painel");
const filaOR = candidatos({ chaveGemini: "g", modelosGemini: ["gemini-a"], chaveOpenRouter: "r", modelosOpenRouter: ["openrouter/free"], chaveGroq: "", chaveOpenAI: "" });
conferir(filaOR.map((f) => `${f.provedor}:${f.modelo}`).join(",") === "openrouter:openrouter/free,gemini:gemini-a", "OpenRouter primeiro, Gemini de reserva");
conferir(custoDaChamada({ modelo: "meta-llama/llama-4-scout:free", entrada: 100, saida: 50 }).usd === 0, "modelo :free do OpenRouter custa zero");
conferir(!chaveRecusada("openai", 401) && chaveRecusada("gemini", 403), "chave da Groq/OpenAI recusada passa para o Gemini");

console.log(falhas ? `\n${falhas} teste(s) falharam.` : "\nTodos os testes passaram.");
process.exit(falhas ? 1 : 0);
