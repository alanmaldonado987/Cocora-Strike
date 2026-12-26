// tools/rust/vigilar.mjs
// Avisa cuando cambia el código de rust/, para que npm run dev (arrancar.mjs --vigilar) lo vuelva a compilar.

import { statSync, watch } from 'node:fs';
import path from 'node:path';

/** Un guardado llega como varios avisos seguidos: se espera a que se calmen. */
const SETTLE_MS = 200;
const SOURCE = /\.(rs|toml|bin|c|cpp|h)$/;

/**
 * @param {string} dir
 * @param {() => unknown} onChange una vez por tanda de cambios. Si tarda, los que lleguen mientras tanto se avisan al terminar.
 * @returns {{ close: () => void }}
 */
export function watchSources(dir, onChange) {
  let seen = Date.now();
  let changed = false;
  let busy = false;
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  const settle = async () => {
    if (busy || !changed) return;
    changed = false;
    busy = true;
    await onChange();
    busy = false;
    settle();
  };
  const watcher = watch(dir, { recursive: true }, (_, name) => {
    if (!name || name.split(path.sep)[0] === 'target' || !SOURCE.test(name)) return;
    // Windows avisa también al abrir un archivo: solo cuenta si de verdad se escribió (o se borró)
    const written = statSync(path.join(dir, name), { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
    if (written < seen) return;
    seen = written;
    changed = true;
    clearTimeout(timer);
    timer = setTimeout(settle, SETTLE_MS);
  });
  return {
    close() {
      clearTimeout(timer);
      watcher.close();
    }
  };
}
