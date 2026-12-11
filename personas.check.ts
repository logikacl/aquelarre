// Check de buildSystemPrompt (puro). Correr: npx tsx personas.check.ts
import assert from "node:assert";
import { buildSystemPrompt, buildCelestePrompt, FALLBACK_SYSTEM, DEFAULT_ORACLE, CELESTE_SYSTEM } from "./convex/personas.ts";

// Sin carta: devuelve el system tal cual.
assert.strictEqual(buildSystemPrompt("SOY LUNA", undefined), "SOY LUNA");

// Con carta parcial (solo sol/luna): agrega la línea de carta.
const p1 = buildSystemPrompt("BASE", { astro: { sun: "Aries", moon: "Tauro" }, birthTime: null });
assert.match(p1, /^BASE/);
assert.match(p1, /Carta del consultante: Sol en Aries, Luna en Tauro\./);

// Con ascendente incluido.
const p2 = buildSystemPrompt("BASE", { astro: { sun: "Aries", moon: "Tauro", asc: "Leo" }, birthTime: "14:30" });
assert.match(p2, /Sol en Aries, Luna en Tauro, Ascendente Leo\./);

// Le dice qué datos ya tiene, para que no los pida, sin revelar cuáles son.
assert.match(p1, /no sabe su hora/i);
assert.match(p2, /nunca se los pidas/);
assert.doesNotMatch(p2, /14:30/);
const p3 = buildSystemPrompt("BASE", { astro: { sun: "Aries", moon: "Tauro" }, birthTime: "14:30" });
assert.match(p3, /ciudad no permitió calcular el ascendente/);

// Carta vacía: no agrega línea.
assert.strictEqual(buildSystemPrompt("BASE", { astro: {} }), "BASE");

// Constantes exportadas.
assert.strictEqual(DEFAULT_ORACLE, "luna");
assert.ok(FALLBACK_SYSTEM.length > 0);

// Celeste: solo tarot, sin inventar cartas.
assert.match(CELESTE_SYSTEM, /^Eres Celeste/);
assert.match(CELESTE_SYSTEM, /nunca inventes ni nombres cartas/);

// Celeste: la tirada va al final del prompt.
assert.strictEqual(buildCelestePrompt("C", undefined), "C");
assert.strictEqual(buildCelestePrompt("C", "Tirada X"), "C\n\nTirada X");

// Ficha: va en ambos prompts; en Celeste, antes de la tirada.
assert.match(buildSystemPrompt("BASE", undefined, undefined, undefined, undefined, "- Se llama Ana."), /Se llama Ana/);
assert.strictEqual(buildSystemPrompt("BASE", undefined, undefined, undefined, undefined, undefined), "BASE");
const pc = buildCelestePrompt("C", "Tirada X", "- Se llama Ana.");
assert.ok(pc.indexOf("Se llama Ana") < pc.indexOf("Tirada X"));

// Celeste: positiva, y lo que no se puede leer en positivo va como advertencia.
assert.match(CELESTE_SYSTEM, /cariz positivo/);
assert.match(CELESTE_SYSTEM, /advertencia/);

console.log("personas.check.ts OK");

// Aspectos: van al prompt cuando vienen.
assert.match(buildSystemPrompt("BASE", undefined, undefined, undefined, undefined, undefined, "ASPECTOS X"), /ASPECTOS X/);
