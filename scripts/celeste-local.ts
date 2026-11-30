// Chat de terminal con Celeste para probar interacción sin desplegar ni pasar por WhatsApp.
// Mismo modelo y parámetros que convex/oracle.ts. Clave: FIREWORKS_API del entorno o, si no está,
// la del env de Convex de pruebas.
// Correr: npx tsx scripts/celeste-local.ts
//   /tirar 1|3 [pregunta]  saca cartas (y abre la imagen de la tirada)
//   /nueva                 borra historial y tirada
//   /salir
import { execSync, execFileSync, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { CELESTE_SYSTEM } from "../convex/personas";
import { tirar, describirTirada, pedidoDeTirada } from "../convex/tarot";
import { trozos } from "../convex/whatsapp";

const env = (k: string) => process.env[k] || execSync(`npx convex env get ${k}`, { encoding: "utf8" }).trim();
const KEY = env("FIREWORKS_API");
const MODEL = env("FIREWORKS_MODEL") || "accounts/fireworks/models/deepseek-v4p1-flash";
const TMP = process.env.TMPDIR ?? "/tmp";

type Msg = { role: "user" | "assistant"; content: string };
let historial: Msg[] = [];
let tirada = "";

async function responder(intento = 1): Promise<string> {
  const system = tirada ? `${CELESTE_SYSTEM}\n\n${tirada}` : CELESTE_SYSTEM;
  const res = await fetch("https://api.fireworks.ai/inference/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "system", content: system }, ...historial.slice(-20)],
      max_tokens: 2500, temperature: 0.8, reasoning_effort: "low", // con 800/1500 el razonamiento agotaba el tope
    }),
  });
  if (!res.ok) throw new Error(`Fireworks ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const texto = (data.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!texto && intento < 2) return responder(intento + 1); // vacío: un reintento
  if (!texto) throw new Error(`respuesta vacía (finish_reason=${data.choices?.[0]?.finish_reason})`);
  return texto;
}

// Pide a Convex la imagen de la tirada (cartas base sobre la plantilla) y la abre.
function mostrar(sacadas: ReturnType<typeof tirar>) {
  const cartas = sacadas.map(({ carta, invertida }) => ({ id: carta.id, invertida }));
  const out = `${TMP}/tirada-celeste.jpg`;
  try {
    const b64 = JSON.parse(execFileSync("npx", ["convex", "run", "tarotImagen:componerTirada", JSON.stringify({ cartas })],
      { encoding: "utf8", maxBuffer: 64 << 20 }));
    writeFileSync(out, Buffer.from(b64, "base64"));
    console.log(`(imagen: ${out})`);
    spawn("xdg-open", [out], { detached: true, stdio: "ignore" }).unref();
  } catch (e) { console.log(`(sin imagen: ${String(e).split("\n")[0]})`); }
}

// Como en WhatsApp: un mensaje por trozo, con una pausa breve entre ellos.
async function decir(texto: string) {
  for (const [i, t] of trozos(texto).entries()) {
    if (i) await new Promise((ok) => setTimeout(ok, 1200));
    console.log(`\nCeleste> ${t}`);
  }
}

function sacar(n: number, pregunta?: string) {
  const sacadas = tirar(n);
  tirada = describirTirada(sacadas, pregunta);
  console.log(`\n${tirada.split("\n").slice(1, -1).join("\n")}`); // sin encabezado ni instrucción de forma
  mostrar(sacadas);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
console.log(`Celeste local (${MODEL.split("/").pop()}). /tirar 1|3 [pregunta], /nueva, /salir\n`);
rl.setPrompt("tú> ");
const preguntar = () => process.stdin.isTTY && rl.prompt(); // con tubería, stdin se cierra solo
preguntar();
for await (const crudo of rl) {
  const linea = crudo.trim();
  if (!linea) { preguntar(); continue; }
  if (linea === "/salir") break;
  if (linea === "/nueva") { historial = []; tirada = ""; console.log("(consulta nueva)\n"); preguntar(); continue; }

  let texto = linea;
  const m = linea.match(/^\/tirar\s+(1|3)\s*(.*)$/); // atajo manual para probar
  if (m) {
    sacar(Number(m[1]), m[2] || historial.findLast((x) => x.role === "user")?.content);
    texto = m[2] ? `Saqué las cartas. Mi pregunta: ${m[2]}` : "Saqué las cartas, ¿qué ves?";
  }
  historial.push({ role: "user", content: texto });
  try {
    let r = await responder();
    const pedido = pedidoDeTirada(r);
    if (pedido) {
      // Celeste pidió cartas: se sacan y se le vuelve a preguntar, ya con la tirada en el prompt.
      if (pedido.antes) await decir(pedido.antes);
      sacar(pedido.n, pedido.pregunta || texto);
      r = await responder();
      r = r.replace(/\[TIRAR[^\]]*\]/gi, "").trim(); // una tirada por turno
    }
    historial.push({ role: "assistant", content: r });
    await decir(r);
    console.log();
  } catch (e) {
    historial.pop();
    console.log(`\n[error] ${e}\n`);
  }
  preguntar();
}
rl.close();
