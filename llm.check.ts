import assert from "node:assert/strict";
import { hastaUltimaFrase, limpiarRespuesta } from "./convex/llm.ts";
assert.equal(hastaUltimaFrase("Las tres están al revés. La buena noticia es que basta un gest"), "Las tres están al revés.");
assert.equal(hastaUltimaFrase("¿Te hace sentido? Mira esto…\n\nY lueg"), "¿Te hace sentido? Mira esto…");
assert.equal(hastaUltimaFrase("sin punto"), "sin punto");
console.log("llm.check ok");

// Basura que soltó deepseek el 2026-12-11 (bucle de Luna con Esteban).
assert.equal(limpiarRespuesta('ES</ds_safety>[用户未成年]否 [规则]无</ds_safety>Safe'), "");
assert.equal(limpiarRespuesta('<ds_safety>[分类]其他</ds_safety>Safe'), "");
assert.equal(limpiarRespuesta("I need to output only the response.</think>No hay problema."), "No hay problema.");
