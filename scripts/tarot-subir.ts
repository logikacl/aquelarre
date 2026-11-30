// Sube las 78 cartas y la plantilla desde tmp/tarot al storage de Convex (tabla tarotImagenes).
// Origen: scripts/tarot-imagenes.py (cartas) + tmp/tarot/plantilla.jpg (fondo).
// Correr: npx tsx scripts/tarot-subir.ts [--prod]     Solo plantilla: ... --solo plantilla
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { MAZO } from "../convex/tarot";

const prod = process.argv.includes("--prod") ? ["--prod"] : [];
const solo = process.argv.includes("--solo") ? process.argv[process.argv.indexOf("--solo") + 1] : null;
const run = (fn: string, args: unknown) =>
  JSON.parse(execFileSync("npx", ["convex", "run", ...prod, fn, JSON.stringify(args)], { encoding: "utf8" }));

const claves = solo ? [solo] : ["plantilla", ...MAZO.map((c) => c.id)];
const faltan = claves.filter((k) => !existsSync(`tmp/tarot/${k}.jpg`));
if (faltan.length) throw new Error(`Faltan en tmp/tarot: ${faltan.join(", ")}`);

const urls: string[] = run("tarotArchivos:urlsSubida", { n: claves.length });
const items = [];
for (const [i, clave] of claves.entries()) {
  const res = await fetch(urls[i], {
    method: "POST", headers: { "Content-Type": "image/jpeg" }, body: readFileSync(`tmp/tarot/${clave}.jpg`),
  });
  if (!res.ok) throw new Error(`${clave}: ${res.status} ${await res.text()}`);
  items.push({ clave, archivo: (await res.json()).storageId });
  process.stdout.write(".");
}
console.log(`\n${run("tarotArchivos:registrar", { items })} imágenes registradas${prod.length ? " (prod)" : ""}`);
