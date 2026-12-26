// tools/lib/serverProcess.mjs
// El servidor del juego (rust/cocora-server) como proceso aparte de quien lo arranca (npm start). Le habla sin abrir nada en la
// red: con --panel el servidor escribe su estado cada segundo por la salida estándar y se cierra en orden, guardando la
// grabación, cuando se cierra su entrada. Si quien lo arrancó se cae, esa entrada se cierra sola y el puerto queda libre.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

/** Lo que tiene para cerrarse en orden antes de terminarlo. */
const STOP_TIMEOUT_MS = 5000;
/** Así empieza una línea de estado (rust/cocora-server/src/estado.rs). */
const STATUS_PREFIX = '@estado ';
const EXE_NAME = process.platform === 'win32' ? 'cocora-server.exe' : 'cocora-server';

/**
 * El ejecutable: junto al juego, si se copió ahí, o el que se compiló en el repositorio. null si no está.
 * @param {string} root
 * @returns {string | null}
 */
export function findServerExe(root) {
  const places = [path.join(root, EXE_NAME), path.join(root, 'rust', 'target', 'release', EXE_NAME)];
  return places.find((p) => existsSync(p)) ?? null;
}

/**
 * Corta un texto que llega a trozos en líneas (un trozo puede traer media).
 * @param {(line: string) => void} onLine
 */
export function lineReader(onLine) {
  let rest = '';
  return (/** @type {string} */ chunk) => {
    const parts = (rest + chunk).split(/\r?\n/);
    rest = parts.pop() ?? '';
    for (const p of parts) if (p.trim()) onLine(p);
  };
}

/**
 * @param {object} opts
 * @param {string} opts.exe
 * @param {string} opts.root carpeta del juego (client/, shared/, node_modules/)
 * @param {Record<string, string | undefined>} opts.env
 * @param {(line: string) => void} opts.onLine lo que escribe en su consola
 * @param {(status: any) => void} opts.onStatus fase, personas, bots y memoria, cada segundo
 * @param {(code: number | null) => void} opts.onExit una vez, cuando ya no corre (o no pudo arrancar)
 * @returns {{ pid: number | undefined, stop: () => Promise<void> }}
 */
export function startServerProcess({ exe, root, env, onLine, onStatus, onExit }) {
  const child = spawn(exe, ['--raiz', root, '--panel'], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const exited = new Promise((resolve) => {
    child.once('error', (err) => {
      onLine(`No se pudo arrancar el servidor: ${err.message}`);
      resolve(null);
    });
    child.once('close', resolve);
  });
  exited.then(onExit);
  child.stdin.on('error', () => {}); // se cerró mientras se le pedía cerrarse
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', lineReader((line) => {
      if (line.startsWith(STATUS_PREFIX)) onStatus(JSON.parse(line.slice(STATUS_PREFIX.length)));
      else onLine(line);
    }));
  }
  return {
    pid: child.pid,
    async stop() {
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), STOP_TIMEOUT_MS);
      await exited;
      clearTimeout(timer);
    }
  };
}
