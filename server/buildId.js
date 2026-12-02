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
