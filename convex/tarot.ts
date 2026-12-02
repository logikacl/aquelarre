// Mazo Rider-Waite-Smith (1909, dominio público): 22 arcanos mayores + 56 menores.
// La tirada la saca el código, nunca el LLM: el modelo repite cartas y las inventa.
// Imágenes en public/tarot/<id>.jpg (scripts/tarot-imagenes.py).
import mazo from "./corpus/tarot.json";
// Síntesis de los libros de tarot del cuaderno NotebookLM, por id de carta
// (scripts/notebook-a-pasajes.mjs --tema tarot). Una carta sin lectura queda con sus palabras clave.
import lecturasJson from "./corpus/tarot_lecturas.json";
const LECTURAS: Record<string, string> = lecturasJson;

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
  const libros = sacadas.filter(({ carta }) => LECTURAS[carta.id])
    .map(({ carta }) => `- ${carta.nombre}: ${LECTURAS[carta.id].replace(/\s*\n+\s*/g, " ")}`);
  return [
    "Tirada sobre la mesa (ya salió; no nombres otras cartas como si hubieran salido). Responde solo a la pregunta de abajo: si la persona cambió de tema, no la reuses y tira de nuevo.",
    ...(pregunta ? [`Pregunta: ${pregunta}`] : []),
    ...lineas,
    ...(libros.length ? ["Lo que dicen los libros de tarot sobre estas cartas (material de apoyo: úsalo con tus palabras, sin citarlo):", ...libros] : []),
    "Forma: va por WhatsApp. Lee el conjunto, no carta por carta: nombra las cartas y di qué dicen juntas sobre la pregunta. " +
      "Máximo 3 párrafos breves (2-3 frases cada uno) y nada más: sin títulos, sin descargos sobre lo que el tarot puede o no puede hacer, " +
      "sin ofrecer otra tirada. Mantén el trato neutro en género hacia la persona.",
  ].join("\n");
}

// Celeste pide cartas con "[TIRAR 1|3: pregunta]" en su respuesta. Devuelve el texto previo a
// la marca (si lo hay), cuántas cartas y la pregunta; null si no pidió tirada.
export function pedidoDeTirada(texto: string): { antes: string; n: number; pregunta: string } | null {
  const m = texto.match(/\[TIRAR\s+(1|3)\s*:?\s*([^\]]*)\]/i);
  if (!m) return null;
  return { antes: texto.slice(0, m.index).trim(), n: Number(m[1]), pregunta: m[2].trim() };
}

// Pie del mensaje con la imagen de la tirada: una línea por carta.
export function leyenda(sacadas: Sacada[]): string {
  const pos = POSICIONES[sacadas.length] ?? sacadas.map((_, i) => `Carta ${i + 1}`);
  return sacadas.map(({ carta, invertida }, i) => `${pos[i]}: ${carta.nombre}${invertida ? " (invertida)" : ""}`).join("\n");
}

// Cartas que Celeste nombra y no están sobre la mesa: está leyendo una tirada que nadie sacó.
// Una menor nombrada basta (no se dice "Ocho de Espadas" por casualidad); de las mayores hacen
// falta dos, con mayúscula, porque "el sol" o "la luna" también son lenguaje común.
// Devuelve las inventadas (vacío si no alcanza el umbral).
const sinArticulo = (nombre: string) => nombre.replace(/^(El|La|Los) /, "");
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const nombrada = (c: Carta, texto: string) => c.arcano === "mayor"
  ? new RegExp(`(^|[^\\p{L}])${escapar(sinArticulo(c.nombre))}(?![\\p{L}])`, "u").test(texto)
  : texto.toLowerCase().includes(c.nombre.toLowerCase());
export function cartasInventadas(texto: string, tirada: string | undefined): string[] {
  const enMesa = (c: Carta) => tirada?.includes(c.nombre) ?? false;
  const inventadas = MAZO.filter((c) => nombrada(c, texto) && !enMesa(c));
  const menores = inventadas.filter((c) => c.arcano === "menor").length;
  const mayores = inventadas.length - menores;
  return menores >= 1 || mayores >= 2 ? inventadas.map((c) => c.nombre) : [];
}

// La respuesta lee la tirada si nombra al menos una de sus cartas. Una vuelta que no las nombra
// ("Claro que sí, veamos qué dicen las cartas") no es lectura.
export function leeLaTirada(texto: string, tirada: string): boolean {
  return MAZO.some((c) => tirada.includes(c.nombre) && nombrada(c, texto));
}
