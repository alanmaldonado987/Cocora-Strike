// tools/rust/repetirGrabacion.mjs
// Repite una grabación con el programa `repetir` de rust/cocora-sala y dice si dio lo mismo. Lo usan las pruebas y
// tools/rust/medirServidor.mjs; en la consola es `npm run repetir`. Pide el programa compilado:
// cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml

import { execFile } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

const PROGRAM = path.resolve(import.meta.dirname, '..', '..', 'rust', 'target', 'release', `repetir${process.platform === 'win32' ? '.exe' : ''}`);

/**
 * @param {string} file grabación .cocorarec.gz
 * @returns {Promise<{ same: boolean, ticks: number, truncated: boolean, output: string }>} truncated: le falta el final
 */
export function replayInRust(file) {
  return new Promise((resolve, reject) => {
    execFile(PROGRAM, [file], (error, stdout, stderr) => {
      const output = `${stdout}${stderr}`;
      // 0: igual; 1: difiere; lo demás es que no se pudo repetir
      if (error && error.code !== 1) return reject(new Error(output || error.message));
      return resolve({ same: !error, ticks: Number(/^(\d+) ticks iguales/m.exec(stdout)?.[1] ?? 0), truncated: stdout.includes('le falta el final'), output });
    });
  });
}
