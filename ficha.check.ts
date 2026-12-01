// Reglas de la ficha de memoria. Correr: npx tsx ficha.check.ts
import assert from "node:assert";
import { limpiarFicha, bloqueFicha, PROMPT_FICHA } from "./convex/fichaRules.ts";

// Se queda el nombre de pila y los temas; se van emails, teléfonos, RUT y URLs.
const sucia = `- Se llama Carla.
- Su correo es carla.perez@gmail.com y su teléfono +56 9 1234 5678.
- RUT 12.345.678-9. Vio https://ejemplo.cl/x
- Tiene un jefe que la presiona.`;
const limpia = limpiarFicha(sucia);
assert.match(limpia, /Se llama Carla/);
assert.match(limpia, /jefe que la presiona/);
for (const fuera of ["gmail", "1234 5678", "12.345.678-9", "https://"]) assert.ok(!limpia.includes(fuera), fuera);

// Largo acotado.
assert.ok(limpiarFicha("x".repeat(5000)).length <= 1200);

// Bloque del prompt: vacío sin ficha; con ficha, dice para qué es.
assert.strictEqual(bloqueFicha(undefined), "");
assert.strictEqual(bloqueFicha("   "), "");
assert.match(bloqueFicha("- Se llama Carla."), /no vuelvas a preguntar/i);
assert.match(bloqueFicha("- Se llama Carla."), /Se llama Carla/);

// El prompt del resumen prohíbe lo que decidió Ignacio.
for (const regla of ["apellido", "empresa", "nombre de pila"]) assert.match(PROMPT_FICHA, new RegExp(regla, "i"), regla);

console.log("ficha.check.ts OK");
