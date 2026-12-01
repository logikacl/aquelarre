// Cuota diaria por guía. Puro (sin imports de Convex) para poder testearlo.
// Los límites son de cada plan (tabla `plans`, ver convex/planRules.ts).

// Día calendario en Chile (mismo idioma que churn.ts: buckets en hora local, no UTC).
export const chileDay = (at: number = Date.now()) =>
  new Date(at).toLocaleDateString("en-CA", { timeZone: "America/Santiago" });

export type Cuota = { day: string; luna: number; celeste: number; tiradas: number };

// Lo gastado hoy: si el registro es de otro día (o no hay), todo vuelve a cero.
// ponytail: los contadores viejos (quotaDay/quotaCount) no se leen; el día del despliegue la
// cuota de Luna arranca de cero. Un día, no vale la migración.
export const cuotaDeHoy = (day: string, c?: Cuota): Cuota =>
  c?.day === day ? c : { day, luna: 0, celeste: 0, tiradas: 0 };

// ponytail: tope fijo de mensajes con Celeste contra abuso (las tiradas son la cuota real).
// Si un plan necesita otro tope, pasarlo a la tabla `plans`.
export const TOPE_MENSAJES_CELESTE = 60;
