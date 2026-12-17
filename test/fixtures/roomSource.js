// Código fuente de la lógica de la sala, para las guardas de test/roomRandom.test.js y test/roomClock.test.js
import { readFileSync, readdirSync } from 'node:fs';

/** Texto de un archivo sin comentarios (// y /* *\/). */
export function codeOnly(path) {
  return readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** Archivos de la lógica de la sala. */
export function roomFiles() {
  const dir = new URL('../../server/room/', import.meta.url);
  return [
    new URL('../../server/gameRoom.js', import.meta.url),
    ...readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => new URL(f, dir))
  ];
}
