// Canal WhatsApp (Cloud API). Helpers planos, no funciones Convex.
//
// `chatId` es el wa_id tal cual (E.164 sin +, cabe de sobra en un entero seguro). Hubo un
// desplazamiento +1e14 mientras convivía con Telegram, para que los identificadores de los
// dos canales no chocaran en las mismas tablas; al quedar WhatsApp como único canal dejó de
// tener sentido y se quitó, junto con los datos de prueba que lo usaban.
//
// OJO: esto significa que la clave primaria del historial ES el teléfono del consultante.
// La spec original lo prohibía, pero con WhatsApp no hay alternativa — el wa_id es el
// número. Consecuencia práctica: si alguien cambia de teléfono, pierde su historial, y el
// borrado por `deleteByChat` es lo que cumple la supresión de Ley 21.719.
export const waChatId = (waId: string) => Number(waId);
export const waNumber = (chatId: number) => String(chatId);

// Valida X-Hub-Signature-256 ("sha256=<hex>") contra el app secret de Meta.
// crypto.subtle.verify hace la comparación en tiempo constante — por eso se usa verify
// y no un === contra el hex recalculado, que filtra la firma por timing.
export async function validaFirmaMeta(header: string | null, body: string): Promise<boolean> {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const hex = header.slice(7);
  if (hex.length !== 64 || !/^[0-9a-f]+$/i.test(hex)) return false;

  const sig = Uint8Array.from(hex.match(/../g)!.map((b) => parseInt(b, 16)));
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, sig, enc.encode(body));
}

async function waPost(payload: Record<string, unknown>) {
  // Pruebas: el webhook de Meta apunta a producción, así que en utmost nada sale a WhatsApp;
  // se loguea y lo lee scripts/simular-wa.ts. Nunca poner SIMULAR_WA en producción.
  if (process.env.SIMULAR_WA === "1") {
    console.log(`[sim] ${JSON.stringify(payload)}`);
    return;
  }
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.TOKEN_ACCESS_WABA}`,
    },
    body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
  });
  if (!res.ok) {
    throw new Error(`WhatsApp sendMessage ${res.status}: ${await res.text()}`);
  }
}

// Imagen sin URL pública: se sube como media a Meta y se manda por su id. Así la imagen de la
// tirada nunca queda guardada ni expuesta en una URL nuestra.
export async function sendWhatsAppImage(to: string, jpg: Uint8Array<ArrayBuffer>, caption: string) {
  if (process.env.SIMULAR_WA === "1") {
    console.log(`[sim] ${JSON.stringify({ to, type: "image", bytes: jpg.length, caption })}`);
    return;
  }
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "image/jpeg");
  form.append("file", new Blob([jpg], { type: "image/jpeg" }), "tirada.jpg");
  const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.TOKEN_ACCESS_WABA}` },
    body: form,
  });
  if (!res.ok) throw new Error(`WhatsApp media ${res.status}: ${await res.text()}`);
  const { id } = await res.json();
  await waPost({ to, type: "image", image: { id, caption } });
}

export const sendWhatsApp = (to: string, text: string) =>
  waPost({ to, type: "text", text: { body: text } });

// Mensaje con botones de respuesta rápida. El `id` del botón vuelve por el webhook y
// http.ts lo trata como si el usuario hubiera escrito esa palabra: un tap en "Acepto"
// entra por el mismo camino que escribir "acepto", sin lógica aparte.
// Límites de la API: hasta 3 botones, `title` de 20 caracteres, cuerpo de 1024.
export const sendWhatsAppButtons = (
  to: string,
  text: string,
  buttons: { id: string; title: string }[],
) =>
  waPost({
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text },
      action: { buttons: buttons.map((b) => ({ type: "reply", reply: b })) },
    },
  });

// Corta una respuesta larga en varios mensajes de WhatsApp, uno por párrafo: un bloque largo
// se lee mal en el teléfono. Junta párrafos muy cortos con el siguiente y parte por frases un
// párrafo que pase de `max`. De paso pasa el markdown del modelo al de WhatsApp (**x** → *x*,
// sin "#" de títulos).
export function trozos(texto: string, max = 700, corto = 160): string[] {
  const limpio = texto.replace(/\*\*(.+?)\*\*/g, "*$1*").replace(/^#{1,6}\s*/gm, "").trim();
  const partes = limpio.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).flatMap((p) => {
    if (p.length <= max) return [p];
    const out: string[] = [];
    for (const frase of p.split(/(?<=[.!?…])\s+/)) {
      if (out.length && out[out.length - 1].length + frase.length + 1 <= max) out[out.length - 1] += ` ${frase}`;
      else out.push(frase);
    }
    return out;
  });
  const res: string[] = [];
  for (const p of partes) {
    const ult = res[res.length - 1];
    if (ult !== undefined && ult.length < corto && ult.length + p.length + 2 <= max) res[res.length - 1] = `${ult}\n\n${p}`;
    else res.push(p);
  }
  return res;
}
