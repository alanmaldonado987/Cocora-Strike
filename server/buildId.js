// server/buildId.js
// Versión del código que reciben los navegadores: un resumen (hash) del contenido de client/ (código, estilos,
// página) y shared/. Si el servidor se reinicia con código distinto, los navegadores abiertos lo detectan al
// reconectarse y recargan la página; así nadie juega con la simulación vieja contra un servidor nuevo (tirones,
// objetos que se atraviesan). Reiniciar sin cambios da el mismo resumen y no recarga a nadie.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const CODE_EXT = new Set(['.js', '.mjs', '.css', '.html', '.json']);

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      // Los modelos, texturas y sonidos no cambian la simulación: solo el código
      if (e.name === 'assets' || e.name === 'node_modules') continue;
      walk(p, out);
    } else if (CODE_EXT.has(path.extname(e.name))) {
      out.push(p);
    }
  }
}

/**
 * @param {string} rootDir raíz del proyecto
 * @returns {string} 12 caracteres hexadecimales
 */
export function computeBuildId(rootDir) {
  const files = [];
  walk(path.join(rootDir, 'client'), files);
  walk(path.join(rootDir, 'shared'), files);
  files.sort();
  const h = crypto.createHash('sha256');
  for (const f of files) {
    h.update(path.relative(rootDir, f).replace(/\\/g, '/'));
    // Sin distinguir finales de línea (CRLF / LF): el mismo código da la misma versión en Windows y en Linux
    h.update(fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  }
  return h.digest('hex').slice(0, 12);
}

/** Lo mismo, solo de shared/ y sin detener el servidor mientras lee. */
async function sharedCodeId(rootDir) {
  const files = [];
  walk(path.join(rootDir, 'shared'), files);
  files.sort();
  const h = crypto.createHash('sha256');
  for (const f of files) {
    h.update(path.relative(rootDir, f).replace(/\\/g, '/'));
    h.update((await fs.promises.readFile(f, 'utf8')).replace(/\r\n/g, '\n'));
  }
  return h.digest('hex').slice(0, 12);
}

/**
 * Vigila shared/ en el disco. El servidor lo carga una sola vez, al arrancar, pero a los navegadores les entrega el
 * archivo que haya en ese momento: si alguien lo edita con el servidor abierto, quien entra después recibe código
 * que ya no coincide con el del servidor (el formato de la instantánea, la física) y falla al leer lo que le llega.
 * Solo se arregla reiniciando el servidor; esto avisa.
 * @param {string} rootDir
 * @param {{ everyMs?: number, onStale?: () => void }} [opts]
 * @returns {{ readonly stale: boolean, check: () => Promise<boolean>, stop: () => void }}
 */
export function watchSharedCode(rootDir, { everyMs = 20000, onStale } = {}) {
  /** @type {string | null} */
  let startId = null;
  let stale = false;
  /** @type {Promise<boolean> | null} */
  let running = null;
  /** Una sola lectura a la vez: quien pregunta mientras tanto recibe la misma respuesta. */
  function check() {
    running ??= read().finally(() => { running = null; });
    return running;
  }
  async function read() {
    try {
      const id = await sharedCodeId(rootDir);
      if (startId === null) startId = id;
      const was = stale;
      stale = id !== startId;
      if (stale && !was) onStale?.();
    } catch {
      // Un archivo a medio escribir: se mira otra vez en la próxima vuelta
    }
    return stale;
  }
  check();
  const timer = setInterval(check, everyMs);
  timer.unref?.();
  return {
    get stale() { return stale; },
    check,
    stop: () => clearInterval(timer)
  };
}
