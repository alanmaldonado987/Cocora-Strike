// tools/rust/vectoresProto.mjs
// Vectores del lector de las tablas del world_tick (rust/cocora-proto): Node escribe lo esperado en
// rust/cocora-proto/tests/data/tablas.txt y `cargo test -p cocora-proto` lo compara.
//
//   node tools/rust/vectoresProto.mjs
//
// Cada línea: `<tabla> <bytes en hexadecimal> <bits de cada f64, separados por comas>`.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TABLAS, flatFromJs, mensajesProto } from './huellaProto.mjs';
import { bits } from './huellaValle.mjs';

const DATOS = fileURLToPath(new URL('../../rust/cocora-proto/tests/data/', import.meta.url));
/** 4 grupos de jugadores × 50 = 200 ticks. */
const TICKS_POR_GRUPO = 50;
const SEMILLA = 7;
/** NaN de la constante de Rust (`f64::NAN`): el signo de un NaN no se ve desde JS. */
const bitsDe = (x) => (Number.isNaN(x) ? '7ff8000000000000' : bits(x));

const mensajes = mensajesProto(SEMILLA, TICKS_POR_GRUPO);
const lineas = mensajes.map(({ tableId, data }) => {
  const plano = flatFromJs(tableId, data);
  return `${tableId} ${Buffer.from(data).toString('hex')} ${plano.map(bitsDe).join(',')}`;
});

// Si el generador cambia, que no se pierdan sin aviso los casos que los vectores deben cubrir
const escapes = mensajes.flatMap(({ escapes: e }) => e);
const columnaDe = ([t, , c]) => TABLAS[t].columnas[c];
const mascaras = mensajes.filter((m) => m.tableId === 0).flatMap(({ data }) => {
  const plano = flatFromJs(0, data);
  const out = [];
  for (let i = 1; i < plano.length; ) {
    const mask = plano[i + 1];
    out.push(mask);
    i += 2 + mask.toString(2).replaceAll('0', '').length; // una celda por bit encendido
  }
  return out;
});
const completa = 2 ** TABLAS[0].columnas.length - 1;
const casos = {
  null: escapes.some((e) => e[3] === null),
  'decimales de más': escapes.some((e) => columnaDe(e).type === 'i32' && typeof e[3] === 'number' && String(e[3]).includes('0000')),
  '255 en u8': escapes.some((e) => columnaDe(e).type === 'u8' && e[3] === 255),
  '65535 en u16': escapes.some((e) => columnaDe(e).type === 'u16' && e[3] === 65535),
  'más de 255 textos': escapes.some((e) => columnaDe(e).type === 'str' && typeof e[3] === 'string'),
  'tabla vacía': mensajes.some(({ data }) => data.byteLength === 2),
  'máscara completa': mascaras.includes(completa),
  'máscara parcial': mascaras.some((m) => m > 0 && m < completa)
};
for (const [caso, hay] of Object.entries(casos)) if (!hay) throw new Error(`los vectores no cubren: ${caso}`);

mkdirSync(DATOS, { recursive: true });
const texto = lineas.join('\n') + '\n';
writeFileSync(`${DATOS}tablas.txt`, texto);
const porTabla = TABLAS.map(({ nombre }, id) => `${nombre} ${lineas.filter((l) => l.startsWith(`${id} `)).length}`);
console.log(`tablas.txt: ${lineas.length} líneas (${porTabla.join(', ')}), ${(texto.length / 1048576).toFixed(2)} MB`);
