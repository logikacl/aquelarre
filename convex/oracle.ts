import { internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { buildSystemPrompt, buildCelestePrompt, DEFAULT_ORACLE, FALLBACK_SYSTEM, CELESTE_SYSTEM, REGLA_FUENTES, REGLA_ESCUCHA } from "./personas";
import { bloqueCielo, bloqueCasas, bloqueAspectos } from "./cielo";
import { send, sendTrozos } from "./send";
import { cieloDeHoy } from "./astro";
import { buscarPasajes, bloquePasajes } from "./pasajes";
import { tirar, describirTirada, pedidoDeTirada, leyenda, cartasInventadas, leeLaTirada } from "./tarot";
import { llamarModelo, ErrorLLM, type MensajeLLM } from "./llm";
import { bloqueCasa, pedidoDePase, notaDeTraspaso, PASO_A_GUIA, type Guia } from "./recepcion";
import { esApuro, notaDePausa } from "./turno";
import { fichaConFecha } from "./fichaRules";

// Responde con la guía de la conversación: Luna (carta natal + cielo) o Celeste (tarot).
// `saludo` (primer nombre, o ""): la persona acaba de pasar a esta guía y ella la saluda.
export const respond = internalAction({
  // `enEspera`: responde mensajes que llegaron mientras se generaba la respuesta anterior.
  // `traspaso`: la otra guía se la pasó (notaDeTraspaso); va con `saludo`.
  args: { chatId: v.number(), saludo: v.optional(v.string()), enEspera: v.optional(v.boolean()), traspaso: v.optional(v.string()) },
  handler: async (ctx, { chatId, saludo, enEspera, traspaso }) => {
    // Si la respuesta falla, cuenta desde que empezó: solo se reintenta si la persona escribe
    // algo nuevo (con el LLM caído, reintentar lo viejo sería un bucle).
    let respondidoHasta = Date.now();
    try {
      respondidoHasta = await responder(ctx, chatId, saludo, enEspera, traspaso);
    } finally {
      // Lo que la persona escribió mientras se respondía se responde ahora, en una sola vuelta.
      if (await ctx.runMutation(internal.messages.soltarTurno, { chatId, desde: respondidoHasta })) {
        await ctx.scheduler.runAfter(0, internal.oracle.respond, { chatId, enEspera: true });
      }
    }
  },
});

// Genera y envía la respuesta. Devuelve el _creationTime del último mensaje de la persona que
// tuvo en cuenta (para saber si llegaron otros mientras tanto).
async function responder(ctx: ActionCtx, chatId: number, saludo?: string, enEspera?: boolean, traspaso?: string): Promise<number> {
  const convo = await ctx.runQuery(internal.messages.getConversation, { chatId });
  const slug = convo?.oracle ?? DEFAULT_ORACLE;
  const history = await ctx.runQuery(internal.messages.recentMessages, { chatId, oracle: slug });
  const oracle = await ctx.runQuery(internal.oracles.getBySlug, { slug });
  const ficha = fichaConFecha(convo?.ficha, convo?.fichaHasta);
  const ultimoMsg = history.findLast((m) => m.role === "user");
  const ultimo = ultimoMsg?.content;
  const conversacion: MensajeLLM[] = history.map((m) => ({ role: m.role, content: m.content }));
  // Mensajes que llegaron mientras se respondía y son solo apuro: ya recibió lo que esperaba.
  // Salvo que haya una tirada sin leer: entonces la respuesta es esa lectura.
  const sinResponder = history.slice(history.findLastIndex((m) => m.role === "assistant") + 1);
  const tiradaPendiente = slug === "celeste" && !!convo?.tirada && convo.tiradaLeida === false;
  // Nada sin responder: llamar al modelo con el historial terminado en su propia respuesta lo
  // hace inventar turnos del usuario y soltar texto interno (chino, <ds_safety>).
  if (enEspera && !tiradaPendiente && !sinResponder.length) return ultimoMsg?._creationTime ?? Date.now();
  if (enEspera && !tiradaPendiente && sinResponder.length && sinResponder.every((m) => esApuro(m.content))) {
    console.log(`[respond] apuro durante la espera (${sinResponder.length}): sin respuesta`);
    return ultimoMsg?._creationTime ?? Date.now();
  }
  if (saludo !== undefined) {
    // Indicación solo para el LLM; no se guarda como mensaje de la persona.
    conversacion.push({
      role: "user",
      content: `[Indicación interna, no es un mensaje de la persona] Acaba de pasar a conversar contigo en Silente. ` +
        (traspaso ? `${traspaso} Dos o tres frases, sin tirar cartas todavía.` :
        (saludo ? `Empieza con "Hola ${saludo}," (o con su nombre completo si lo conoces por lo que sabes de ella), ` : "Salúdala, ") +
        `preséntate en una frase y pregunta qué te trae hoy. ` +
        `Si por lo que sabes de ella hay un tema abierto, puedes mencionarlo. Dos o tres frases, sin tirar cartas todavía.`),
    });
  }

  const llamar = async (system: string, maxTokens: number) => {
    try {
      const pausa = notaDePausa(history);
      return await llamarModelo([{ role: "system", content: pausa ? `${system}\n\n${pausa}` : system }, ...conversacion], maxTokens);
    } catch (e) {
      const key = e instanceof ErrorLLM ? `fireworks ${e.status}` : "fireworks red";
      await ctx.scheduler.runAfter(0, internal.monitor.avisar, { key, texto: String(e instanceof Error ? e.message : e) });
      await send(chatId, "El oráculo está en silencio por ahora. Intenta de nuevo en un momento.");
      throw e;
    }
  };

  let reply: string;
  // Tirada cuya lectura se marca entregada una vez enviada la respuesta.
  let tiradaLeida: string | undefined;
  if (slug === "celeste") {
    const base = `${oracle?.system ?? CELESTE_SYSTEM}\n\n${REGLA_ESCUCHA}\n\n${bloqueCasa("celeste", !!convo?.astro)}`;
    // Lee la tirada sobre la mesa; si la vuelta no nombra sus cartas, se reintenta una vez.
    const leer = async (tirada: string) => {
      conversacion.push({ role: "user", content: "[Indicación interna, no es un mensaje de la persona] Las cartas ya están sobre la mesa. Léelas ahora sobre la pregunta." });
      let r = "";
      for (let i = 0; i < 2 && !leeLaTirada(r, tirada); i++) {
        if (i) console.log("[celeste] la vuelta no leyó la tirada: reintento");
        r = (await llamar(buildCelestePrompt(base, tirada, ficha), 2500)).replace(/\[TIRAR[^\]]*\]/gi, "").trim();
      }
      if (leeLaTirada(r, tirada)) tiradaLeida = tirada;
      return r;
    };
    if (tiradaPendiente && saludo === undefined) {
      // Hay una tirada sin interpretar: se entrega esa antes que cualquier otra cosa, escriba lo
      // que escriba la persona ("dímelo", "te pregunté" u otra pregunta). Nunca dos tiradas seguidas.
      reply = await leer(convo.tirada);
    } else {
      if (enEspera) {
        // Apuro ("dímelo", "te pregunté") escrito antes de ver la lectura: no es otra pregunta.
        conversacion.push({
          role: "user",
          content: "[Indicación interna, no es un mensaje de la persona] Los últimos mensajes de la persona llegaron mientras preparabas tu respuesta anterior, antes de que la viera. " +
            "Si son insistencia sobre lo mismo, tu respuesta anterior ya los contestó: no tires cartas, responde en una sola frase breve y cálida. " +
            "Tira solo si traen una pregunta nueva de otro tema.",
        });
      }
      reply = await llamar(buildCelestePrompt(base, convo?.tirada, ficha), 2500);
      // Si nombró cartas que nadie sacó, se descarta esa lectura y se hace una tirada real.
      const inventadas = saludo !== undefined ? [] : cartasInventadas(reply, convo?.tirada);
      if (inventadas.length) console.log(`[celeste] leyó cartas sin tirada (${inventadas.join(", ")}): se saca una real`);
      const pedido = saludo !== undefined ? null
        : pedidoDeTirada(reply) ?? (inventadas.length ? { antes: "", n: 3, pregunta: "" } : null);
      reply = reply.replace(/\[TIRAR[^\]]*\]/gi, "").trim();
      if (pedido) {
        // Celeste pidió cartas: el código las saca (nunca el LLM), se muestran y ella las lee.
        const t = await ctx.runMutation(internal.messages.consumeTirada, { chatId });
        if (!t.ok) {
          const aviso = `Por hoy ya usamos ${t.limit === 1 ? "tu tirada" : `tus ${t.limit} tiradas`} 🃏 Mañana las cartas vuelven a la mesa; si quieres, seguimos conversando sobre lo que ya salió.`;
          await ctx.runMutation(internal.messages.addMessage, {
            chatId, oracle: slug, role: "assistant", content: aviso, tras: ultimoMsg?._creationTime,
          });
          await sendTrozos(chatId, aviso);
          return ultimoMsg?._creationTime ?? Date.now();
        }
        // ponytail: lo que Celeste escribe antes de la marca no se envía (eran descargos y "afino la pregunta").
        const sacadas = tirar(pedido.n);
        const tirada = describirTirada(sacadas, pedido.pregunta || ultimo);
        await ctx.runMutation(internal.messages.guardarTirada, { chatId, tirada, leida: false });
        try {
          await ctx.runAction(internal.tarotImagen.enviarTirada, {
            chatId,
            cartas: sacadas.map(({ carta, invertida }) => ({ id: carta.id, invertida })),
            caption: leyenda(sacadas),
          });
        } catch (e) {
          // Sin imagen la lectura igual sirve: se avisa y se sigue con los nombres.
          await ctx.scheduler.runAfter(0, internal.monitor.avisar, { key: "tarot imagen", texto: String(e) });
          await send(chatId, leyenda(sacadas));
        }
        reply = await leer(tirada);
      }
    }
  } else {
    const cielo = cieloDeHoy();
    // Base vectorial detrás de un interruptor: sin RAG_ACTIVO=1 el prompt queda como antes.
    // Si la búsqueda falla, Luna responde igual, sin el bloque.
    let pasajes = "";
    if (process.env.RAG_ACTIVO === "1" && ultimo) {
      try {
        pasajes = bloquePasajes(await buscarPasajes(ctx, ultimo, convo?.astro));
      } catch (e) {
        console.log(`[rag] sin pasajes: ${e}`);
      }
    }
    const system = buildSystemPrompt(`${oracle?.system ?? FALLBACK_SYSTEM}\n\n${REGLA_FUENTES}\n\n${REGLA_ESCUCHA}\n\n${bloqueCasa("luna")}`, convo ?? undefined,
      bloqueCielo(cielo),
      bloqueCasas(convo?.astro?.asc, cielo),
      pasajes,
      ficha,
      bloqueAspectos(convo?.astro ? convo.birthDate : undefined, convo?.birthTime),
    );
    reply = await llamar(system, 800);
  }

  // Si mientras se generaba la persona cambió de guía, esta respuesta ya no corresponde.
  const ahora = await ctx.runQuery(internal.messages.getConversation, { chatId });
  if (ahora?.oracle !== slug || ahora?.elegir) {
    console.log(`[respond] descartada: cambió de guía (${slug} → ${ahora?.elegir ? "recepción" : ahora?.oracle})`);
    return ultimoMsg?._creationTime ?? Date.now();
  }
  const pase = saludo === undefined ? pedidoDePase(reply) : null;
  const otra: Guia = slug === "luna" ? "celeste" : "luna";
  if (pase) reply = pase.despedida || PASO_A_GUIA[otra];
  await ctx.runMutation(internal.messages.addMessage, {
    chatId, oracle: slug, role: "assistant", content: reply, tras: ultimoMsg?._creationTime,
  });
  if (pase && (otra === "celeste" || convo?.astro)) {
    // ponytail: la guía nueva arranca sin tomar el turno (lo suelta este respond al terminar);
    // un mensaje justo en ese instante podría responderse en paralelo.
    await sendTrozos(chatId, reply);
    await ctx.scheduler.runAfter(0, internal.ficha.actualizar, { chatId });
    await ctx.runMutation(internal.messages.elegirGuia, { chatId, guia: otra });
    await ctx.scheduler.runAfter(0, internal.oracle.respond, {
      chatId, saludo: "", traspaso: notaDeTraspaso(slug as Guia, [...conversacion.filter((m) => !m.content.startsWith("[Indicación interna")), { role: "assistant", content: reply }]),
    });
    return ultimoMsg?._creationTime ?? Date.now();
  }
  try {
    await sendTrozos(chatId, reply);
    if (tiradaLeida) await ctx.runMutation(internal.messages.guardarTirada, { chatId, tirada: tiradaLeida, leida: true });
  } catch (e) {
    // Token de Meta vencido, número bloqueado o sin método de pago: el usuario no recibe nada.
    await ctx.scheduler.runAfter(0, internal.monitor.avisar, { key: "whatsapp envío", texto: String(e) });
    throw e;
  }
  // Cada 12 mensajes sin resumir, la ficha se pone al día (en segundo plano).
  const pendientes = await ctx.runQuery(internal.messages.mensajesDesde, { chatId, desde: convo?.fichaHasta ?? 0 });
  if (pendientes.length >= 12) await ctx.scheduler.runAfter(0, internal.ficha.actualizar, { chatId });
  return ultimoMsg?._creationTime ?? Date.now();
}
