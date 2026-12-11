// Turno de respuesta por conversación. Correr: npx tsx turno.check.ts
import assert from "node:assert";
import { turnoLibre, TURNO_VENCE_MS, ordenarTurnos } from "./convex/turno.ts";

const ahora = 1_000_000_000;
assert.strictEqual(turnoLibre(undefined, ahora), true); // nadie respondiendo
assert.strictEqual(turnoLibre(ahora - 5_000, ahora), false); // una respuesta en curso
assert.strictEqual(turnoLibre(ahora - TURNO_VENCE_MS - 1, ahora), true); // quedó colgada: vence

// Orden para el LLM: cada respuesta justo después del mensaje que respondió, aunque se haya
// guardado después de un mensaje que llegó mientras se respondía.
const u1 = { role: "user" as const, content: "u1", _creationTime: 1 };
const u2 = { role: "user" as const, content: "u2", _creationTime: 2 }; // llegó mientras respondía a u1
const a1 = { role: "assistant" as const, content: "a1", _creationTime: 3, tras: 1 };
const a2 = { role: "assistant" as const, content: "a2", _creationTime: 4, tras: 2 };
assert.deepStrictEqual(ordenarTurnos([u1, u2, a1]).map((m) => m.content), ["u1", "a1", "u2"]);
assert.deepStrictEqual(ordenarTurnos([u1, u2, a1, a2]).map((m) => m.content), ["u1", "a1", "u2", "a2"]);
// Filas viejas sin `tras`: quedan en su orden de guardado.
const viejo = [u1, { role: "assistant" as const, content: "a", _creationTime: 1.5 }, u2];
assert.deepStrictEqual(ordenarTurnos(viejo).map((m) => m.content), ["u1", "a", "u2"]);

console.log("turno.check.ts OK");

// Apuro: no se contesta si llega mientras se respondía.
{
  const { esApuro } = await import("./convex/turno.ts");
  for (const s of ["?", "??", "hola??", "Dímelo", "te pregunté", "Te pregunte!!", "holaaa", "y?", "Celeste?", "estás ahí?", "..."]) assert.ok(esApuro(s), s);
  for (const s of ["y en el amor?", "no entiendo la primera carta", "y la salud como la ves", "sí", "gracias", "dime qué significa la torre"]) assert.ok(!esApuro(s), s);
}

import { notaDePausa } from "./convex/turno.ts";
const H = 3_600_000, T = Date.UTC(2026, 11, 11, 15);
assert.equal(notaDePausa([{ role: "assistant", _creationTime: T - 2 * H }], T), "");
assert.match(notaDePausa([{ role: "assistant", _creationTime: T - 48 * H }, { role: "user", _creationTime: T }], T), /^Hoy es viernes, 11 de diciembre\. La conversación anterior fue hace 2 días/);
assert.match(notaDePausa([{ role: "assistant", _creationTime: T - 20 * H }], T), /fue ayer/);
assert.equal(notaDePausa([], T), "");
console.log("pausa ok");
