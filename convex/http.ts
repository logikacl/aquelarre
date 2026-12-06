import { httpRouter } from "convex/server";
import { httpAction, internalAction, type ActionCtx } from "./_generated/server";
import { v } from "convex/values";
import { waChatId, validaFirmaMeta } from "./whatsapp";
import { formatearTelefono } from "./telefono";
import { internal } from "./_generated/api";
import { send, pedirConsentimiento, ofrecerPromos, mostrarRecepcion } from "./send";
import { entrada, PASO_A_GUIA, type Guia } from "./recepcion";
import { parseFecha, parseHora, fmtHora, noSabeHora, isoFecha } from "./birth";
import { natalChart } from "./astro";
import { buscarCiudad } from "./cities";
import { parseStartToken, esConsentimiento, esAltaPromos, esBajaPromos } from "./subscription";
import { promosReport, clicWa } from "./promos";
import {
  checkout, subscription, subscriptionAction, subscriptionDelete, reveniuWebhook,
} from "./webapi";
import {
  listPlansAdmin, upsertPlanAdmin, listOracles, upsertOracle, publishOracle, deleteOracle,
  listUsersAdmin, userAction, userDelete, churnReport,
  getContent, setContent, uploadImage,
} from "./admin";
import { register, login, accountPhone } from "./authapi";
import { resetRequest, resetConfirm } from "./reset";
import { publicOracles, publicContent, publicPlans } from "./publicapi";
import { monitorHttp, saldoHttp } from "./monitor";

const titulo = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

// Igual a la VERSION de lib/legal.tsx (se suben juntas). Subirla pide «Acepto» de nuevo.
const CONSENT_VERSION = "2026-11-30";

// Lo que se acepta con «Acepto» (Ley 21.719): qué se guarda, IA, transferencia y borrado.
const AVISO_DATOS = `Guardamos lo mínimo para no repetirnos. Todo se procesa con IA en EE.UU. y puedes borrarlo cuando quieras.`;

const WELCOME = `Hola. Te damos la bienvenida a Silente: un espacio privado para conversar sobre lo que traes hoy con nuestras guías, Luna (astrología) y Celeste (tarot).

${AVISO_DATOS}`;

// A quien ya había aceptado una versión anterior: la novedad y el aviso, sin volver a darle la bienvenida.
const RECONSENT = `Actualizamos Silente: ahora también está Celeste, que lee el tarot 🃏 Para seguir, necesitamos que aceptes de nuevo.

${AVISO_DATOS}`;

const NEED_CONSENT = `Para conversar necesitamos antes tu consentimiento. Te lo contamos de nuevo:`;

// Le dice desde qué número escribe: el caso más común de quien ya pagó y llega acá es que
// registró otro número (o lo escribió mal) en su cuenta, y sin ese dato no lo descubre.
const needSubscription = (chatId: number) => `Para conversar en Silente necesitas una suscripción activa.

Estás escribiendo desde ${formatearTelefono(chatId)}.

• Si ya pagaste: espera que se active tu suscripción.
• Si aún no te suscribes: ${process.env.WEB_BASE_URL}/#elige-tu-plan`;

// Va solo con el botón: dice qué se acepta al tocarlo (promociones + política), que es lo que
// exigen la Ley 21.719 y Meta para que el alta valga.
const OFERTA_PROMOS = () => `

Al tocar «Quiero novedades» aceptas recibir promociones de Silente por WhatsApp y su política de privacidad: ${process.env.WEB_BASE_URL}/privacidad`;
const PROMOS_SI = `Listo ✨ Te avisaremos de novedades y promociones de Silente por este WhatsApp. Si en algún momento no quieres recibirlas, escribe BAJA.`;
const PROMOS_NO = `Listo, no te enviaremos más promociones por WhatsApp.`;

const askBirth = (nombre: string) =>
  `Gracias, ${nombre}. ✨ Para leer tu carta necesito saber dónde y cuándo naciste.

¿En qué ciudad y en qué fecha naciste? (por ejemplo: Santiago, 15 de marzo de 1990)`;

const ASK_TIME = `Perfecto. ¿Sabes tu hora de nacimiento? Me sirve para calcular tu ascendente.

Dímela como 14:30 — o escribe "no sé" si no la tienes.`;

const ok = () => new Response(null, { status: 200 });

