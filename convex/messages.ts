import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { DEFAULT_ORACLE } from "./personas";
import { turnoLibre, ordenarTurnos } from "./turno";
import { chileDay, cuotaDeHoy, TOPE_MENSAJES_CELESTE } from "./quota";
import { planDeSuscripcion } from "./plans";
import { subscriptionAllows } from "./subscription";

// ponytail: ventana fija de 20 turnos. Cambiar a presupuesto de tokens si el contexto se desborda.
const HISTORY_LIMIT = 20;

export const getConversation = internalQuery({
  args: { chatId: v.number() },
  handler: (ctx, { chatId }) =>
    ctx.db
      .query("conversations")
      .withIndex("by_chat", (q) => q.eq("chatId", chatId))
      .unique(),
});

export const recentMessages = internalQuery({
  args: { chatId: v.number(), oracle: v.string() },
  handler: async (ctx, { chatId, oracle }) => {
    const rows = await ctx.db
      .query("messages")
      .withIndex("by_chat_oracle", (q) => q.eq("chatId", chatId).eq("oracle", oracle))
      .order("desc")
      .take(HISTORY_LIMIT);
    return ordenarTurnos(rows.reverse()); // cronológico, cada respuesta tras su mensaje
  },
});

async function ensure(ctx: any, chatId: number, oracle?: string) {
  const existing = await ctx.db
    .query("conversations")
    .withIndex("by_chat", (q: any) => q.eq("chatId", chatId))
    .unique();
  if (existing) return existing;
  const id = await ctx.db.insert("conversations", {
    chatId,
    oracle: oracle ?? DEFAULT_ORACLE,
    elegir: !oracle, // sin guía en el enlace de entrada ⇒ pasa por la recepción
    // Entrada directa a Luna (/wa?con=luna): la carta se pide apenas consienta.
    ...(oracle === "luna" ? { onboarding: "birth" as const } : {}),
    consented: false,
    updatedAt: Date.now(),
  });
  return ctx.db.get(id);
}

export const ensureConversation = internalMutation({
  args: { chatId: v.number(), oracle: v.optional(v.string()) },
  handler: (ctx, { chatId, oracle }) => ensure(ctx, chatId, oracle),
});

export const recordConsent = internalMutation({
  args: { chatId: v.number(), version: v.string() },
  handler: async (ctx, { chatId, version }) => {
    const convo = await ensure(ctx, chatId);
    // El onboarding de la carta ya no arranca acá: es solo para Luna (ver elegirGuia).
    await ctx.db.patch(convo._id, { consented: true, consentVersion: version, pendiente: undefined, updatedAt: Date.now() });
    await ctx.db.insert("consent", { chatId, version, at: Date.now() });
  },
});

// Elige guía. Luna sin carta arranca el onboarding de nacimiento; Celeste no pide nada.
export const elegirGuia = internalMutation({
  args: { chatId: v.number(), guia: v.string() },
  handler: async (ctx, { chatId, guia }) => {
    const convo = await ensure(ctx, chatId);
    await ctx.db.patch(convo._id, {
      oracle: guia,
      elegir: false,
      tirada: undefined,
      ...(guia === "luna" && !convo.astro ? { onboarding: "birth" as const } : {}),
      updatedAt: Date.now(),
    });
    return ctx.db.get(convo._id);
  },
});

// Turno de respuesta (convex/turno.ts). true = este mensaje inicia una respuesta; false = ya
// hay una en curso y lo tomará al terminar.
export const tomarTurno = internalMutation({
  args: { chatId: v.number() },
  handler: async (ctx, { chatId }) => {
    const convo = await ensure(ctx, chatId);
    if (!turnoLibre(convo.respondiendoDesde)) return false;
    await ctx.db.patch(convo._id, { respondiendoDesde: Date.now() });
    return true;
  },
});

// Al terminar una respuesta: si llegaron mensajes de la persona después del último que se
// respondió (`desde`), conserva el turno y devuelve true para responderlos; si no, lo suelta.
export const soltarTurno = internalMutation({
  args: { chatId: v.number(), desde: v.number() },
  handler: async (ctx, { chatId, desde }) => {
    const convo = await ensure(ctx, chatId);
    // Solo la guía activa: `desde` viene del historial de esa guía. Contar mensajes de la otra
    // dejó a Luna en bucle el 2026-12-11 (Esteban pasó de Celeste a Luna: el mensaje de Celeste
    // era "más nuevo" que el último suyo con Luna, de días atrás, y nunca dejaba de serlo).
    const nuevos = await ctx.db.query("messages").withIndex("by_chat", (q) => q.eq("chatId", chatId))
      .filter((q) => q.and(q.gt(q.field("_creationTime"), desde), q.eq(q.field("role"), "user"),
        q.eq(q.field("oracle"), convo.oracle ?? DEFAULT_ORACLE))).first();
    await ctx.db.patch(convo._id, { respondiendoDesde: nuevos ? Date.now() : undefined });
    return nuevos !== null;
  },
});

