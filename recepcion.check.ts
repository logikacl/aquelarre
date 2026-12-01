// Qué guía pide un mensaje. Correr: npx tsx recepcion.check.ts
import assert from "node:assert";
import { entrada, BOTONES_RECEPCION } from "./convex/recepcion.ts";

// Botones (llegan como su id) y saludos de los enlaces /wa?con=
assert.deepStrictEqual(entrada("luna"), { guia: "luna" });
assert.deepStrictEqual(entrada("celeste"), { guia: "celeste" });
assert.deepStrictEqual(entrada("Hola Luna 🌙"), { guia: "luna" });
assert.deepStrictEqual(entrada("hola, Celeste 🃏"), { guia: "celeste" });
assert.deepStrictEqual(entrada("Hola Celeste, quiero una tirada"), { guia: "celeste" });
// Menú
for (const t of ["menú", "Menu", "/menu", "cambiar de guía"]) assert.deepStrictEqual(entrada(t), { menu: true }, t);
// Lo demás no es elección: una conversación normal que nombra a una guía no cambia de guía.
for (const t of ["Hola 👋", "hola", "la luna de hoy", "¿qué dice Celeste?", "me gusta el menú del día"])
  assert.strictEqual(entrada(t), null, t);
// Títulos de botón: WhatsApp acepta hasta 20 caracteres.
for (const b of BOTONES_RECEPCION) assert.ok(b.title.length <= 20, b.title);

console.log("recepcion.check.ts OK");
