"use node";
// Arma la imagen de una tirada: las cartas base, lado a lado y centradas, sobre la plantilla.
// Todo sale del storage de Convex (tarotArchivos.ts); el resultado no se guarda.
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { Jimp, JimpMime } from "jimp";

const RATIO = 0.6; // ancho/alto de las cartas RWS (600×1006 aprox.)

// Puro: dónde va cada carta. Alto = 78% de la plantilla; se achica si no caben a lo ancho.
export function layout(W: number, H: number, n: number) {
  const gap = W * 0.03;
  let h = H * 0.78;
  let w = h * RATIO;
  const maxAncho = W * 0.92;
  if (n * w + (n - 1) * gap > maxAncho) {
    w = (maxAncho - (n - 1) * gap) / n;
    h = w / RATIO;
  }
  const x0 = (W - (n * w + (n - 1) * gap)) / 2;
  return Array.from({ length: n }, (_, i) => ({
    x: Math.round(x0 + i * (w + gap)), y: Math.round((H - h) / 2), w: Math.round(w), h: Math.round(h),
  }));
}

// Puro (sin Convex): plantilla + cartas → JPEG. Sin plantilla, fondo azul noche liso.
export async function componer(
  plantilla: ArrayBuffer | null,
  cartas: { imagen: ArrayBuffer; invertida: boolean }[],
): Promise<Buffer> {
  const lienzo = plantilla
    ? await Jimp.read(Buffer.from(plantilla))
    : new Jimp({ width: 1672, height: 941, color: 0x0b0e1aff });
  const pos = layout(lienzo.width, lienzo.height, cartas.length);
  for (const [i, c] of cartas.entries()) {
    const img = await Jimp.read(Buffer.from(c.imagen));
    img.resize({ w: pos[i].w, h: pos[i].h });
    if (c.invertida) img.rotate(180);
    lienzo.composite(img, pos[i].x, pos[i].y);
  }
  return lienzo.getBuffer(JimpMime.jpeg, { quality: 85 });
}

// Devuelve la tirada como JPEG en base64 (para el chat local; WhatsApp la subirá como media).
export const componerTirada = internalAction({
  args: { cartas: v.array(v.object({ id: v.string(), invertida: v.boolean() })) },
  handler: async (ctx, { cartas }) => {
    const claves = ["plantilla", ...cartas.map((c) => c.id)];
    const archivos = await ctx.runQuery(internal.tarotArchivos.archivos, { claves });
    const blobs = await Promise.all(archivos.map(async (a, i) => {
      const b = a && (await ctx.storage.get(a));
      if (!b && i > 0) throw new Error(`Falta la imagen de ${claves[i]}: correr scripts/tarot-subir.ts`);
      return b ? b.arrayBuffer() : null;
    }));
    const jpg = await componer(blobs[0], cartas.map((c, i) => ({ imagen: blobs[i + 1]!, invertida: c.invertida })));
    return jpg.toString("base64");
  },
});
