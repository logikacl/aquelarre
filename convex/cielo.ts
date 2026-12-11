// Cruza el cielo calculado (astro.ts) con el corpus de interpretaciones y arma el
// bloque de texto que se le adjunta al system prompt del oráculo.
//
// bloqueCielo usa las tres categorías que NO dependen de la carta natal: son cielo
// compartido, iguales para todo consultante, así que funcionan aunque la persona
// no haya dado hora de nacimiento. `transito_casa` va en bloqueCasas y `transito_aspecto`
// en bloqueAspectos (grados natales recalculados desde la fecha de nacimiento).
//
// El lookup es un índice determinista, no búsqueda semántica: sin embeddings.
import { cieloDeHoy, SIGNOS, natalLons, lentosLons, type Cielo } from "./astro";
import fasesCorpus from "./corpus/fase_lunar.json";
import signosCorpus from "./corpus/planeta_signo.json";
import retrosCorpus from "./corpus/retrogrado.json";
import casasCorpus from "./corpus/transito_casa.json";
import aspectosCorpus from "./corpus/transito_aspecto.json";

// De cada registro se toma un solo campo, el más útil para una consulta personal:
// la fase aporta qué momento del ciclo es (`energia`), el planeta en signo aporta
// cómo se vive (`personal`, no el marco social de `temaColectivo`), y el retrógrado
// aporta qué se está revisando (`revisa`). Los `consejo`/`accion` del corpus quedan
// fuera a propósito: el consejo lo da el oráculo con su voz, no recitando el corpus.
// ponytail: un campo por categoría. Si al oráculo le falta material, sumar aquí.
const fase = (f: string, signo: string) =>
  fasesCorpus.find((r) => r.faseLunar === f && r.signo === signo)?.energia;
const enSigno = (planeta: string, signo: string) =>
  signosCorpus.find((r) => r.planeta === planeta && r.signo === signo)?.personal;
const retro = (planeta: string) =>
  retrosCorpus.find((r) => r.planeta === planeta)?.revisa;

const NOMBRE: Record<string, string> = {
  sol: "Sol", luna: "Luna", mercurio: "Mercurio", venus: "Venus", marte: "Marte", jupiter: "Júpiter",
  saturno: "Saturno", urano: "Urano", neptuno: "Neptuno", pluton: "Plutón",
};

const NOMBRE_FASE: Record<string, string> = {
  nueva: "Luna nueva", creciente_inicial: "Luna creciente",
  cuarto_creciente: "Cuarto creciente", creciente_gibosa: "Luna gibosa creciente",
  llena: "Luna llena", menguante_gibosa: "Luna gibosa menguante",
  cuarto_menguante: "Cuarto menguante", menguante_final: "Luna balsámica",
};

// Bloque para el system prompt. Devuelve "" si por alguna razón no hay nada que decir,
// para que el prompt quede igual que antes en vez de con un encabezado huérfano.
export function bloqueCielo(cielo: Cielo = cieloDeHoy()): string {
  const lineas: string[] = [];

  const luna = fase(cielo.fase, cielo.lunaSigno);
  if (luna) lineas.push(`- ${NOMBRE_FASE[cielo.fase]} en ${cielo.lunaSigno}: ${luna}`);

  for (const { planeta, signo } of cielo.lentos) {
    const texto = enSigno(planeta, signo);
    if (texto) lineas.push(`- ${NOMBRE[planeta]} en ${signo}: ${texto}`);
  }

  for (const planeta of cielo.retrogrados) {
    const texto = retro(planeta);
    if (texto) lineas.push(`- ${NOMBRE[planeta]} retrógrado: ${texto}`);
  }

  if (!lineas.length) return "";
  return [
    "Cielo de hoy (contexto colectivo: le toca igual a todo el mundo, no es la carta de esta persona).",
    "Es trasfondo para tu lectura — úsalo si viene al caso, nunca lo recites ni lo enumeres:",
    ...lineas,
  ].join("\n");
}

// Casa natal por signos enteros: el signo del ascendente es la casa 1 y se cuenta desde ahí.
export const casaDe = (signoPlaneta: string, asc: string) =>
  ((SIGNOS.indexOf(signoPlaneta) - SIGNOS.indexOf(asc) + 12) % 12) + 1;

