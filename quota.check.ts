// Check de la cuota diaria. Correr: npx tsx quota.check.ts
import assert from "node:assert";
import { chileDay, cuotaDeHoy } from "./convex/quota.ts";

// Contador de otro día (o ausente) = todo en 0: la cuota se renueva sola, sin cron.
const cero = { day: "2026-08-24", luna: 0, celeste: 0, tiradas: 0 };
assert.deepStrictEqual(cuotaDeHoy("2026-08-24", undefined), cero);
assert.deepStrictEqual(cuotaDeHoy("2026-08-24", { day: "2026-08-23", luna: 9, celeste: 4, tiradas: 3 }), cero);
const hoy = { day: "2026-08-24", luna: 2, celeste: 5, tiradas: 1 };
assert.deepStrictEqual(cuotaDeHoy("2026-08-24", hoy), hoy);

// El borde que motiva usar hora local: 23:00 en Santiago (invierno, UTC-4) = 03:00Z del día
// siguiente. Con día UTC la cuota se reiniciaría antes de la medianoche chilena.
assert.strictEqual(chileDay(Date.UTC(2026, 7, 25, 3)), "2026-08-24");
assert.strictEqual(chileDay(Date.UTC(2026, 7, 25, 4)), "2026-08-25");
// Verano chileno (UTC-3): mismo borde corrido una hora.
assert.strictEqual(chileDay(Date.UTC(2026, 0, 25, 2)), "2026-01-24");
assert.strictEqual(chileDay(Date.UTC(2026, 0, 25, 3)), "2026-01-25");

console.log("quota.check.ts ok");
