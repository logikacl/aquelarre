// Qué guía pide un mensaje. Correr: npx tsx recepcion.check.ts
import assert from "node:assert";
import { entrada, BOTONES_RECEPCION, bloqueCasa } from "./convex/recepcion.ts";

// Botones (llegan como su id) y saludos de los enlaces /wa?con=
assert.deepStrictEqual(entrada("luna"), { guia: "luna", pregunta: false });
assert.deepStrictEqual(entrada("celeste"), { guia: "celeste", pregunta: false });
assert.deepStrictEqual(entrada("Hola Luna 🌙"), { guia: "luna", pregunta: false });
assert.deepStrictEqual(entrada("hola, Celeste 🃏"), { guia: "celeste", pregunta: false });
assert.deepStrictEqual(entrada("Hola Celeste, quiero una tirada"), { guia: "celeste", pregunta: false });
// Beta 2026-12-05: "Celeste" + pregunta cambia de guía y la pregunta viaja con el cambio.
for (const t of ["Celeste, ¿me va a ir bien en el trabajo nuevo?", "celeste: qué me dicen las cartas del amor", "Hola Celeste, ¿cómo viene mi relación con mi hermana?", "pásame con Celeste para ver lo de mi trabajo"])
  assert.deepStrictEqual(entrada(t), { guia: "celeste", pregunta: true }, t);
assert.deepStrictEqual(entrada("Luna, ¿qué dice mi carta de este mes?"), { guia: "luna", pregunta: true });
// Respuesta natural a "¿o prefieres conversar con Luna?", y comandos de WhatsApp.
for (const t of ["sí, con Luna", "con luna", "prefiero conversar con Luna", "quiero hablar con Luna", "pásame con Luna", "cambiar a Luna", "/luna", "Me gustaría seguir con Luna, gracias"])
  assert.deepStrictEqual(entrada(t), { guia: "luna", pregunta: false }, t);
for (const t of ["sí, con Celeste", "prefiero hablar con Celeste", "/celeste", "vamos con celeste"])
  assert.deepStrictEqual(entrada(t), { guia: "celeste", pregunta: false }, t);
// Menú
for (const t of ["menú", "Menu", "/menu", "cambiar de guía"]) assert.deepStrictEqual(entrada(t), { menu: true }, t);
// Lo demás no es elección: una conversación normal que nombra a una guía no cambia de guía.
for (const t of ["Hola 👋", "hola", "la luna de hoy", "¿qué dice Celeste?", "me gusta el menú del día",
  "quiero hablar sobre la luna llena", "ir a la luna", "¿la luna en escorpio qué significa?", "mi pareja se llama Celeste y peleamos"])
  assert.strictEqual(entrada(t), null, t);
// Títulos de botón: WhatsApp acepta hasta 20 caracteres.
for (const b of BOTONES_RECEPCION) assert.ok(b.title.length <= 20, b.title);

// Bloque de la casa: cada guía conoce a la otra y cómo derivar.
assert.match(bloqueCasa("celeste"), /Luna/);
assert.match(bloqueCasa("luna"), /Celeste/);
assert.doesNotMatch(bloqueCasa("celeste"), /Celeste,/); // habla de la otra, no de sí misma

console.log("recepcion.check.ts OK");
