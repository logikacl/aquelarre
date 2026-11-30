// Check del canal WhatsApp: mapeo wa_id↔chatId y firma de Meta. Correr: npx tsx whatsapp.check.ts
import assert from "node:assert";
import { waChatId, waNumber, validaFirmaMeta, trozos } from "./convex/whatsapp.ts";

// El wa_id sobrevive la ida y vuelta sin perder dígitos.
for (const wa of ["56912345678", "56991951638", "1", "999999999999999"]) {
  assert.strictEqual(waNumber(waChatId(wa)), wa, `ida y vuelta: ${wa}`);
  assert.ok(Number.isSafeInteger(waChatId(wa)), `entero seguro: ${wa}`); // 15 dígitos = máximo E.164
}

// Firma: solo pasa el HMAC correcto con el secret correcto.
process.env.META_APP_SECRET = "s3cr3t";
const body = '{"entry":[{"changes":[]}]}';
const hmac = async (secret: string) => {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  return [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
};

assert.strictEqual(await validaFirmaMeta(`sha256=${await hmac("s3cr3t")}`, body), true);
assert.strictEqual(await validaFirmaMeta(`sha256=${await hmac("otro")}`, body), false);
assert.strictEqual(await validaFirmaMeta(`sha256=${await hmac("s3cr3t")}`, body + " "), false); // cuerpo alterado
assert.strictEqual(await validaFirmaMeta(null, body), false); // sin header
assert.strictEqual(await validaFirmaMeta("sha256=nohex", body), false);

// trozos: un mensaje por párrafo, markdown de WhatsApp, cortos se juntan, largos se parten.
assert.deepStrictEqual(trozos("Hola."), ["Hola."]);
const lectura = "Gracias por traer tu pregunta.\n\nEn **lo que fue**, " + "el Diez de Copas habla. ".repeat(10) +
  "\n\n## Cierre\n\n" + "Las cartas sugieren calma. ".repeat(8);
const t = trozos(lectura);
assert.strictEqual(t.length, 2, JSON.stringify(t));
assert.match(t[0], /^Gracias por traer tu pregunta\.\n\nEn \*lo que fue\*,/); // corto se junta con el siguiente
assert.match(t[1], /^Cierre\n\nLas cartas/);
assert.ok(!t.join("").includes("**") && !t.join("").includes("#"));
const largo = trozos("Una frase de prueba bastante larga. ".repeat(60));
assert.ok(largo.length > 1 && largo.every((x) => x.length <= 700 && /\.$/.test(x)), "parte por frases");
assert.strictEqual(largo.join(" "), "Una frase de prueba bastante larga. ".repeat(60).trim());

console.log("whatsapp.check.ts OK");
