// Hace de teléfono contra el bot real en pruebas (utmost con SIMULAR_WA=1).
// Cada línea entra por convex/http.ts:simular; lo que el bot "envía" sale del log [sim].
// Correr: npx tsx scripts/simular-wa.ts <chatId>   (un chatId con suscripción activa en utmost)
// Nombre del perfil de WhatsApp simulado: SIM_NOMBRE="Juan Ignacio" (por defecto "Prueba").
// Botones: escribe su id (acepto, luna, celeste, promos). /salir para terminar.
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";

const chatId = Number(process.argv[2]);
if (!chatId) throw new Error("uso: npx tsx scripts/simular-wa.ts <chatId>");

function mostrar(crudo: string) {
  try {
    const p = JSON.parse(crudo);
    if (p.type === "text") console.log(`\nbot> ${p.text.body}`);
    else if (p.type === "interactive") {
      const botones = p.interactive.action.buttons.map((b: any) => `[${b.reply.id}]`).join(" ");
      console.log(`\nbot> ${p.interactive.body.text}\n     ${botones}`);
    } else console.log(`\nbot> ${crudo}`);
  } catch {
    console.log(`\nbot> ${crudo}`); // p.ej. "imagen ... → URL"
  }
}

// detached: npx deja vivo al hijo de `convex logs`; se mata el grupo entero al salir.
const logs = spawn("npx", ["convex", "logs"], { stdio: ["ignore", "pipe", "ignore"], detached: true });
const cerrarLogs = () => { try { process.kill(-logs.pid!); } catch {} };
process.on("exit", cerrarLogs);
let ultimoLog = Date.now();
// Con tubería (pruebas guionadas) se espera a que el bot calle antes de la línea siguiente;
// si no, las respuestas en segundo plano llegan después del próximo mensaje.
const esperarSilencio = async (ms = 45_000, max = 240_000) => {
  const t0 = Date.now();
  await new Promise((ok) => setTimeout(ok, 1500));
  while (Date.now() - ultimoLog < ms && Date.now() - t0 < max) await new Promise((ok) => setTimeout(ok, 500));
};
createInterface({ input: logs.stdout }).on("line", (l) => {
  const i = l.indexOf("[sim] ");
  if (i >= 0) ultimoLog = Date.now();
  // El log llega como string inspeccionado: 'texto' con \\ y \' escapados.
  if (i >= 0) mostrar(l.slice(i + 6).replace(/'$/, "").replace(/\\'/g, "'").replace(/\\\\/g, "\\"));
});

const rl = createInterface({ input: process.stdin, output: process.stdout });
console.log(`Simulando WhatsApp de ${chatId}. Escribe como la persona; /salir para terminar.`);
const lineas = rl[Symbol.asyncIterator](); // antes de esperar: con tubería no se pierden líneas
await new Promise((ok) => setTimeout(ok, 3000)); // que `convex logs` alcance a conectarse
for await (const linea of lineas) {
  if (linea.trim() === "/salir") break;
  if (!linea.trim()) continue;
  console.log(`\ntú> ${linea}`);
  execFileSync("npx", ["convex", "run", "http:simular", JSON.stringify({ chatId, text: linea, nombre: process.env.SIM_NOMBRE ?? "Prueba" })], { stdio: "ignore" });
  if (!process.stdin.isTTY) await esperarSilencio();
}
await esperarSilencio(); // últimos mensajes antes de cerrar
rl.close();
cerrarLogs();
process.exit(0);