// Único filtro de entrada: largo. No hay lista negra de "ignora tus instrucciones" — daría
// falsos positivos en consultas reales y no aporta: el modelo no tiene herramientas, ni
// secretos en el prompt más allá de la persona, y el peor caso (jailbreak) lo acota la cuota.
const MAX_LEN = 2000;
const TOO_LONG = `Ese mensaje es muy largo para una lectura. Resúmelo en menos de ${MAX_LEN} caracteres y te leo.`;
const noQuota = (limit: number) =>
  `Llegaste a tus ${limit} mensajes de hoy con Luna. Mañana seguimos — a veces conviene dejar que lo hablado repose.`;
const noQuotaCeleste = `Por hoy ya conversamos harto con Celeste. Mañana las cartas vuelven a la mesa.`;

// El corazón del bot. Recibe un mensaje ya normalizado: el webhook de WhatsApp solo aporta
// el parseo de su formato, así que nada de acá abajo sabe de la API de Meta.
type Incoming = { chatId: number; text: string; nombre: string };

// Qué toca tras consentir o elegir guía: la recepción, la carta de Luna o el paso a la guía.
type Convo = { oracle: string; elegir?: boolean; onboarding?: "birth" | "time"; astro?: unknown };
const faltaCarta = (c: Convo) => c.oracle === "luna" && (c.onboarding === "birth" || !c.astro);
async function siguientePaso(ctx: ActionCtx, c: Convo, chatId: number, nombre: string) {
  if (c.elegir) return mostrarRecepcion(chatId, nombre);
  if (faltaCarta(c)) {
    // Asegura la toma de datos sin depender de cómo se creó la conversación.
    await ctx.runMutation(internal.messages.elegirGuia, { chatId, guia: "luna" });
    return send(chatId, `Te dejo con Luna 🌙\n\n${askBirth(nombre)}`);
  }
  await send(chatId, PASO_A_GUIA[c.oracle as Guia] ?? PASO_A_GUIA.luna);
  // La guía saluda con su voz, por el nombre (ya reducido a la primera palabra del perfil).
  if (await ctx.runMutation(internal.messages.tomarTurno, { chatId })) {
    await ctx.scheduler.runAfter(0, internal.oracle.respond, { chatId, saludo: nombre === "consultante" ? "" : nombre });
  }
}

// Un mensaje para la guía: gasta la cuota del día, se guarda y se responde async, de a una
// respuesta por conversación (convex/turno.ts).
async function aLaGuia(ctx: ActionCtx, chatId: number, oracle: string, text: string) {
  const cuota = await ctx.runMutation(internal.messages.consumeQuota, { chatId, guia: oracle });
  if (!cuota.ok) {
    await send(chatId, oracle === "celeste" ? noQuotaCeleste : noQuota(cuota.limit));
    return;
  }
  await ctx.runMutation(internal.messages.addMessage, { chatId, oracle, role: "user", content: text });
  if (await ctx.runMutation(internal.messages.tomarTurno, { chatId })) {
    await ctx.scheduler.runAfter(0, internal.oracle.respond, { chatId });
  }
}

