// Única puerta al LLM. Detrás de esta interfaz para poder cambiar de proveedor (p. ej. Ollama
// self-hosted, que elimina la transferencia internacional: ver CLAUDE.md) sin tocar a las guías.
//
// Modelo vía env FIREWORKS_MODEL; este default es el respaldo.
// Historia: gpt-oss-120b se usó hasta que Fireworks lo deprecó (2026-11-07) y le quitó el
// serverless: desde entonces responde 404 "Model not found ... not deployed" y Luna quedaba
// "en silencio". El 2026-11-25 se pasó a deepseek-v4p1-flash tras probar 5 candidatos con el
// prompt real (3,4 s, español neutro, usa la carta). Con reasoning_effort "low" el razonamiento
// va a `reasoning_content` y `content` queda limpio; igual el razonamiento gasta max_tokens, por
// eso las lecturas de tarot piden 2500 (con 800/1500 llegaban vacías o cortadas).
// Antes de cambiar de modelo: GET /v1/accounts/fireworks/models/<id> debe decir
// supportsServerless: true y sin deprecationDate.
const DEFAULT_MODEL = "accounts/fireworks/models/deepseek-v4p1-flash";
const FIREWORKS_URL = "https://api.fireworks.ai/inference/v1/chat/completions";

export type MensajeLLM = { role: "system" | "user" | "assistant"; content: string };

// Un 404 casi siempre es el modelo deprecado o sin serverless, no la clave. 402/412 = sin
// créditos; 429 = límite de tasa.
export class ErrorLLM extends Error {
  constructor(public status: number, mensaje: string) {
    super(mensaje);
  }
}

// Descarta lo que no es respuesta y a veces se filtra: bloques <think>, etiquetas <budget...>
// y la línea "[Request interrupted by user]".
export const limpiarRespuesta = (s: string) =>
  s.replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^[\s\S]*<\/think>/i, "") // razonamiento sin <think> de apertura
    .replace(/^[\s\S]*<\/ds_safety>\s*(Safe|Unsafe)?/i, "") // clasificador de seguridad de DeepSeek
    .replace(/<budget[^>]*>[\s\S]*?<\/budget[^>]*>/gi, "")
    .replace(/^\[Request interrupted[^\]]*\]\s*$/gim, "")
    .trim();

// Respuesta cortada por max_tokens ("basta un gest"): se corta en la última frase completa.
export const hastaUltimaFrase = (s: string) => {
  const m = s.match(/^[\s\S]*[.!?…)](?=\s|$)/);
  return m ? m[0].trim() : s;
};

// Devuelve el texto de la respuesta. Si se corta por el tope (el razonamiento se come
// max_tokens: llegaba vacía o a medias, "basta un gest", 2026-12-01), reintenta una vez con el
// doble; si vuelve a cortarse, se queda con las frases completas. Vacía dos veces: "…".
export async function llamarModelo(messages: MensajeLLM[], maxTokens = 800): Promise<string> {
  const model = process.env.FIREWORKS_MODEL ?? DEFAULT_MODEL;
  let cortada = "";
  for (let intento = 1, tope = maxTokens; intento <= 2; intento++, tope *= 2) {
    const t0 = Date.now();
    const res = await fetch(FIREWORKS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.FIREWORKS_API}` },
      body: JSON.stringify({ model, messages, max_tokens: tope, temperature: 0.8, reasoning_effort: "low" }),
    });
    if (!res.ok) throw new ErrorLLM(res.status, `Fireworks ${res.status} (modelo ${model}): ${await res.text()}`);
    const data = await res.json();
    // Diagnóstico de latencia y costo, sin contenido.
    const u = data.usage ?? {};
    console.log(`[llm] ${Date.now() - t0} ms · entrada ${u.prompt_tokens ?? "?"} · salida ${u.completion_tokens ?? "?"} tokens · ${data.choices?.[0]?.finish_reason}`);
    const texto = limpiarRespuesta(data.choices?.[0]?.message?.content ?? "");
    if (data.choices?.[0]?.finish_reason !== "length" && texto) return texto;
    if (texto) cortada = hastaUltimaFrase(texto);
    console.log(`[llm] respuesta ${texto ? "cortada" : "vacía"} (finish_reason=${data.choices?.[0]?.finish_reason}), intento ${intento}`);
  }
  return cortada || "…";
}
