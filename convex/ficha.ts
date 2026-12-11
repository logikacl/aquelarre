// Actualiza la ficha de memoria con lo conversado desde la última vez. Si el LLM falla, no
// pasa nada: la ficha queda como estaba y se reintenta en el próximo disparo.
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { llamarModelo } from "./llm";
import { limpiarFicha, PROMPT_FICHA } from "./fichaRules";

// Fecha en Chile ("2 de diciembre"): la ficha la necesita para no guardar "hoy" (2026-12-11).
const fechaCorta = (t: number) => new Date(t).toLocaleDateString("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "long" });

const NOMBRE: Record<string, string> = { luna: "Luna", celeste: "Celeste" };

export const actualizar = internalAction({
  args: { chatId: v.number() },
  handler: async (ctx, { chatId }) => {
    const convo = await ctx.runQuery(internal.messages.getConversation, { chatId });
    if (!convo) return;
    const nuevos = await ctx.runQuery(internal.messages.mensajesDesde, { chatId, desde: convo.fichaHasta ?? 0 });
    if (nuevos.length === 0) return;
    const conversacion = nuevos
      .map((m) => `[${fechaCorta(m._creationTime)}] ${m.role === "user" ? "Persona" : NOMBRE[m.oracle ?? "luna"] ?? "Guía"}: ${m.content}`)
      .join("\n");
    try {
      const ficha = await llamarModelo([
        { role: "system", content: PROMPT_FICHA },
        { role: "user", content: `Hoy es ${fechaCorta(Date.now())}.\n\nFicha actual:\n${convo.ficha ?? "(vacía)"}\n\nConversación nueva:\n${conversacion}` },
      ], 2500); // con 1200 el razonamiento agotaba el tope y llegaba vacía (logs prod 2026-12-01)
      if (ficha === "…") return;
      const hasta = Math.max(...nuevos.map((m) => m._creationTime));
      await ctx.runMutation(internal.messages.guardarFicha, { chatId, ficha: limpiarFicha(ficha), hasta });
    } catch (e) {
      console.log(`[ficha] sin actualizar: ${e}`);
    }
  },
});
