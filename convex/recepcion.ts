// Recepción de Silente: a qué guía va la persona. Puro, sin Convex (recepcion.check.ts).
// Copy provisorio: lo define Esteban (marketing).

export type Guia = "luna" | "celeste";

const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// Una guía (botón, comando /luna, saludo prellenado de /wa?con=, o una respuesta natural a
// "¿o prefieres conversar con Luna?"), volver al menú, o null. Para no cambiar de guía por
// accidente, nombrarla no basta: tiene que ir "con <guía>" o "a <guía>" tras un verbo de
// cambio, o ser todo el mensaje ("sí, con Luna").
const VERBOS = "hablar|conversar|seguir|pasa(?:me|rme)?|pase(?:me)?|cambia(?:r|me)?|prefiero|preferiria|vamos|ir|volver";
export function entrada(texto: string): { guia: Guia } | { menu: true } | null {
  const t = normal(texto);
  for (const guia of ["luna", "celeste"] as const) {
    if (t === guia || t === `/${guia}`) return { guia };
    if (new RegExp(`^hola,?\\s+${guia}\\b`).test(t)) return { guia };
    if (new RegExp(`^(si,?\\s*)?(con|a)\\s+${guia}\\b`).test(t)) return { guia };
    if (new RegExp(`\\b(${VERBOS})\\b[^.?!]{0,30}?\\b(con|a)\\s+${guia}\\b`).test(t)) return { guia };
  }
  if (/^\/?menu$|^cambiar( de guia)?$/.test(t)) return { menu: true };
  return null;
}

export const BOTONES_RECEPCION = [
  { id: "luna", title: "Luna · astrología" },
  { id: "celeste", title: "Celeste · tarot" },
];

export const TEXTO_RECEPCION = (nombre: string) => `Hola, ${nombre} ✨ Te damos la bienvenida a Silente.

¿Con quién quieres conversar hoy?

🌙 *Luna* lee tu carta astral y el cielo del momento.
🃏 *Celeste* te tira el tarot sobre lo que te ronda.

Cuando quieras cambiar, escribe *menú*.`;

export const PASO_A_GUIA: Record<Guia, string> = {
  luna: "Te dejo con Luna 🌙 Cuéntale qué te trae hoy.",
  celeste: "Te dejo con Celeste 🃏 Cuéntale qué te ronda y, cuando quieras, ella saca las cartas.",
};

// Lo que cada guía sabe de la casa: que existe la otra y cómo se pasa a ella. Va en código y
// no en el prompt editable de /admin para que funcione aunque se edite la personalidad.
const OTRA: Record<Guia, { nombre: string; que: string; ejemplo: string }> = {
  luna: { nombre: "Celeste", que: "lee el tarot", ejemplo: "¿Seguimos con tu carta, o prefieres que Celeste te tire el tarot sobre esto? 🃏" },
  celeste: { nombre: "Luna", que: "lee la carta astral y el cielo del momento", ejemplo: "¿Sacamos otra tirada, o prefieres conversar con Luna sobre tu carta astral? 🌙" },
};

export function bloqueCasa(guia: string): string {
  const o = OTRA[guia as Guia];
  if (!o) return "";
  return `En Silente también está ${o.nombre}, que ${o.que}. La persona se pasa a ${o.nombre} escribiendo su nombre.
- Si te piden algo que es de ${o.nombre}, no lo hagas tú: cuéntale con calidez que eso lo ve ${o.nombre} y que basta con escribir *${o.nombre}*, u ofrécele seguir contigo.
- Al cerrar una lectura o un tema, antes de empezar otra tanda de preguntas, ofrece en una frase seguir contigo o conversar con ${o.nombre}. Ejemplo: "${o.ejemplo}". Hazlo una vez por lectura o tema, no en cada mensaje.`;
}
