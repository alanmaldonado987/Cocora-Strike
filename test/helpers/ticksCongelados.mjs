// test/helpers/ticksCongelados.mjs
// Los world_tick de una partida del Valle con bots, como los mandó el servidor (tools/rust/congelarTicks.mjs): una línea de
// JSON por tick, con las tablas binarias en base64.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export const TICKS_FILE = fileURLToPath(new URL('../fixtures/ticksValle.jsonl.gz', import.meta.url));
/** Las tablas binarias de un world_tick. */
const TABLES = ['pb', 'wb', 'vb', 'db'];

const convert = (msg, change) => Object.fromEntries(Object.entries(msg).map(([k, v]) => [k, TABLES.includes(k) && v ? change(v) : v]));

/** @param {any[]} ticks @returns {string} */
export const packTicks = (ticks) => ticks.map((msg) => `${JSON.stringify(convert(msg, (v) => Buffer.from(v).toString('base64')))}\n`).join('');

/** Las tablas en un ArrayBuffer propio, como llegan al navegador. @returns {any[]} */
export function frozenTicks() {
  const lines = gunzipSync(readFileSync(TICKS_FILE)).toString('utf8').trimEnd().split('\n');
  return lines.map((line) => convert(JSON.parse(line), (v) => Uint8Array.from(Buffer.from(v, 'base64')).buffer));
}
