// Recepción de Silente: a qué guía va la persona. Puro, sin Convex (recepcion.check.ts).
// Copy provisorio: lo define Esteban (marketing).

export type Guia = "luna" | "celeste";

const normal = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// Una guía (botón, o el saludo prellenado de /wa?con=), volver al menú, o null.
export function entrada(texto: string): { guia: Guia } | { menu: true } | null {
  const t = normal(texto);
  for (const guia of ["luna", "celeste"] as const) {
    if (t === guia || new RegExp(`^hola,?\\s+${guia}\\b`).test(t)) return { guia };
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
