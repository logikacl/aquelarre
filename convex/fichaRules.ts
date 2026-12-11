// Ficha de memoria compartida entre Luna y Celeste. Puro (ficha.check.ts).
// Decisión 2026-11-30: se guarda el nombre de pila; nunca apellidos, empresas o instituciones,
// direcciones, teléfonos, emails ni RUT. El prompt lo pide y limpiarFicha es la red de
// seguridad para lo que el modelo deje pasar con formato reconocible.

export const PROMPT_FICHA = `Mantienes la ficha de una persona que conversa en Silente con dos guías: Luna (astrología) y Celeste (tarot). La ficha sirve para que ninguna le vuelva a preguntar lo que ya contó.

Recibes la ficha actual y una conversación nueva. Devuelve la ficha actualizada, en viñetas cortas, máximo 120 palabras:
- Su nombre de pila, si lo dijo.
- Hechos de su vida que contó y siguen vigentes (trabajo, relaciones, familia, decisiones pendientes), sin detalles de más.
- Temas que ha consultado y, en una línea, lo esencial de la última lectura de cada guía.
- Quita lo que ya no aplica según lo nuevo.
- Nunca "hoy", "mañana", "esta tarde" ni "esta semana": la ficha se lee días después. Escribe la fecha ("el 2 de diciembre tenía una reunión de trabajo"); cada mensaje trae la suya entre corchetes. Lo puntual que ya pasó hace más de una semana, quítalo.

Nunca incluyas apellidos, nombres de empresas, instituciones o marcas, direcciones, teléfonos, correos, RUT ni otros identificadores: escribe "su jefe", "una empresa de retail", "su expareja". Mal: "Carla Pérez", "trabaja en Falabella". Bien: "Carla", "trabaja en una empresa de retail". Nada de diagnósticos ni de lo que piensas de la persona: solo lo que ella contó. Devuelve solo la ficha, sin títulos ni comentarios.`;

const PATRONES_FUERA = [
  /[\w.+-]+@[\w-]+\.[\w.]+/g, // email
  /https?:\/\/\S+/g, // URL
  /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g, // RUT
  /\+?\d[\d\s-]{7,}\d/g, // teléfono
];

export function limpiarFicha(texto: string): string {
  let t = texto;
  for (const p of PATRONES_FUERA) t = t.replace(p, "[omitido]");
  return t.trim().slice(0, 1200);
}

export function bloqueFicha(ficha?: string): string {
  if (!ficha?.trim()) return "";
  return `Lo que ya sabes de esta persona por conversaciones anteriores en Silente (con Luna o con Celeste). Úsalo con naturalidad y no vuelvas a preguntar lo que ya contó; no lo recites ni menciones que tienes una ficha:\n${ficha.trim()}`;
}

// La ficha con la fecha de lo último que resume. Las fichas viejas dicen "Hoy tiene una
// reunión" sin fecha y las guías lo ofrecían 10 días después como pendiente (2026-12-11).
export function fichaConFecha(ficha: string | undefined, hasta: number | undefined, ahora = Date.now()): string | undefined {
  if (!ficha?.trim() || !hasta) return ficha;
  const dias = Math.floor((ahora - hasta) / 86_400_000);
  if (dias < 1) return ficha;
  const fecha = new Date(hasta).toLocaleDateString("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "long" });
  return `(Resume lo conversado hasta el ${fecha}, hace ${dias === 1 ? "1 día" : `${dias} días`}. Donde dice "hoy", "esta tarde" o "esta semana" se refiere a esos días y ya pasó: no lo ofrezcas como algo pendiente ni lo retomes como si siguiera abierto. Si viene al caso, pregunta cómo le fue.)\n${ficha.trim()}`;
}
