// Limpieza de la respuesta del LLM. Correr: npx tsx llm.check.ts
import assert from "node:assert";
import { limpiarRespuesta } from "./convex/llm.ts";

assert.strictEqual(limpiarRespuesta("  hola  "), "hola");
assert.strictEqual(limpiarRespuesta("<think>razono</think>Respuesta"), "Respuesta");
assert.strictEqual(limpiarRespuesta("<THINK>a\nb</THINK>\n\nok"), "ok");
assert.strictEqual(limpiarRespuesta(""), "");

console.log("llm.check.ts OK");