const handleMessage = async (ctx: ActionCtx, { chatId, text, nombre: perfil }: Incoming) => {
  // Solo la primera palabra del nombre del perfil de WhatsApp: es más cálido en los textos y
  // el perfil puede traer apellidos, que no se repiten ni van al LLM.
  const nombre = perfil.trim().split(/\s+/)[0] || "consultante";
  if (text.length > MAX_LEN) {
    await send(chatId, TOO_LONG);
    return ok();
  }

  const convo = await ctx.runQuery(internal.messages.getConversation, { chatId });

  // Arranque: "esta persona escribe y todavía no existe". En WhatsApp nadie escribe
  // comandos, y exigirlos era perder gente en el primer contacto. `/start <código>` se acepta
  // todavía por el enlace viejo con código (ver el ponytail de linkToken en schema.ts).
  const esStart = text === "/start" || text.startsWith("/start ") || text.startsWith("/start@");
  const pedido = entrada(text); // ¿pidió una guía (botón o enlace /wa?con=) o el menú?
  if (esStart || !convo) {
    const guia = pedido && "guia" in pedido ? pedido.guia : undefined;
    await ctx.runMutation(internal.messages.ensureConversation, { chatId, oracle: guia });
    const token = parseStartToken(text);
    if (token) {
      // Deep-link desde la web tras pagar: amarra este chatId a la suscripción.
      await ctx.runMutation(internal.subscriptions.linkChat, { linkToken: token, chatId });
    }
  }

  // Puerta de suscripción, antes que el consentimiento: el botón del home trae a WhatsApp a
  // cualquiera, y a quien no está suscrito le sirve el link a los planes, no el aviso de datos.
  // Solo compara el número contra las cuentas; nada llega al LLM. Si el chat todavía no está
  // enlazado, se enlaza acá por el número registrado en la cuenta.
  // Promociones: consentimiento propio, antes de la puerta de suscripción porque se le ofrece
  // justamente a quien no está suscrito. La baja vale para todos.
  if (esBajaPromos(text)) {
    await ctx.runMutation(internal.promos.baja, { chatId });
    await send(chatId, PROMOS_NO);
    return ok();
  }
  if (esAltaPromos(text)) {
    await ctx.runMutation(internal.promos.alta, { chatId });
    await send(chatId, PROMOS_SI);
    return ok();
  }

  const activeSub = await ctx.runMutation(internal.subscriptions.activaOVincula, { chatId });
  if (!activeSub) {
    if (await ctx.runQuery(internal.promos.tiene, { chatId })) await send(chatId, needSubscription(chatId));
    else await ofrecerPromos(chatId, needSubscription(chatId) + OFERTA_PROMOS());
    return ok();
  }

  if (esStart || !convo) {
    if (!esStart) await ctx.runMutation(internal.messages.guardarPendiente, { chatId, text });
    await pedirConsentimiento(chatId, WELCOME);
    return ok();
  }

  // Consentimiento: el botón de WhatsApp llega como "acepto" y entra por acá igual que el
  // comando. Solo vale una afirmación inequívoca — "ok" o "sí" no son consentimiento
  // explícito de Ley 21.719 y no se aceptan por más que sea tentador facilitarlo.
  if (esConsentimiento(text)) {
    await ctx.runMutation(internal.messages.recordConsent, { chatId, version: CONSENT_VERSION });
    const c = (await ctx.runQuery(internal.messages.getConversation, { chatId }))!;
    // Si escribió algo antes de aceptar ("Hola Luna") y su guía está lista, ella lo responde:
    // un texto fijo de traspaso no tiene sentido para quien ya estaba conversando con ella.
    if (convo.pendiente && !c.elegir && !faltaCarta(c)) await aLaGuia(ctx, chatId, c.oracle, convo.pendiente);
    else await siguientePaso(ctx, c, chatId, nombre);
    return ok();
  }

  // Puerta de consentimiento (Ley 21.719): nada llega a una guía sin consentimiento previo a
  // la versión vigente de los documentos.
  if (!convo.consented || convo.consentVersion !== CONSENT_VERSION) {
    await ctx.runMutation(internal.messages.guardarPendiente, { chatId, text });
    await pedirConsentimiento(chatId, convo.consented ? RECONSENT : `${NEED_CONSENT}\n\n${WELCOME}`);
    return ok();
  }

  // Recepción: "menú", o elegir guía (botón o saludo del enlace /wa?con=).
  if (pedido && "menu" in pedido) {
    await ctx.scheduler.runAfter(0, internal.ficha.actualizar, { chatId });
    await ctx.runMutation(internal.messages.pedirEleccion, { chatId });
    await mostrarRecepcion(chatId, nombre);
    return ok();
  }
  if (pedido && "guia" in pedido && (convo.elegir || pedido.guia !== convo.oracle)) {
    await ctx.scheduler.runAfter(0, internal.ficha.actualizar, { chatId });
    const c = (await ctx.runMutation(internal.messages.elegirGuia, { chatId, guia: pedido.guia }))!;
    // "Celeste, ¿me va bien en el trabajo?": la pregunta viaja con el cambio. A Luna sin carta
    // la espera hasta terminar la toma de datos.
    if (pedido.pregunta && !faltaCarta(c)) {
      await send(chatId, PASO_A_GUIA[pedido.guia]);
      await aLaGuia(ctx, chatId, pedido.guia, text);
      return ok();
    }
    if (pedido.pregunta) await ctx.runMutation(internal.messages.guardarPendiente, { chatId, text });
    await siguientePaso(ctx, c, chatId, nombre);
    return ok();
  }
  if (convo.elegir) {
    await mostrarRecepcion(chatId, nombre);
    return ok();
  }

  // Onboarding paso 1: ciudad + fecha, acumulando entre mensajes y en cualquier orden.
  if (convo.oracle === "luna" && convo.onboarding === "birth") {
    const fecha = parseFecha(text);
    const ciudad = buscarCiudad(text); // ciudad conocida en el texto (o null)
    const place = ciudad?.name ?? convo.birthPlace; // no pierde la ciudad previa

    if (!fecha) {
      if (ciudad) await ctx.runMutation(internal.messages.saveBirthPlace, { chatId, place: ciudad.name });
      const anote = ciudad ? `Anoté ${titulo(ciudad.name)}. ` : "";
      await send(chatId, `${anote}Me falta tu fecha de nacimiento — dámela como 22/03/1977 o "22 de marzo de 1977".`);
      return ok();
    }

    await ctx.runMutation(internal.messages.saveBirthDate, { chatId, place, date: isoFecha(fecha) });
    await send(chatId, ASK_TIME);
    return ok();
  }

  // Onboarding paso 2: hora (o "no sé") → confeccionar carta.
  if (convo.oracle === "luna" && convo.onboarding === "time") {
    const hora = parseHora(text);
    if (!hora && !noSabeHora(text)) {
      await send(chatId, '¿Me das la hora como 14:30, o escribe "no sé"?');
      return ok();
    }
    const time = hora ? fmtHora(hora) : null;
    const coords = buscarCiudad(convo.birthPlace ?? "");
    const astro = natalChart(convo.birthDate!, time, coords); // asc solo si hay hora + ciudad
    await ctx.runMutation(internal.messages.finishOnboarding, { chatId, time, astro });

    let carta = `Tu Sol está en ${astro.sun} y tu Luna en ${astro.moon}`;
    carta += astro.asc ? `, con ascendente ${astro.asc}.` : ".";
    if (!astro.asc) {
      carta += hora
        ? " (No reconocí tu ciudad, así que aún no calculo el ascendente.)"
        : " (Sin tu hora exacta no puedo calcular el ascendente todavía.)";
    }
    // Si llegó con una pregunta (al pasarse desde Celeste), Luna la contesta ahora.
    if (convo.pendiente) {
      await send(chatId, `Listo, ${nombre}. ${carta}`);
      await aLaGuia(ctx, chatId, "luna", convo.pendiente);
    } else await send(chatId, `Listo, ${nombre}. ${carta}\n\nCuéntame, ¿qué te trae hoy?`);
    return ok();
  }

  if (text === "/nueva") {
    // La ficha lee los mensajes antes de que se borren.
    await ctx.runAction(internal.ficha.actualizar, { chatId });
    await ctx.runMutation(internal.messages.resetSession, { chatId, oracle: convo.oracle });
    await send(chatId, "Empecemos una lectura nueva. ¿Qué quieres mirar?");
    return ok();
  }

  // Cuota diaria por guía: solo los mensajes a las guías la gastan (comandos, recepción y
  // onboarding no).
  await aLaGuia(ctx, chatId, convo.oracle, text);
  return ok();
};

