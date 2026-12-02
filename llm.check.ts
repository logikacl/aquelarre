import assert from "node:assert/strict";
import { hastaUltimaFrase } from "./convex/llm.ts";
assert.equal(hastaUltimaFrase("Las tres están al revés. La buena noticia es que basta un gest"), "Las tres están al revés.");
assert.equal(hastaUltimaFrase("¿Te hace sentido? Mira esto…\n\nY lueg"), "¿Te hace sentido? Mira esto…");
assert.equal(hastaUltimaFrase("sin punto"), "sin punto");
console.log("llm.check ok");
