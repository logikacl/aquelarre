// Recepción de Silente: a qué guía va la persona. Puro, sin Convex (recepcion.check.ts).
// Copy provisorio: lo define Esteban (marketing).

export type Guia = "luna" | "celeste";

const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// Una guía (botón, comando /luna, saludo prellenado de /wa?con=, o una respuesta natural a
// "¿o prefieres conversar con Luna?"), volver al menú, o null. Para no cambiar de guía por
// accidente, nombrarla no basta: tiene que ir "con <guía>" o "a <guía>" tras un verbo de
// cambio, encabezar el mensaje como vocativo ("Celeste, ¿me va bien en el trabajo?"), o ser
// todo el mensaje ("sí, con Luna"). `pregunta`: además del cambio trae algo que contestar, y
// se le pasa a la guía en vez de perderse (beta 2026-12-05).
const VERBOS = "hablar|conversar|seguir|pasa(?:me|rme)?|pase(?:me)?|cambia(?:r|me)?|prefiero|preferiria|vamos|ir|volver";
const RELLENO = new Set(["hola", "gracias", "si", "por", "favor", "porfa", "ok", "bueno", "ya", "quiero", "y"]);
export function entrada(texto: string): { guia: Guia; pregunta: boolean } | { menu: true } | null {
  const t = normal(texto);
  for (const guia of ["luna", "celeste"] as const) {
    const m = t === guia || t === `/${guia}` ? [t] : [
      `^hola,?\\s+${guia}\\b`,
      `^${guia}\\s*[,:]`,
      `^(si,?\\s*)?(con|a)\\s+${guia}\\b`,
      `\\b(${VERBOS})\\b[^.?!]{0,30}?\\b(con|a)\\s+${guia}\\b`,
    ].map((r) => t.match(new RegExp(r))).find(Boolean);
    if (!m) continue;
    const resto = t.replace(m[0], " ").match(/[a-zñ]+/g) ?? [];
    // ponytail: 3+ palabras que no son relleno = trae pregunta. Heurística; afinar con casos reales.
    return { guia, pregunta: resto.filter((w) => !RELLENO.has(w)).length >= 3 };
  }
  if (/^\/?menu$|^cambiar( de guia)?$/.test(t)) return { menu: true };
  return null;
}

export const BOTONES_RECEPCION = [
  { id: "luna", title: "Luna · astrología" },
  { id: "celeste", title: "Celeste · tarot" },
];

export const TEXTO_RECEPCION = (nombre: string) => `Hola, ${nombre} ✨ Te damos la bienvenida a Silente, un espacio para conectar con lo que necesitas saber y conversar.

Te invito a conectar con 🌙 *Luna*, nuestra astróloga, o con 🃏 *Celeste*, para buscar respuestas en el tarot.

Cuando quieras cambiar, escribe *menú*.`;

export const PASO_A_GUIA: Record<Guia, string> = {
  luna: "Te dejo con Luna 🌙",
  celeste: "Te dejo con Celeste 🃏",
};

// Lo que cada guía sabe de la casa: que existe la otra y cómo se pasa a ella. Va en código y
// no en el prompt editable de /admin para que funcione aunque se edite la personalidad.
const OTRA: Record<Guia, { nombre: string; que: string; ejemplo: string }> = {
  luna: { nombre: "Celeste", que: "lee el tarot", ejemplo: "¿Seguimos con tu carta, o prefieres que Celeste te tire el tarot sobre esto? 🃏" },
  celeste: { nombre: "Luna", que: "lee la carta astral y el cielo del momento", ejemplo: "¿Te tiro las cartas de nuevo, o prefieres conversar con Luna sobre tu carta astral? 🌙" },
};

// `puedePasar`: la guía hace el traspaso ella misma con la marca [PASAR] (beta 2026-12-11:
// "veamos qué opina Luna" y Celeste le explicaba cómo escribirle en vez de pasarla). Sin
// carta natal no se puede pasar a Luna (falta la toma de datos): ahí se explica cómo.
export function bloqueCasa(guia: string, puedePasar = true): string {
  const o = OTRA[guia as Guia];
  if (!o) return "";
  const pasar = puedePasar
    ? `- Si te piden algo que es de ${o.nombre}, o la persona acepta o pide conversar con ${o.nombre} (con cualquier palabra: "veamos qué dice ${o.nombre}", "sí, con ${o.nombre}"), no lo hagas tú ni le expliques cómo escribirle: despídete en una frase breve y cálida (ej.: "Te paso con ${o.nombre}, que ella te lo mira.") y termina con la marca [PASAR]. ${o.nombre} recibe lo que conversaron y la saluda retomando el tema. Si no está claro que quiera cambiar, pregúntale.`
    : `- Si te piden algo que es de ${o.nombre}, no lo hagas tú: cuéntale con calidez que eso lo ve ${o.nombre} y que basta con escribir *${o.nombre}* seguido de su pregunta (ej.: "${o.nombre}, ¿cómo viene el trabajo?"), u ofrécele seguir contigo.`;
  return `En Silente también está ${o.nombre}, que ${o.que}.
${pasar}
- Al cerrar una lectura o un tema, antes de empezar otra tanda de preguntas, ofrece en una frase seguir contigo o conversar con ${o.nombre}. Ejemplo: "${o.ejemplo}". Hazlo una vez por lectura o tema, no en cada mensaje.`;
}

// La marca de traspaso en la respuesta: lo que va antes es la despedida.
export function pedidoDePase(texto: string): { despedida: string } | null {
  const m = texto.match(/\[PASAR[^\]]*\]/i);
  return m ? { despedida: (texto.slice(0, m.index) + texto.slice(m.index! + m[0].length)).trim() } : null;
}

// Lo que la guía nueva sabe del traspaso: los últimos mensajes con la anterior.
export function notaDeTraspaso(de: Guia, msgs: { role: string; content: string }[]): string {
  const nombre = de === "luna" ? "Luna" : "Celeste";
  const ultimos = msgs.slice(-4).map((m) => `${m.role === "user" ? "Persona" : nombre}: ${m.content.slice(0, 400)}`).join("\n");
  return `Viene de conversar con ${nombre}, que te la pasó. Lo último que hablaron:\n${ultimos}\n` +
    `Salúdala retomando lo que quiere ver contigo, como quien recibe el recado de una colega (ej.: "${nombre} me cuenta que quieres mirar tu fin de año, ¿cierto?").`;
}