// Mensajes de todas las guías posteriores a `desde` (lo que la ficha aún no resume).
export const mensajesDesde = internalQuery({
  args: { chatId: v.number(), desde: v.number() },
  handler: async (ctx, { chatId, desde }) =>
    ordenarTurnos(await ctx.db.query("messages").withIndex("by_chat", (q) => q.eq("chatId", chatId))
      .filter((q) => q.gt(q.field("_creationTime"), desde)).take(200)),
});

export const guardarFicha = internalMutation({
  args: { chatId: v.number(), ficha: v.string(), hasta: v.number() },
  handler: async (ctx, { chatId, ficha, hasta }) => {
    const convo = await ensure(ctx, chatId);
    await ctx.db.patch(convo._id, { ficha, fichaHasta: hasta });
  },
});

export const guardarTirada = internalMutation({
  args: { chatId: v.number(), tirada: v.string(), leida: v.boolean() },
  handler: async (ctx, { chatId, tirada, leida }) => {
    const convo = await ensure(ctx, chatId);
    await ctx.db.patch(convo._id, { tirada, tiradaLeida: leida, updatedAt: Date.now() });
  },
});

export const guardarPendiente = internalMutation({
  args: { chatId: v.number(), text: v.string() },
  handler: async (ctx, { chatId, text }) => {
    const convo = await ensure(ctx, chatId);
    await ctx.db.patch(convo._id, { pendiente: text });
  },
});

// "menú": vuelve a la recepción hasta que elija.
export const pedirEleccion = internalMutation({
  args: { chatId: v.number() },
  handler: async (ctx, { chatId }) => {
    const convo = await ensure(ctx, chatId);
    await ctx.db.patch(convo._id, { elegir: true, updatedAt: Date.now() });
  },
});

// Guarda solo la ciudad reconocida y sigue esperando la fecha (acumula entre mensajes).
export const saveBirthPlace = internalMutation({
  args: { chatId: v.number(), place: v.string() },
  handler: async (ctx, { chatId, place }) => {
    const convo = await ensure(ctx, chatId);
    await ctx.db.patch(convo._id, { birthPlace: place, updatedAt: Date.now() });
  },
});

export const saveBirthDate = internalMutation({
  args: { chatId: v.number(), place: v.optional(v.string()), date: v.string() },
  handler: async (ctx, { chatId, place, date }) => {
    const convo = await ensure(ctx, chatId);
    await ctx.db.patch(convo._id, {
      ...(place ? { birthPlace: place } : {}), // no pisa la ciudad previa si este mensaje no trae
      birthDate: date,
      onboarding: "time",
      updatedAt: Date.now(),
    });
  },
});

// Cierra el onboarding: guarda hora (o null) + carta derivada. onboarding queda ausente.
export const finishOnboarding = internalMutation({
  args: {
    chatId: v.number(),
    time: v.union(v.string(), v.null()),
    astro: v.object({
      sun: v.string(),
      moon: v.string(),
      asc: v.optional(v.string()),
    }),
  },
  handler: async (ctx, { chatId, time, astro }) => {
    const convo = await ensure(ctx, chatId);
    await ctx.db.patch(convo._id, {
      birthTime: time,
      astro,
      onboarding: undefined,
      pendiente: undefined,
      updatedAt: Date.now(),
    });
  },
});

async function planDelChat(ctx: any, chatId: number) {
  const subs = await ctx.db.query("subscriptions").withIndex("by_chat", (q: any) => q.eq("chatId", chatId)).collect();
  return planDeSuscripcion(ctx, subs.find((s: any) => subscriptionAllows(s))?.plan);
}

