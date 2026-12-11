import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Todo se indexa por `chatId`: el wa_id de WhatsApp (E.164 sin +, numérico). Es el teléfono,
// cosa que la spec original prohibía, pero en WhatsApp no hay otro identificador estable.
// Ver convex/whatsapp.ts para las consecuencias.
export default defineSchema({
  conversations: defineTable({
    chatId: v.number(),
    oracle: v.string(),
    // Solo datos astrológicos derivados — nunca datos identificables (minimización, Ley 21.719).
    astro: v.optional(
      v.object({
        sun: v.string(),
        moon: v.string(),
        asc: v.optional(v.string()), // solo si hubo hora + ciudad conocida
      }),
    ),
    consented: v.boolean(), // chequeo de ruta caliente; el registro auditable vive en `consent`
    // Onboarding: "birth" espera ciudad+fecha, "time" espera hora. Ausente = carta lista.
    onboarding: v.optional(v.union(v.literal("birth"), v.literal("time"))),
    birthPlace: v.optional(v.string()),
    birthDate: v.optional(v.string()), // ISO YYYY-MM-DD
    birthTime: v.optional(v.union(v.string(), v.null())), // "HH:MM" o null si no la sabe
    // Cuota diaria: día chileno (YYYY-MM-DD) + consultas gastadas en él. Vive acá y no se
    // cuenta sobre `messages` porque /nueva borra el historial y reiniciaría la cuota.
    quotaDay: v.optional(v.string()),
    quotaCount: v.optional(v.number()),
    // Tirada de tarot vigente con Celeste (texto de describirTirada). Se borra con /nueva y al
    // cambiar de guía; las preguntas de seguimiento la leen.
    tirada: v.optional(v.string()),
    // false = la tirada se sacó y su lectura aún no llegó a la persona: la próxima respuesta de
    // Celeste es esa lectura, no otra tirada. Ausente = leída (tiradas previas al 2026-12-02).
    tiradaLeida: v.optional(v.boolean()),
    // true = debe pasar por la recepción antes de hablar con una guía. Ausente en las
    // conversaciones previas al 2026-11-30, que siguen con Luna.
    elegir: v.optional(v.boolean()),
    // Versión de los documentos que aceptó con «Acepto» (CONSENT_VERSION de http.ts). Si no
    // calza con la vigente, se le pide aceptar de nuevo. Ausente = aceptó una versión previa.
    consentVersion: v.optional(v.string()),
    // Desde cuándo hay una respuesta en curso (convex/turno.ts). Ausente = nadie respondiendo.
    respondiendoDesde: v.optional(v.number()),
    // Mensaje que llegó mientras se pedía el consentimiento ("Hola Luna"). Al aceptar, la guía lo
    // responde en vez de mandar un texto fijo. Se borra al consentir.
    pendiente: v.optional(v.string()),
    // Cuota de hoy por guía (convex/quota.ts). Reemplaza quotaDay/quotaCount, que quedan sin
    // uso: el contador se reinicia cada día, así que no hace falta migrarlos.
    // Ficha de memoria compartida entre guías (convex/ficha.ts). Sin apellidos, empresas ni
    // identificadores. `fichaHasta` = _creationTime del último mensaje ya resumido. La
    // supresión (deleteByChat) la borra junto con la conversación.
    ficha: v.optional(v.string()),
    fichaHasta: v.optional(v.number()),
    cuota: v.optional(v.object({ day: v.string(), luna: v.number(), celeste: v.number(), tiradas: v.number() })),
    updatedAt: v.number(),
  }).index("by_chat", ["chatId"]),

  messages: defineTable({
    chatId: v.number(),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    // Guía con la que fue el mensaje ("luna" | "celeste"). Opcional solo por las filas previas
    // al 2026-11-30: messages:migrarMensajesLuna las marca como "luna". Tras correrla en ambos
    // deployments se puede volver obligatorio.
    oracle: v.optional(v.string()),
    // Respuestas: _creationTime del mensaje de la persona que respondieron (convex/turno.ts,
    // ordenarTurnos). Ausente en las filas previas y en los mensajes de la persona.
    tras: v.optional(v.number()),
  })
    .index("by_chat", ["chatId"])
    .index("by_chat_oracle", ["chatId", "oracle"]),

  // Registro de consentimiento explícito (Ley 21.719): fecha + versión.
  consent: defineTable({
    chatId: v.number(),
    version: v.string(),
    at: v.number(),
  }).index("by_chat", ["chatId"]),

  // Suscripción mensual (Reveniu). Vive aquí (fuente única): el gate del chat la lee
  // directo y la supresión (Ley 21.719) borra todo en un solo sistema.
  subscriptions: defineTable({
    email: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("active"),
      v.literal("ending"), // canceló la renovación; activa hasta el fin del período
      v.literal("cancelled"),
    ),
    reveniuId: v.optional(v.number()),
    chatId: v.optional(v.number()), // ausente hasta que el número de la cuenta le escribe al bot
    // ponytail: enlace por código de un solo uso, reemplazado por el enlace por teléfono
    // (2026-09-16). La web ya no lo muestra y el bot todavía lo acepta. Para quitarlo: vaciar
    // este campo en las filas existentes, y recién después sacarlo del esquema (Convex rechaza
    // un esquema que no calza con los documentos guardados).
    linkToken: v.optional(v.string()),
    // Slug del plan contratado. Ausente = plan por defecto (suscripciones previas a los planes).
    plan: v.optional(v.string()),
    // Acceso sin cobro (betatesters, 2026-12-10): ya dada de baja en Reveniu, sigue activa
    // aquí. Los webhooks de Reveniu no mueven su estado; un checkout nuevo lo quita.
    cortesia: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_chat", ["chatId"])
    .index("by_token", ["linkToken"])
    .index("by_reveniu", ["reveniuId"]),

  // Historial de cambios de estado. El estado actual no tiene memoria: sin esto
  // no hay reporte de churn posible.
  subscriptionEvents: defineTable({
    email: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("active"),
      v.literal("ending"),
      v.literal("cancelled"),
      v.literal("deleted"),
    ),
    // Los da el webhook subscription_renewal_cancelled. Material de churn que viene gratis:
    // Reveniu le pregunta al usuario por qué se va y nos pasa la respuesta.
    cancelReason: v.optional(v.string()),
    feedback: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_at", ["at"]),

  // Legado: precio único previo a la tabla `plans`. Nadie lo escribe; solo se lee como
  // precio del plan por defecto mientras `plans` esté vacía (ver convex/plans.ts).
  // ponytail: borrar la tabla cuando exista la primera fila en `plans` en producción.
  settings: defineTable({
    key: v.string(),
    priceClp: v.number(),
    reason: v.string(),
  }).index("by_key", ["key"]),

  // Planes de suscripción: precio, mensajes por día y beneficios de cada uno, editables desde
  // /admin. Cada plan tiene su propio plan en Reveniu (`reveniuPlanId`), porque la URL de
  // retorno tras pagar vive allá. Reveniu guarda el monto en cada suscripción: cambiar
  // `priceClp` afecta solo a las suscripciones nuevas.
  plans: defineTable({
    slug: v.string(),
    name: v.string(),
    priceClp: v.number(),
    dailyLimit: v.number(),
    tiradasDia: v.optional(v.number()), // ausente = TIRADAS_POR_DEFECTO (planes previos)
    bullets: v.array(v.string()),
    published: v.boolean(),
    order: v.number(),
    reveniuPlanId: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_slug", ["slug"]),

  // Perfiles de astrólogos, gestionables desde el admin. El chat usa `system`;
  // la web usa name/specialty/bio/photoUrl. `slug` es lo que guarda conversations.oracle.
  oracles: defineTable({
    slug: v.string(),
    name: v.string(),
    system: v.string(), // system prompt de la persona (solo backend/chat)
    specialty: v.optional(v.string()),
    bio: v.optional(v.string()),
    photoUrl: v.optional(v.string()),
    published: v.boolean(), // visible/seleccionable en la web
    order: v.number(),
    updatedAt: v.number(),
  }).index("by_slug", ["slug"]),

  // Overrides del copy del sitio. Los defaults viven en lib/copy.ts (front);
  // aquí solo se guarda lo que el admin editó. Tabla vacía = sitio como viene en código.
  content: defineTable({
    key: v.string(),
    value: v.string(),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  // Enlaces de recuperación de contraseña. Se guarda el SHA-256 del token, no el token: una
  // copia de la base no sirve para resetear cuentas. Un solo uso, vence en una hora.
  passwordResets: defineTable({
    tokenHash: v.string(),
    email: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_token", ["tokenHash"])
    .index("by_email", ["email"])
    .index("by_expires", ["expiresAt"]),

  // Última vez que se mandó cada alerta de monitoreo (convex/monitor.ts), para no repetirla.
  alerts: defineTable({
    key: v.string(),
    at: v.number(),
  }).index("by_key", ["key"]),

  // Saldo prepago registrado a mano (Fireworks no lo expone por API). Ver convex/monitor.ts.
  saldos: defineTable({
    proveedor: v.string(),
    usd: v.number(),
    at: v.number(),
  }).index("by_proveedor", ["proveedor"]),

  // Quién aceptó recibir promociones por WhatsApp (botón «Quiero novedades»): número, fecha
  // y versión de la política vigente al aceptar. "BAJA" o la supresión borran la fila.
  promos: defineTable({
    chatId: v.number(),
    version: v.string(),
    at: v.number(),
  }).index("by_chat", ["chatId"]),

  // Clics del botón de WhatsApp del home (/wa), por día chileno. Solo un contador: sin IP
  // ni identificador, así que no es dato personal.
  clicks: defineTable({
    day: v.string(),
    count: v.number(),
  }).index("by_day", ["day"]),

  // Cuentas de la web (email+password). El hashing es PBKDF2 (Web Crypto), sin dependencias.
  users: defineTable({
    email: v.string(),
    name: v.string(),
    passwordHash: v.string(), // formato "saltB64:hashB64"
    // WhatsApp desde el que va a conversar, ya como wa_id (ver convex/telefono.ts). Se pide al
    // registrarse y es lo que enlaza la suscripción con el chat: cuando este número escribe,
    // el bot encuentra la cuenta. Opcional solo por las cuentas anteriores a este cambio.
    phone: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_phone", ["phone"]),

  // Imágenes del tarot en el storage de Convex: las 78 cartas base (clave = id de
  // convex/corpus/tarot.json) y la "plantilla" de fondo. La imagen de cada tirada se arma
  // al vuelo sobre la plantilla (convex/tarotImagen.ts) y no se guarda.
  tarotImagenes: defineTable({
    clave: v.string(),
    archivo: v.id("_storage"),
  }).index("by_clave", ["clave"]),

  // Base vectorial de Luna: síntesis de los libros de interpretación sacadas de NotebookLM
  // (scripts/notebook-a-pasajes.mjs). Contenido genérico, no dato personal: no entra en la
  // supresión por chat. `clave` = "todos" o "<sol|luna|asc>:<Signo>", para filtrar por la carta.
  pasajes: defineTable({
    texto: v.string(),
    titulo: v.string(),
    tema: v.string(),
    clave: v.string(),
    fuente: v.string(),
    hash: v.string(), // sha256 del texto: recargar no duplica
    embedding: v.array(v.float64()),
  })
    .index("by_hash", ["hash"])
    .vectorIndex("by_embedding", {
      vectorField: "embedding",
      dimensions: 1024, // = DIMENSIONES de convex/pasajes.ts
      filterFields: ["clave", "tema", "fuente"],
    }),
});
