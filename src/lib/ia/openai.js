// Cliente mínimo para APIs no formato da OpenAI (OpenRouter, Groq e a própria OpenAI usam a mesma API),
// com a mesma "cara" do @google/genai: ai.models.generateContent({ model, contents, config }).
// Assim os módulos (modulo1, modulo2, analise) não mudam: recebem um "ai" e chamam generateContent.
// Usa a Chat Completions por fetch (sem SDK) e devolve { text, usageMetadata, modelVersion } como o Gemini,
// para o custos.js ler os tokens do mesmo jeito.

export const URL_OPENAI = "https://api.openai.com/v1/chat/completions";
export const URL_GROQ = "https://api.groq.com/openai/v1/chat/completions";
export const URL_OPENROUTER = "https://openrouter.ai/api/v1/chat/completions";

// Esquema do Gemini (Type.OBJECT, propertyOrdering, nullable) → JSON Schema comum
export function paraJsonSchema(s) {
  if (Array.isArray(s)) return s.map(paraJsonSchema);
  if (!s || typeof s !== "object") return s;
  const r = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "propertyOrdering" || k === "nullable") continue;
    if (k === "type") r.type = String(v).toLowerCase();
    else if (k === "properties") r.properties = Object.fromEntries(Object.entries(v).map(([p, d]) => [p, paraJsonSchema(d)]));
    else if (k === "items") r.items = paraJsonSchema(v);
    else r[k] = v;
  }
  if (s.nullable && r.type) r.type = [r.type, "null"];
  return r;
}

function textoDe(contents) {
  if (typeof contents === "string") return contents;
  if (Array.isArray(contents)) return contents.map(textoDe).join("\n");
  if (contents?.parts) return contents.parts.map((p) => p.text ?? "").join("\n");
  if (contents?.text) return contents.text;
  return JSON.stringify(contents);
}

export function criarClienteOpenAI({ apiKey, url = URL_OPENAI, provedor = "openai", fetchFn = fetch } = {}) {
  return {
    provedor,
    models: {
      async generateContent({ model, contents, config = {} }) {
        const mensagens = [];
        if (config.systemInstruction) mensagens.push({ role: "system", content: textoDe(config.systemInstruction) });
        mensagens.push({ role: "user", content: textoDe(contents) });
        const corpo = { model, messages: mensagens };
        if (config.responseSchema) {
          corpo.response_format = { type: "json_schema", json_schema: { name: "resposta", schema: paraJsonSchema(config.responseSchema), strict: false } };
        } else if (config.responseMimeType === "application/json") {
          corpo.response_format = { type: "json_object" };
        }
        const resp = await fetchFn(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(corpo),
          signal: AbortSignal.timeout(config.httpOptions?.timeout ?? 60_000),
        });
        const dados = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const e = new Error(dados?.error?.message || `${provedor} respondeu ${resp.status}`);
          e.status = resp.status;
          e.provedor = provedor;
          throw e;
        }
        const u = dados.usage || {};
        const raciocinio = u.completion_tokens_details?.reasoning_tokens ?? 0;
        return {
          // Modelos que "pensam" (Qwen 3) podem mandar o raciocínio entre <think>…</think> antes do JSON
          text: String(dados.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(),
          modelVersion: dados.model || model,
          usageMetadata: {
            promptTokenCount: u.prompt_tokens ?? 0,
            candidatesTokenCount: Math.max((u.completion_tokens ?? 0) - raciocinio, 0),
            thoughtsTokenCount: raciocinio,
          },
        };
      },
    },
  };
}