// Gasta un mensaje del día con la guía. Luna: dailyLimit del plan de la suscripción (el gate
// ya comprobó que hay una habilitada). Celeste: tope fijo contra abuso (su cuota real son las
// tiradas). { ok: false, limit } si se acabaron, con el límite para que el bot lo diga.
export const consumeQuota = internalMutation({
  args: { chatId: v.number(), guia: v.string() },
  handler: async (ctx, { chatId, guia }) => {
    const convo = await ensure(ctx, chatId);
    const plan = await planDelChat(ctx, chatId);
    const c = cuotaDeHoy(chileDay(), convo.cuota);
    const celeste = guia === "celeste";
    const limit = celeste ? TOPE_MENSAJES_CELESTE : plan.dailyLimit;
    const usado = celeste ? c.celeste : c.luna;
    if (usado >= limit) return { ok: false, limit };
    await ctx.db.patch(convo._id, { cuota: { ...c, [celeste ? "celeste" : "luna"]: usado + 1 } });
    return { ok: true, limit };
  },
});

// Gasta una tirada de Celeste. { ok: false, limit } si ya sacó las del día.
export const consumeTirada = internalMutation({
  args: { chatId: v.number() },
  handler: async (ctx, { chatId }) => {
    const convo = await ensure(ctx, chatId);
    const { tiradasDia: limit } = await planDelChat(ctx, chatId);
    const c = cuotaDeHoy(chileDay(), convo.cuota);
    if (c.tiradas >= limit) return { ok: false, limit };
    await ctx.db.patch(convo._id, { cuota: { ...c, tiradas: c.tiradas + 1 } });
    return { ok: true, limit };
  },
});

export const addMessage = internalMutation({
  args: {
    chatId: v.number(),
    oracle: v.string(),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    tras: v.optional(v.number()),
  },
  handler: async (ctx, { chatId, oracle, role, content, tras }) => {
    const convo = await ensure(ctx, chatId);
    await ctx.db.insert("messages", { chatId, oracle, role, content, ...(tras !== undefined ? { tras } : {}) });
    await ctx.db.patch(convo._id, { updatedAt: Date.now() });
  },
});

// Supresión por chat (Ley 21.719): borra conversación, historial y registro de consentimiento
// de un chatId. La supresión que existía iba por email, y quien llega solo por WhatsApp no
// tiene cuenta web — no había forma de borrarlo.
export const deleteByChat = internalMutation({
  args: { chatId: v.number() },
  handler: async (ctx, { chatId }) => {
    let borradas = 0;
    for (const tabla of ["conversations", "messages", "consent"] as const) {
      const rows = await ctx.db
        .query(tabla)
        .withIndex("by_chat", (q) => q.eq("chatId", chatId))
        .collect();
      await Promise.all(rows.map((r) => ctx.db.delete(r._id)));
      borradas += rows.length;
    }
    return borradas;
  },
});

// /nueva — reinicia la consulta con la guía actual: borra su historial y su tirada.
export const resetSession = internalMutation({
  args: { chatId: v.number(), oracle: v.string() },
  handler: async (ctx, { chatId, oracle }) => {
    const rows = await ctx.db
      .query("messages")
      .withIndex("by_chat_oracle", (q) => q.eq("chatId", chatId).eq("oracle", oracle))
      .collect();
    await Promise.all(rows.map((r) => ctx.db.delete(r._id)));
    const convo = await ensure(ctx, chatId);
    await ctx.db.patch(convo._id, { tirada: undefined });
  },
});

// Migración única: las filas previas a la separación por guía fueron todas con Luna.
// Correr hasta que devuelva 0: npx convex run messages:migrarMensajesLuna [--prod]
export const migrarMensajesLuna = internalMutation({
  args: {},
  handler: async (ctx) => {
    const sinGuia = (await ctx.db.query("messages").take(4000)).filter((m) => m.oracle === undefined);
    await Promise.all(sinGuia.map((m) => ctx.db.patch(m._id, { oracle: "luna" })));
    return sinGuia.length;
  },
});

// Borra mensajes sueltos de un chat (respuestas malas que la guía copiaría al seguir).
// npx convex run messages:borrarMensajes '{"chatId":…,"ids":["…"]}' --prod
export const borrarMensajes = internalMutation({
  args: { chatId: v.number(), ids: v.array(v.id("messages")) },
  handler: async (ctx, { chatId, ids }) => {
    for (const id of ids) {
      const m = await ctx.db.get(id);
      if (m?.chatId !== chatId) throw new Error(`${id} no es de ${chatId}`);
      await ctx.db.delete(id);
    }
    return ids.length;
  },
});
