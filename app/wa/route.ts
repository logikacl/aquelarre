import { backendPost } from "@/lib/backend";

// Botón de WhatsApp del home: cuenta el clic (embudo clic → chat → suscripción en
// /admin/promos) y redirige a wa.me. Si contar falla, igual redirige: el clic vale más que
// la métrica.
// ponytail: filtro de bots por user-agent; si el conteo sale inflado, algo más fino.
//
// Saludo prellenado por entrada: el bot (convex/recepcion.ts, entrada()) lo reconoce y lleva
// directo a la guía; sin `con`, a la recepción. Si la persona edita el texto, cae en la recepción.
const SALUDOS: Record<string, string> = { luna: "Hola Luna 🌙", celeste: "Hola Celeste 🃏" };

export async function GET(req: Request) {
  const ua = req.headers.get("user-agent") ?? "";
  if (!/bot|crawl|spider|preview|facebookexternalhit|whatsapp/i.test(ua)) {
    await backendPost("/api/clicks/wa", {}, "web").catch(() => {});
  }
  const numero = process.env.NEXT_WHATSAPP_NUMBER ?? "";
  const texto = SALUDOS[new URL(req.url).searchParams.get("con") ?? ""] ?? "Hola 👋";
  return Response.redirect(`https://wa.me/${numero}?text=${encodeURIComponent(texto)}`, 302);
}
