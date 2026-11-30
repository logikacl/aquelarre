// Registro de las imágenes del tarot en el storage de Convex (ver tabla tarotImagenes).
// Se cargan con scripts/tarot-subir.ts; cambiar la plantilla = volver a subir "plantilla".
import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";

// URLs de subida (valen 1 hora): el script pide todas de una vez y sube con POST.
export const urlsSubida = internalMutation({
  args: { n: v.number() },
  handler: (ctx, { n }) => Promise.all(Array.from({ length: n }, () => ctx.storage.generateUploadUrl())),
});

// Upsert por clave; si reemplaza, borra el archivo anterior para no dejar huérfanos.
export const registrar = internalMutation({
  args: { items: v.array(v.object({ clave: v.string(), archivo: v.id("_storage") })) },
  handler: async (ctx, { items }) => {
    for (const { clave, archivo } of items) {
      const prev = await ctx.db.query("tarotImagenes").withIndex("by_clave", (q) => q.eq("clave", clave)).unique();
      if (prev) {
        await ctx.storage.delete(prev.archivo);
        await ctx.db.patch(prev._id, { archivo });
      } else {
        await ctx.db.insert("tarotImagenes", { clave, archivo });
      }
    }
    return (await ctx.db.query("tarotImagenes").collect()).length;
  },
});

export const archivos = internalQuery({
  args: { claves: v.array(v.string()) },
  handler: (ctx, { claves }) =>
    Promise.all(claves.map(async (clave) =>
      (await ctx.db.query("tarotImagenes").withIndex("by_clave", (q) => q.eq("clave", clave)).unique())?.archivo ?? null)),
});
