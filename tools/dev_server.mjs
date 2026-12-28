// tools/dev_server.mjs
// `npm run dev`: el servidor del juego que se reinicia solo al cambiar el código de server/ o shared/, pero NO con gente
// jugando. Antes era `node --watch` (sigue en `npm run dev:watch`): cada archivo guardado reiniciaba el servidor al
// instante y sacaba a todos de la partida; con varios chats editando eran más de quince cortes en una mañana.
//
// Aquí el cambio queda pendiente mientras /health diga que hay alguna persona conectada, y el reinicio ocurre cuando
// sale la última. Enter en la terminal lo fuerza. Si el servidor se cae solo, se levanta de nuevo con el siguiente cambio.
// Uso: npm run dev   (PORT y las demás variables pasan tal cual al servidor)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Carpetas cuyo código corre en el servidor. */
export const WATCHED_DIRS = Object.freeze(['server', 'shared']);
/** Cada cuánto se mira si ya se puede reiniciar (ms) y cuánto se espera a que dejen de llegar cambios (ms). */
const POLL_MS = 3000;
const SETTLE_MS = 400;

/** ¿Cuenta este archivo como código del servidor? (los temporales de los editores y lo que no es código, no) */
export function isServerCode(file) {
  const f = String(file).replace(/\\/g, '/');
  if (/(^|\/)(node_modules|\.git)\//.test(f)) return false;
  return /\.(js|mjs|cjs|json)$/.test(f) && !/(^|\/)[.~#][^/]*$/.test(f);
}

/**
 * Qué hacer con un cambio pendiente según lo que dice el servidor de sí mismo.
 * @param {{ dirty: boolean, force?: boolean, alive: boolean, health: { humans?: number, players?: number } | null }} s
 *   health null: el servidor no contesta (arrancando, caído o colgado)
 * @returns {'none' | 'restart' | 'wait'}
 */
export function restartDecision({ dirty, force = false, alive, health }) {
  if (force) return 'restart';
  if (!dirty) return 'none';
  // Caído: no hay nadie a quien cortar
  if (!alive) return 'restart';
  // Vivo pero sin contestar: puede estar arrancando o con el hilo ocupado; se espera a saber
  if (!health) return 'wait';
  // (un servidor viejo sin `humans` en /health: se cuenta a todos, bots incluidos)
  const people = Number.isFinite(health.humans) ? health.humans : health.players || 0;
  return people > 0 ? 'wait' : 'restart';
}

async function readHealth(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function main() {
  const port = Number(process.env.PORT) || 3000;
  const stamp = () => new Date().toLocaleTimeString('es-CO', { hour12: false });
  const say = (msg) => console.log(`\x1b[36m[dev ${stamp()}]\x1b[0m ${msg}`);
  /** @type {import('node:child_process').ChildProcess | null} */
  let child = null;
  let dirty = false;
  let waitingSaid = false;
  let restarting = false;
  const changed = new Set();

  const start = () => {
    child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: 'inherit', env: process.env });
    child.on('exit', (code) => {
      child = null;
      if (!restarting) say(`el servidor terminó (código ${code}). Se levanta de nuevo con el siguiente cambio, o con Enter.`);
    });
  };

  const restart = async (why) => {
    if (restarting) return;
    restarting = true;
    say(`reiniciando: ${why}`);
    dirty = false;
    waitingSaid = false;
    changed.clear();
    if (child) {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
    }
    restarting = false;
    start();
  };

  const check = async (force = false) => {
    if (restarting) return;
    const health = child && !force ? await readHealth(port) : null;
    const what = restartDecision({ dirty, force, alive: Boolean(child), health });
    const files = [...changed].slice(0, 3).join(', ') + (changed.size > 3 ? ` y ${changed.size - 3} más` : '');
    if (what === 'restart') await restart(force ? 'a pedido' : `cambió ${files || 'el código'}`);
    else if (what === 'wait' && health && !waitingSaid) {
      waitingSaid = true;
      const n = Number.isFinite(health.humans) ? health.humans : health.players;
      say(`cambió ${files}. Hay ${n} jugador${n === 1 ? '' : 'es'} conectado${n === 1 ? '' : 's'}: el reinicio espera a que salgan. Enter para reiniciar ya.`);
    }
  };

  let settle = null;
  for (const dir of WATCHED_DIRS) {
    fs.watch(path.join(ROOT, dir), { recursive: true }, (_event, file) => {
      if (!file || !isServerCode(file)) return;
      changed.add(`${dir}/${String(file).replace(/\\/g, '/')}`);
      dirty = true;
      waitingSaid = false;
      clearTimeout(settle);
      settle = setTimeout(() => check(), SETTLE_MS);
    });
  }
  setInterval(() => {
    if (dirty) check();
  }, POLL_MS);

  if (process.stdin.isTTY) {
    process.stdin.on('data', () => check(true));
  }
  const stop = () => {
    child?.kill();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  say(`servidor con reinicio al cambiar ${WATCHED_DIRS.join('/ y ')}/, salvo con gente jugando (puerto ${port}). Enter: reiniciar ya.`);
  start();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
