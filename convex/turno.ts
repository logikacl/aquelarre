// Una respuesta a la vez por conversación. Si la persona manda dos mensajes seguidos, el
// segundo se guarda y se responde cuando termina la respuesta en curso, en vez de correr dos
// respuestas en paralelo que se cruzan en el chat (con las lecturas de tarot era evidente).
// Puro (turno.check.ts).

// Si una respuesta se cae sin soltar el turno, vence solo: el chat nunca queda bloqueado.
export const TURNO_VENCE_MS = 3 * 60_000;

export const turnoLibre = (respondiendoDesde: number | undefined, ahora = Date.now()) =>
  respondiendoDesde === undefined || ahora - respondiendoDesde > TURNO_VENCE_MS;

// Orden de la conversación para el LLM. Una respuesta se guarda al terminar, después de los
// mensajes que llegaron mientras se generaba; en orden de guardado quedaría "persona, persona,
// guía" y el modelo, al ver su propio turno al final, escribe basura de plantilla. Cada
// respuesta lleva `tras` (el _creationTime del mensaje que respondió) y va justo después de él.
type Turno = { role: "user" | "assistant"; _creationTime: number; tras?: number };
export function ordenarTurnos<T extends Turno>(msgs: T[]): T[] {
  const clave = (m: T) => (m.role === "assistant" && m.tras !== undefined ? m.tras : m._creationTime);
  // Empate (respuesta y su mensaje): primero el mensaje. sort es estable.
  return [...msgs].sort((a, b) => clave(a) - clave(b) || (a.role === "user" ? -1 : 1) - (b.role === "user" ? -1 : 1));
}

// Apuro sin contenido ("?", "dímelo", "hola??", "te pregunté"). Si llega mientras se respondía,
// la respuesta que esperaba ya le llegó: no se contesta (contestar cada uno encadenaba
// respuestas). ponytail: lista fija de frases; ampliarla si se cuela otra forma de apurar.
const APURO = /^(?:(?:hola+|alo+|al[oó]|oye|hey|ya|y|dime|dimelo|dimeloo+|te pregunte|respondeme|responde|estas ahi|sigues ahi|porfa|plis|please|celeste|luna)\s*)*$/;
export const esApuro = (texto: string) =>
  APURO.test(texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[¿?¡!.,…\s]+/g, " ").trim());

// El historial llega al modelo sin fechas: tras días sin hablar, Celeste ofrecía "las cartas de tu
// reunión de hoy" de una reunión de hace 2 días (2026-12-11). Con más de 12 h de pausa se le avisa.
export function notaDePausa(msgs: { role: string; _creationTime: number }[], ahora = Date.now()): string {
  const ultimo = msgs.findLast((m) => m.role === "assistant");
  const horas = ultimo ? (ahora - ultimo._creationTime) / 3_600_000 : 0;
  if (horas < 12) return "";
  const hoy = new Date(ahora).toLocaleDateString("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" });
  const hace = horas < 36 ? "ayer" : `hace ${Math.round(horas / 24)} días`;
  return `Hoy es ${hoy}. La conversación anterior fue ${hace}: lo que entonces era "hoy", "esta tarde" o "esta semana" (en la conversación o en lo que sabes de la persona) ya pasó. No lo traigas como si fuera de hoy ni ofrezcas seguir con esas cartas; si lo mencionas, pregunta cómo le fue.`;
}
