import { httpAction, internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { createSubscription, disableRenew, disable, getSubscription } from "./reveniu";
import { parseReveniuWebhook, eventoDesdeEstado, type SubStatus } from "./subscription";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

function checkSecret(req: Request): Response | null {
  if (req.headers.get("X-Web-Api-Secret") !== process.env.WEB_API_SECRET) {
    return new Response("unauthorized", { status: 401 });
  }
  return null;
}

// El re-checkout de alguien que ya paga crearía una segunda suscripción viva en Reveniu:
// dos cobros mensuales al mismo usuario. Es camino de dinero, se corta acá.
export function yaTieneSuscripcion(sub: { status: string } | null | undefined): boolean {
  return sub?.status === "active" || sub?.status === "ending";
}

// POST /api/checkout { email, name, plan? } → { completionUrl, securityToken, linkToken }
//                                           | { alreadyActive: true }
// Crea la suscripción pendiente y la suscripción en Reveniu, con el precio y el plan de
// Reveniu del plan elegido (o el primero publicado si el slug no existe o está oculto).
export const checkout = httpAction(async (ctx, req) => {
  const bad = checkSecret(req);
  if (bad) return bad;
  const { email, name, plan: slug } = await req.json();
  if (typeof email !== "string" || !email.includes("@")) return json({ error: "email inválido" }, 400);

  const actual = await ctx.runQuery(internal.subscriptions.getByEmail, { email });
  // 200 y no 409 a propósito: el front lo trata como una bifurcación normal ("andá a tu
  // cuenta"), no como un error que backendPost tendría que hacer throw y parsear.
  if (yaTieneSuscripcion(actual)) return json({ alreadyActive: true });

  // Cada visita al puente de pago crea una suscripción nueva en Reveniu, y `reveniuId` se
  // pisa con la última: la anterior quedaría viva allá sin que nadie la vuelva a mirar.
  // `disable/` es idempotente, y si el id ya no existe tampoco puede frenar un checkout.
  if (actual?.reveniuId) await disable(actual.reveniuId).catch(() => {});

  const plan = await ctx.runQuery(internal.plans.forSlug, { slug: typeof slug === "string" ? slug : undefined });
  if (!plan) return json({ error: "sin planes a la venta" }, 409);
  if (!plan.reveniuPlanId) return json({ error: "el plan no tiene plan de Reveniu" }, 500);

  const { id, linkToken } = await ctx.runMutation(internal.subscriptions.createPending, { email, plan: plan.slug });
  const sub = await createSubscription({
    email,
    name: typeof name === "string" && name ? name : email,
    amountClp: plan.priceClp,
    externalId: id,
    planId: plan.reveniuPlanId,
  });
  await ctx.runMutation(internal.subscriptions.setReveniuId, { subId: id, reveniuId: sub.id });
  return json({ completionUrl: sub.completionUrl, securityToken: sub.securityToken, linkToken });
});

// POST /api/subscription { email } → { status, chatId, phone, plan: { slug, name, dailyLimit, tiradasDia } | null }
export const subscription = httpAction(async (ctx, req) => {
  const bad = checkSecret(req);
  if (bad) return bad;
  const { email } = await req.json();
  const [sub, user] = await Promise.all([
    ctx.runQuery(internal.subscriptions.getByEmail, { email }),
    ctx.runQuery(internal.users.getByEmail, { email }),
  ]);
  const phone = user?.phone ?? null;
  if (!sub) return json({ status: "none", chatId: null, phone, plan: null });
  // Activación al volver de Webpay, sin esperar el webhook: Reveniu cobra en lotes cada
  // 10 min, pero con la tarjeta inscrita la suscripción ya está en "6" y eso equivale a
  // subscription_activated. Solo mientras está pending; si Reveniu falla, sigue pending y
  // el webhook o la próxima recarga (la página se refresca cada 5 s) lo resuelven.
  if (sub.status === "pending" && sub.reveniuId) {
    const s = await getSubscription(sub.reveniuId).catch(() => null);
    const event = s && eventoDesdeEstado(s);
    if (event) {
      await ctx.runMutation(internal.subscriptions.applyReveniuEvent, { event, reveniuId: sub.reveniuId });
      sub.status = "active";
    }
  }
  const plan = await ctx.runQuery(internal.plans.ofSubscription, { slug: sub.plan });
  return json({
    status: sub.status,
    chatId: sub.chatId ?? null,
    phone,
    plan: { slug: plan.slug, name: plan.name, dailyLimit: plan.dailyLimit, tiradasDia: plan.tiradasDia },
  });
});

// `op` como string y no la función misma para que webapi.check.ts pueda verificar el mapa
// sin tocar la red.
export const ACTIONS = new Map<string, { op: "disablerenew" | "disable"; internal: SubStatus }>([
  ["no_renovar", { op: "disablerenew", internal: "ending" }],
  ["cancel", { op: "disable", internal: "cancelled" }],
]);

// Aplica la acción en Reveniu + la refleja en Convex. Vive aquí y no en la httpAction
// porque el admin hace exactamente lo mismo con otro guard: es camino de dinero, un solo
// lugar. Devuelve el resultado y cada llamador arma su Response.
export async function applySubscriptionAction(
  ctx: ActionCtx,
  email: string,
  action: string,
): Promise<{ ok: true; status: SubStatus } | { ok: false; error: string; code: number }> {
  const sub = await ctx.runQuery(internal.subscriptions.getByEmail, { email });
  if (!sub?.reveniuId) return { ok: false, error: "sin suscripción activa", code: 404 };
  const m = ACTIONS.get(action);
  if (!m) return { ok: false, error: "acción inválida", code: 400 };

  await (m.op === "disablerenew" ? disableRenew : disable)(sub.reveniuId);
  await ctx.runMutation(internal.subscriptions.setStatusByEmail, { email, status: m.internal });
  return { ok: true, status: m.internal };
}

// Supresión Ley 21.719: borra el rastro local y corta el cobro en Reveniu.
export async function suppressSubscription(ctx: ActionCtx, email: string) {
  const { reveniuId } = await ctx.runMutation(internal.subscriptions.suppressByEmail, { email });
  if (reveniuId) {
    try {
      await disable(reveniuId);
    } catch {
      // ponytail: el dato local ya se borró; reintento manual si Reveniu falla.
    }
  }
}

// POST /api/subscription/action { email, action: "no_renovar"|"cancel" } → { status }
export const subscriptionAction = httpAction(async (ctx, req) => {
  const bad = checkSecret(req);
  if (bad) return bad;
  const { email, action } = await req.json();
  const r = await applySubscriptionAction(ctx, email, action);
  return r.ok ? json({ status: r.status }) : json({ error: r.error }, r.code);
});

// POST /api/subscription/delete { email } → { deleted: true } (supresión Ley 21.719)
export const subscriptionDelete = httpAction(async (ctx, req) => {
  const bad = checkSecret(req);
  if (bad) return bad;
  const { email } = await req.json();
  await suppressSubscription(ctx, email);
  return json({ deleted: true });
});

// POST /reveniu (webhook). Reveniu manda nuestro propio secreto en el header: sin eso,
// cualquiera podría activarle la suscripción a quien quisiera.
export const reveniuWebhook = httpAction(async (ctx, req) => {
  // Un webhook de cobro que falla en silencio deja al cliente pagando sin acceso, y sin
  // rastro no se distingue "no llamaron" de "llamamos mal". Se registra toda llamada,
  // incluida la que rechazamos.
  const autorizado = req.headers.get("Reveniu-Secret-Key") === process.env.REVENIU_API_SECRET;
  console.log(`reveniu webhook: autorizado=${autorizado}`);
  if (!autorizado) return new Response("unauthorized", { status: 401 });

  const text = await req.text();
  const w = parseReveniuWebhook(text);
  console.log(`reveniu webhook: event=${w?.event} sub=${w?.subscriptionId}`);
  if (!w) {
    // Forma del cuerpo sin valores (trae correos): para corregir el parser con datos reales.
    console.log(`reveniu webhook ilegible: content-type=${req.headers.get("Content-Type")} ` +
      `largo=${text.length} inicio=${JSON.stringify(text.slice(0, 40).replace(/[^{}[\]":,=&a-z_]/gi, "·"))}`);
    // Sin saber qué suscripción es, se le pregunta a Reveniu por las pendientes recientes:
    // un webhook ilegible no puede dejar a alguien pagando sin acceso.
    await ctx.scheduler.runAfter(0, internal.webapi.reconciliarPendientes, {});
    return new Response(null, { status: 200 });
  }
  await ctx.runMutation(internal.subscriptions.applyReveniuEvent, {
    event: w.event,
    reveniuId: w.subscriptionId,
    externalId: w.externalId,
    cancelReason: w.cancelReason,
    feedback: w.feedback,
  });
  // 200 aunque no hayamos encontrado la fila: reintentar no ayudaría y solo llenaría su cola.
  return new Response(null, { status: 200 });
});

// Respaldo del webhook: consulta en Reveniu cada pendiente reciente y aplica el evento que
// corresponde a su estado. Idempotente: lo que no cambia el estado no hace nada.
export const reconciliarPendientes = internalAction({
  args: {},
  handler: async (ctx) => {
    const ids = await ctx.runQuery(internal.subscriptions.pendientesRecientes, {});
    for (const id of ids) {
      const s = await getSubscription(id).catch((e) => (console.log(`reconciliar ${id}: ${e}`), null));
      const event = s && eventoDesdeEstado(s);
      console.log(`reconciliar ${id}: status=${s?.status} → ${event}`);
      if (event) await ctx.runMutation(internal.subscriptions.applyReveniuEvent, { event, reveniuId: id });
    }
  },
});

// Betatesters (2026-12-10): corta el cobro en Reveniu a todas las activas sin quitarles el
// acceso. Primero marca (para que el webhook de la baja se ignore), después da de baja.
// `disable/` es idempotente: correrla dos veces no hace daño.
// npx convex run webapi:cortesiaBeta --prod
export const cortesiaBeta = internalAction({
  args: {},
  handler: async (ctx) => {
    const ids = await ctx.runMutation(internal.subscriptions.marcarCortesia, {});
    const fallos: string[] = [];
    for (const id of ids) {
      try {
        await disable(id);
      } catch (e) {
        fallos.push(`${id}: ${String(e).slice(0, 200)}`);
      }
    }
    return { total: ids.length, fallos };
  },
});