// Handshake de suscripción del webhook de Meta: responde el challenge en texto plano.
const whatsappVerify = httpAction(async (_ctx, req) => {
  const q = new URL(req.url).searchParams;
  if (q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("forbidden", { status: 403 });
});

const whatsappHandler = httpAction(async (ctx, req) => {
  // Meta firma el cuerpo con el app secret (SHA-256 HMAC); sin esto cualquiera
  // puede POSTear mensajes falsos a esta URL, que es pública.
  const raw = await req.text();
  if (!(await validaFirmaMeta(req.headers.get("X-Hub-Signature-256"), raw))) {
    console.log("[wa] firma inválida — se rechaza");
    return new Response("forbidden", { status: 403 });
  }

  const value = JSON.parse(raw).entry?.[0]?.changes?.[0]?.value;
  const msg = value?.messages?.[0];
  // Un botón no llega como texto: viene en interactive.button_reply. Se normaliza a su `id`
  // para que el resto del bot no sepa que existen los botones.
  const texto: string | undefined =
    msg?.type === "text"
      ? msg.text?.body
      : msg?.type === "interactive"
        ? msg.interactive?.button_reply?.id ?? msg.interactive?.list_reply?.id
        : undefined;
  // Diagnóstico: qué clase de evento llegó, nunca el contenido del mensaje.
  const est = value?.statuses?.[0];
  console.log(
    `[wa] ${msg ? `mensaje tipo=${msg.type}` : est ? `estado=${est.status}${est.errors ? ` err=${JSON.stringify(est.errors)}` : ""}` : "evento sin mensajes ni estados"}`,
  );
  // Ignora lo que no sea texto ni botón: los "statuses" (entregado/leído) llegan por el
  // mismo webhook y son la mayoría del tráfico. Un audio o una foto tampoco tienen qué hacer.
  if (!texto || typeof msg.from !== "string") return ok();

  return handleMessage(ctx, {
    chatId: waChatId(msg.from), // wa_id → chatId desplazado, ver whatsapp.ts
    text: texto.trim(),
    nombre: value.contacts?.[0]?.profile?.name || "consultante",
  });
});

// Pruebas: entra un mensaje como si viniera de WhatsApp (botón = su id). Solo con SIMULAR_WA=1.
export const simular = internalAction({
  args: { chatId: v.number(), text: v.string(), nombre: v.optional(v.string()) },
  handler: async (ctx, { chatId, text, nombre }) => {
    if (process.env.SIMULAR_WA !== "1") throw new Error("simular solo corre con SIMULAR_WA=1");
    await handleMessage(ctx, { chatId, text: text.trim(), nombre: nombre ?? "Prueba" });
  },
});

const http = httpRouter();
http.route({ path: "/whatsapp", method: "GET", handler: whatsappVerify });
http.route({ path: "/whatsapp", method: "POST", handler: whatsappHandler });
http.route({ path: "/api/checkout", method: "POST", handler: checkout });
http.route({ path: "/api/subscription", method: "POST", handler: subscription });
http.route({ path: "/api/subscription/action", method: "POST", handler: subscriptionAction });
http.route({ path: "/api/subscription/delete", method: "POST", handler: subscriptionDelete });
http.route({ path: "/reveniu", method: "POST", handler: reveniuWebhook });
http.route({ path: "/monitor", method: "GET", handler: monitorHttp });
http.route({ path: "/monitor/saldo", method: "POST", handler: saldoHttp });
http.route({ path: "/api/admin/plans", method: "POST", handler: listPlansAdmin });
http.route({ path: "/api/admin/plans/upsert", method: "POST", handler: upsertPlanAdmin });
http.route({ path: "/api/admin/oracles", method: "POST", handler: listOracles });
http.route({ path: "/api/admin/oracles/upsert", method: "POST", handler: upsertOracle });
http.route({ path: "/api/admin/oracles/publish", method: "POST", handler: publishOracle });
http.route({ path: "/api/admin/oracles/delete", method: "POST", handler: deleteOracle });
http.route({ path: "/api/admin/users", method: "POST", handler: listUsersAdmin });
http.route({ path: "/api/admin/users/action", method: "POST", handler: userAction });
http.route({ path: "/api/admin/users/delete", method: "POST", handler: userDelete });
http.route({ path: "/api/admin/churn", method: "POST", handler: churnReport });
http.route({ path: "/api/admin/content", method: "POST", handler: getContent });
http.route({ path: "/api/admin/content/set", method: "POST", handler: setContent });
http.route({ path: "/api/admin/upload", method: "POST", handler: uploadImage });
http.route({ path: "/api/auth/register", method: "POST", handler: register });
http.route({ path: "/api/auth/login", method: "POST", handler: login });
http.route({ path: "/api/auth/reset/request", method: "POST", handler: resetRequest });
http.route({ path: "/api/auth/reset/confirm", method: "POST", handler: resetConfirm });
http.route({ path: "/api/account/phone", method: "POST", handler: accountPhone });
http.route({ path: "/api/public/oracles", method: "GET", handler: publicOracles });
http.route({ path: "/api/public/content", method: "GET", handler: publicContent });
http.route({ path: "/api/public/plans", method: "GET", handler: publicPlans });
http.route({ path: "/api/admin/promos", method: "POST", handler: promosReport });
http.route({ path: "/api/clicks/wa", method: "POST", handler: clicWa });
export default http;
