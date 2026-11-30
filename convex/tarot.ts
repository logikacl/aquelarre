// Mazo Rider-Waite-Smith (1909, dominio público): 22 arcanos mayores + 56 menores.
// La tirada la saca el código, nunca el LLM: el modelo repite cartas y las inventa.
// Imágenes en public/tarot/<id>.jpg (scripts/tarot-imagenes.py).
import mazo from "./corpus/tarot.json";

export type Carta = (typeof mazo)[number];
export type Sacada = { carta: Carta; invertida: boolean };

export const MAZO: Carta[] = mazo;

export const POSICIONES: Record<number, string[]> = {
  1: ["Mensaje"],
  3: ["Lo que fue", "Lo que es", "Lo que puede venir"],
};

// Entero uniforme en [0, n). Con rand inyectable para los checks.
const cripto = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
// ponytail: el sesgo de módulo con n ≤ 78 sobre 2^32 es ~2e-8, irrelevante.

// Fisher-Yates parcial: las primeras n cartas de un mazo barajado, sin repetir.
export function tirar(n: number, rand: (n: number) => number = cripto): Sacada[] {
  const cartas = [...MAZO];
  for (let i = 0; i < n; i++) {
    const j = i + rand(cartas.length - i);
    [cartas[i], cartas[j]] = [cartas[j], cartas[i]];
  }
  return cartas.slice(0, n).map((carta) => ({ carta, invertida: rand(2) === 1 }));
}

// Bloque para el system prompt: cartas, posición, orientación y significados base.
export function describirTirada(sacadas: Sacada[], pregunta?: string): string {
  const pos = POSICIONES[sacadas.length] ?? sacadas.map((_, i) => `Carta ${i + 1}`);
  const lineas = sacadas.map(({ carta, invertida }, i) =>
    `${i + 1}. ${pos[i]}: ${carta.nombre}${invertida ? " (invertida)" : ""} — ${invertida ? carta.invertida : carta.derecho}`);
  return [
    "Tirada de esta consulta (ya está sobre la mesa; interpreta estas cartas y solo estas):",
    ...(pregunta ? [`Pregunta: ${pregunta}`] : []),
    ...lineas,
    "Forma: va por WhatsApp en mensajes separados. Escribe un párrafo breve por carta (2-4 frases, sin títulos), " +
      "uno para cómo se hablan entre ellas y uno de cierre. Mantén el trato neutro en género hacia la persona.",
  ].join("\n");
}

// Celeste pide cartas con "[TIRAR 1|3: pregunta]" en su respuesta. Devuelve el texto previo a
// la marca (si lo hay), cuántas cartas y la pregunta; null si no pidió tirada.
export function pedidoDeTirada(texto: string): { antes: string; n: number; pregunta: string } | null {
  const m = texto.match(/\[TIRAR\s+(1|3)\s*:?\s*([^\]]*)\]/i);
  if (!m) return null;
  return { antes: texto.slice(0, m.index).trim(), n: Number(m[1]), pregunta: m[2].trim() };
}