// Por dónde de la carta del consultante pasan hoy los lentos (corpus transito_casa). Solo con
// ascendente: sin él no hay casas, y el prompt ya le dice a Luna que no las tiene.
// ponytail: solo los 2 tránsitos de mayor intensidad y su `textoCorto`, para no inflar el
// prompt. Mercurio/Venus/Marte/Sol/Luna también están en el corpus; sumarlos si hace falta.
export function bloqueCasas(asc: string | undefined, cielo: Cielo = cieloDeHoy()): string {
  if (!asc || !SIGNOS.includes(asc)) return "";
  const lineas = cielo.lentos
    .map(({ planeta, signo }) => {
      const casa = casaDe(signo, asc);
      return casasCorpus.find((r) => r.planeta === planeta && r.casa === casa);
    })
    .filter((r) => r !== undefined)
    .sort((a, b) => b.intensidad - a.intensidad)
    .slice(0, 2)
    .map((r) => `- ${NOMBRE[r.planeta]} transitando su casa ${r.casa}: ${r.textoCorto}`);
  if (!lineas.length) return "";
  return [
    "Tránsitos por sus casas (casas por signos enteros desde su ascendente; esto sí es de esta persona).",
    "Trasfondo para tu lectura — úsalo si viene al caso, nunca lo recites ni lo enumeres:",
    ...lineas,
  ].join("\n");
}

// Aspectos reales (con orbe) entre los lentos de hoy y la carta natal en grados. Existe porque
// con solo signos Luna inventaba conjunciones ("Júpiter justo encima de tu Luna", beta 2026-12-03):
// el bloque lista los aspectos que hay y le prohíbe nombrar otros. Sin datos de nacimiento, "".
// ponytail: orbe fijo de 3° para todo; afinar por planeta/aspecto si la lectura lo pide.
const ORBE = 3;
const ANGULOS = [
  { grados: 0, nombre: "conjunción", tipo: "conjuncion" },
  { grados: 60, nombre: "sextil", tipo: "armonico" },
  { grados: 90, nombre: "cuadratura", tipo: "tenso" },
  { grados: 120, nombre: "trígono", tipo: "armonico" },
  { grados: 180, nombre: "oposición", tipo: "tenso" },
] as const;

export function bloqueAspectos(
  birthDate: string | undefined, birthTime: string | null | undefined, date = new Date(),
): string {
  if (!birthDate) return "";
  const natal = natalLons(birthDate, birthTime ?? null);
  const hoy = lentosLons(date);
  const lineas: string[] = [];
  for (const [planeta, lon] of Object.entries(hoy)) {
    for (const [punto, lonNatal] of Object.entries(natal)) {
      const sep = Math.abs(((lon - lonNatal + 540) % 360) - 180); // 0..180
      for (const a of ANGULOS) {
        const orbe = Math.abs(sep - a.grados);
        if (orbe > ORBE) continue;
        const texto = aspectosCorpus.find((r) => r.planeta === planeta && r.planetaNatal === punto && r.aspecto === a.tipo)?.manifestacion;
        lineas.push(`- ${NOMBRE[planeta]} en ${a.nombre} con su ${NOMBRE[punto]} natal (orbe ${orbe.toFixed(1).replace(".", ",")}°)${texto ? `: ${texto}` : ""}`);
      }
    }
  }
  const regla = "Solo puedes nombrar conjunciones u otros aspectos entre el cielo y su carta si están en esta lista; " +
    "si no están, no existen: habla por signo (\"Júpiter pasa por tu signo lunar\"), nunca de cercanía o exactitud." +
    (birthTime ? "" : " Sin hora de nacimiento no se conoce el grado de su Luna natal: no le atribuyas aspectos.");
  if (!lineas.length) return `Aspectos del cielo de hoy con su carta (orbe ${ORBE}°): ninguno. ${regla}`;
  return [`Aspectos del cielo de hoy con su carta (calculados, orbe ${ORBE}°). ${regla}`, ...lineas].join("\n");
}
