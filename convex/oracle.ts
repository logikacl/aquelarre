import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { buildSystemPrompt, DEFAULT_ORACLE, FALLBACK_SYSTEM } from "./personas";
import { bloqueCielo, bloqueCasas } from "./cielo";
import { send } from "./send";
import { cieloDeHoy } from "./astro";
import { buscarPasajes, bloquePasajes } from "./pasajes";
import { llamarModelo, ErrorLLM } from "./llm";

export const respond = internalAction({
  args: { chatId: v.number() },
  handler: async (ctx, { chatId }) => {
    const convo = await ctx.runQuery(internal.messages.getConversation, { chatId });
    const slug = convo?.oracle ?? DEFAULT_ORACLE;
    const history = await ctx.runQuery(internal.messages.recentMessages, { chatId, oracle: slug });

    const oracle = await ctx.runQuery(internal.oracles.getBySlug, { slug });
    const cielo = cieloDeHoy();
    // Base vectorial detrás de un interruptor: sin RAG_ACTIVO=1 el prompt queda como antes.
    // Si la búsqueda falla, Luna responde igual, sin el bloque.
    let pasajes = "";
    const ultimo = history.findLast((m) => m.role === "user")?.content;
    if (process.env.RAG_ACTIVO === "1" && ultimo) {
      try {
        pasajes = bloquePasajes(await buscarPasajes(ctx, ultimo, convo?.astro));
      } catch (e) {
        console.log(`[rag] sin pasajes: ${e}`);
      }
    }
    const system = buildSystemPrompt(oracle?.system ?? FALLBACK_SYSTEM, convo ?? undefined,
      bloqueCielo(cielo),
      bloqueCasas(convo?.astro?.asc, cielo),
      pasajes,
    );
    let reply: string;
    try {
      reply = await llamarModelo(
        [{ role: "system", content: system }, ...history.map((m) => ({ role: m.role, content: m.content }))],
        800,
      );
    } catch (e) {
      const key = e instanceof ErrorLLM ? `fireworks ${e.status}` : "fireworks red";
      await ctx.scheduler.runAfter(0, internal.monitor.avisar, { key, texto: String(e instanceof Error ? e.message : e) });
      await send(chatId, "El oráculo está en silencio por ahora. Intenta de nuevo en un momento.");
      throw e;
    }
    await ctx.runMutation(internal.messages.addMessage, {
      chatId,
      oracle: slug,
      role: "assistant",
      content: reply,
    });
    try {
      await send(chatId, reply);
    } catch (e) {
      // Token de Meta vencido, número bloqueado o sin método de pago: el usuario no recibe nada.
      await ctx.scheduler.runAfter(0, internal.monitor.avisar, { key: "whatsapp envío", texto: String(e) });
      throw e;
    }
  },
});
