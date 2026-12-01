// Limpieza de la respuesta del LLM. Correr: npx tsx llm.check.ts
import assert from "node:assert";
import { limpiarRespuesta } from "./convex/llm.ts";

assert.strictEqual(limpiarRespuesta("  hola  "), "hola");
assert.strictEqual(limpiarRespuesta("<think>razono</think>Respuesta"), "Respuesta");
assert.strictEqual(limpiarRespuesta("<THINK>a\nb</THINK>\n\nok"), "ok");
assert.strictEqual(limpiarRespuesta(""), "");

// Restos de plantilla que el modelo a veces filtra.
assert.strictEqual(limpiarRespuesta("<budget:token_budget>200000</budget:token_budget>\n[Request interrupted by user]\nHola"), "Hola");

console.log("llm.check.ts OK");
