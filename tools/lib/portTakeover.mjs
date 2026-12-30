// tools/lib/portTakeover.mjs
// El puerto ya está ocupado al arrancar. Si quien lo tiene es otro servidor de este juego (uno viejo que quedó
// abierto), se cierra y este toma el puerto; si es otro programa, no se toca. Solo lo hace quien arranca desde una
// terminal (una persona): un arranque sin terminal (una prueba, una herramienta) no le quita el puerto a quien juega.

import { execFile } from 'child_process';
import http from 'http';

/** @returns {Promise<any | null>} lo que responde /health, o null si no responde como este juego */
function gameHealth(port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 65536) body += c; });
      res.on('end', () => {
        try {
          const j = JSON.parse(body);
          resolve(j && j.status === 'ok' && 'phase' in j && 'buildId' in j ? j : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => resolve(err && !stdout ? '' : String(stdout)));
  });
}

/**
 * Proceso que escucha en el puerto, leído de la salida de `netstat -ano` (Windows).
 * @param {string} text
 * @param {number} port
 * @returns {number | null}
 */
export function pidFromNetstat(text, port) {
  for (const line of text.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    // TCP  0.0.0.0:3000  0.0.0.0:0  LISTENING  1234
    if (cols.length < 5 || cols[0] !== 'TCP' || !cols[1].endsWith(`:${port}`)) continue;
    if (!/^(0\.0\.0\.0|\[::\]):0$/.test(cols[2])) continue;
    const pid = Number(cols[cols.length - 1]);
    if (Number.isInteger(pid) && pid > 0) return pid;
  }
  return null;
}

/** @returns {Promise<number | null>} */
export async function pidListeningOn(port) {
  if (process.platform === 'win32') return pidFromNetstat(await run('netstat', ['-ano', '-p', 'TCP']), port);
  const pid = Number((await run('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'])).trim().split(/\s+/)[0]);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

/** ¿Le toca a este arranque quitarle el puerto a un servidor viejo? TOMAR_PUERTO=1 o 0 lo fuerza. */
export function shouldTakePort(env = process.env, isTTY = Boolean(process.stdin.isTTY)) {
  if (env.TOMAR_PUERTO === '1') return true;
  if (env.TOMAR_PUERTO === '0') return false;
  return isTTY;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {number} port
 * @param {{ take?: boolean, log?: (line: string) => void }} [opts]
 * @returns {Promise<{ freed: boolean, pid: number | null, game: boolean, players: number }>}
 */
export async function takePortFromOldServer(port, { take = shouldTakePort(), log = console.log } = {}) {
  const health = await gameHealth(port);
  const pid = await pidListeningOn(port);
  const out = { freed: false, pid, game: Boolean(health), players: Number(health?.players) || 0 };
  if (!health || !pid || pid === process.pid || !take) return out;
  log(`[puerto] el ${port} lo tiene otro servidor del juego (proceso ${pid}, ${out.players} en la sala): lo cierro y lo tomo`);
  try {
    process.kill(pid);
  } catch {
    return out;
  }
  // Windows tarda un momento en soltar el puerto
  for (let i = 0; i < 40; i++) {
    await sleep(150);
    if ((await pidListeningOn(port)) === null) {
      out.freed = true;
      break;
    }
  }
  return out;
}
