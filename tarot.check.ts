// Mazo completo y tirada sin repetidas. Correr: npx tsx tarot.check.ts
import assert from "node:assert";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { MAZO, tirar, describirTirada, pedidoDeTirada, leyenda, cartasInventadas } from "./convex/tarot.ts";
import { layout, componer } from "./convex/tarotImagen.ts";

assert.strictEqual(MAZO.length, 78);
assert.strictEqual(new Set(MAZO.map((c) => c.id)).size, 78);
assert.strictEqual(MAZO.filter((c) => c.arcano === "mayor").length, 22);
for (const palo of ["bastos", "copas", "espadas", "oros"])
  assert.strictEqual(MAZO.filter((c) => c.palo === palo).length, 14, palo);
for (const c of MAZO) {
  assert.ok(c.nombre && c.derecho && c.invertida, c.id);
}

// 10.000 tiradas de 3: nunca repite carta y todas las cartas salen alguna vez.
const vistas = new Set<string>();
let invertidas = 0;
for (let i = 0; i < 10_000; i++) {
  const t = tirar(3);
  assert.strictEqual(new Set(t.map((s) => s.carta.id)).size, 3);
  t.forEach((s) => { vistas.add(s.carta.id); if (s.invertida) invertidas++; });
}
assert.strictEqual(vistas.size, 78);
assert.ok(invertidas > 13_000 && invertidas < 17_000, `invertidas ${invertidas}`);

// rand fijo → tirada determinista: con 0 siempre sale el mazo en orden y al derecho.
const fija = tirar(3, () => 0);
assert.deepStrictEqual(fija.map((s) => s.carta.id), ["m00", "m01", "m02"]);
assert.match(describirTirada(fija, "¿Cambio de trabajo?"), /Lo que fue: El Loco — comienzos/);
// Las lecturas de los libros (convex/corpus/tarot_lecturas.json) son ids del mazo y entran a la tirada.
const lecturas = JSON.parse(readFileSync("convex/corpus/tarot_lecturas.json", "utf8"));
for (const id of Object.keys(lecturas)) assert.ok(MAZO.some((c) => c.id === id), id);
const conLectura = MAZO.find((c) => lecturas[c.id]);
if (conLectura) assert.ok(describirTirada([{ carta: conLectura, invertida: false }]).includes("Lo que dicen los libros"));

// Layout: 1 y 3 cartas centradas, sin salirse ni pisarse, en la plantilla 1672×941.
for (const n of [1, 3, 10]) {
  const r = layout(1672, 941, n);
  assert.strictEqual(r.length, n);
  r.forEach((p, i) => {
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= 1672 && p.y + p.h <= 941, `n=${n} fuera`);
    if (i) assert.ok(p.x >= r[i - 1].x + r[i - 1].w, `n=${n} se pisan`);
  });
  assert.ok(Math.abs(r[0].x - (1672 - (r[n - 1].x + r[n - 1].w))) <= 2, `n=${n} descentrado`);
}

// Composición real con jimp, si están las imágenes locales (scripts/tarot-imagenes.py).
if (existsSync("tmp/tarot/plantilla.jpg")) {
  const ab = (k: string) => new Uint8Array(readFileSync(`tmp/tarot/${k}.jpg`)).buffer;
  const jpg = await componer(ab("plantilla"), [
    { imagen: ab("m00"), invertida: false }, { imagen: ab("copas-04"), invertida: true }, { imagen: ab("oros-14"), invertida: false }]);
  assert.ok(jpg.length > 50_000 && jpg[0] === 0xff && jpg[1] === 0xd8, "no es un JPEG");
  writeFileSync("tmp/tirada-check.jpg", jpg);
}

// Marca de tirada en la respuesta de Celeste.
assert.strictEqual(pedidoDeTirada("Cuéntame más de tu jefe."), null);
assert.deepStrictEqual(pedidoDeTirada("Perfecto, las saco. [TIRAR 3: ¿Qué frena el cierre de mi negocio?]"),
  { antes: "Perfecto, las saco.", n: 3, pregunta: "¿Qué frena el cierre de mi negocio?" });
assert.deepStrictEqual(pedidoDeTirada("[tirar 1]"), { antes: "", n: 1, pregunta: "" });
assert.strictEqual(pedidoDeTirada("[TIRAR 5: algo]"), null);

// Leyenda del mensaje de imagen: posición, nombre en español y orientación.
assert.strictEqual(leyenda(tirar(3, () => 0)), "Lo que fue: El Loco\nLo que es: El Mago\nLo que puede venir: La Sacerdotisa");
assert.strictEqual(leyenda([{ carta: MAZO[0], invertida: true }]), "Mensaje: El Loco (invertida)");

// Cartas nombradas que no están sobre la mesa (Celeste leyendo sin tirada real).
const inventada = "*La Torre, invertida* — algo se cae. *El Ocho de Espadas* — atrapada. *La Estrella* — calma.";
assert.deepStrictEqual(cartasInventadas(inventada, undefined), ["La Torre", "La Estrella", "Ocho de Espadas"]);
// Una sola mayor suelta puede ser lenguaje común ("el sol de la tarde"): no basta.
assert.deepStrictEqual(cartasInventadas("Que el sol te acompañe y la luna te guíe.", undefined), []);
// Una menor sola sí: no se nombra por casualidad.
assert.deepStrictEqual(cartasInventadas("El Tres de Copas habla de amistad.", undefined), ["Tres de Copas"]);
// Las de la tirada vigente no cuentan como inventadas.
const mesa = describirTirada([{ carta: MAZO.find((c) => c.id === "m16")!, invertida: true },
  { carta: MAZO.find((c) => c.id === "espadas-08")!, invertida: false }]);
assert.deepStrictEqual(cartasInventadas(inventada, mesa), []);
assert.deepStrictEqual(cartasInventadas("Conversemos un poco más antes de sacar cartas.", undefined), []);

console.log("tarot.check.ts OK");

// Una lectura nombra cartas de la mesa; "veamos qué dicen las cartas" no es lectura.
{
  const { leeLaTirada } = await import("./convex/tarot.ts");
  const m = describirTirada([{ carta: MAZO.find((c) => c.nombre === "Rey de Oros")!, invertida: true }, { carta: MAZO.find((c) => c.nombre === "El Mago")!, invertida: false }]);
  assert.ok(leeLaTirada("El Rey de Oros invertido habla de control.", m));
  assert.ok(leeLaTirada("Al final, Mago muestra recursos.", m));
  assert.ok(!leeLaTirada("Claro que sí, veamos qué dicen las cartas para tu día laboral.", m));
  assert.ok(!leeLaTirada("…", m));
}
