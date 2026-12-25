// tools/rust/hornearProto.mjs
// Hornea a Rust las columnas de las cuatro tablas binarias del world_tick (shared/snapshotBinary.js, en el orden de
// los campos de shared/snapshotCodec.js), los nombres de esos campos y cada cuánto viaja cada cosa, que usan
// rust/cocora-proto y la sala. Ver docs/MIGRACION_RUST.md.
//
//   node tools/rust/hornearProto.mjs              escribe rust/cocora-proto/src/columnas_datos.rs
//   node tools/rust/hornearProto.mjs --comprobar  no escribe: sale con código 1 si no está al día

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as codec from '../../shared/snapshotCodec.js';
import { TABLAS } from './huellaProto.mjs';

const DESTINO = fileURLToPath(new URL('../../rust/cocora-proto/src/columnas_datos.rs', import.meta.url));

/** @param {import('../../shared/snapshotBinary.js').Column} col */
function columna(col) {
  if (col.type === 'i32') {
    if (!Number.isInteger(col.scale) || col.scale <= 0) throw new Error(`escala no válida: ${col.scale}`);
    return `Columna::I32 { escala: ${col.scale}.0 }`;
  }
  if (col.type === 'prefixed') return `Columna::Prefijo { prefijo: "${col.prefix}" }`;
  const variante = { u8: 'U8', u16: 'U16', str: 'Texto' }[col.type];
  if (!variante) throw new Error(`tipo de columna sin puerto en Rust: ${col.type}`);
  return `Columna::${variante}`;
}

function generar() {
  const partes = [
    `//! Columnas de las tablas del \`world_tick\` horneadas desde \`shared/snapshotBinary.js\`, en el orden de los campos
//! de \`shared/snapshotCodec.js\`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con \`node tools/rust/hornearProto.mjs\` (\`--comprobar\` dice si está
//! al día).

use crate::Columna;
`
  ];
  for (const { nombre, origen, campos, columnas } of TABLAS) {
    partes.push(
      `\n/// \`${origen}\`\npub const ${nombre}: [Columna; ${columnas.length}] = [\n${columnas
        .map((col, i) => `    ${columna(col)}, // ${campos[i]}\n`)
        .join('')}];\n`
    );
  }
  const nombres = (nombre, origen, campos) =>
    partes.push(`\n/// \`${origen}\`\npub const ${nombre}: [&str; ${campos.length}] = [\n${campos.map((k) => `    "${k}",\n`).join('')}];\n`);
  nombres('CAMPOS_CALIENTES', 'PLAYER_HOT_FIELDS', codec.PLAYER_HOT_FIELDS);
  nombres('CAMPOS_FRIOS', 'PLAYER_COLD_FIELDS', codec.PLAYER_COLD_FIELDS);
  nombres('DRONES_CALIENTES', 'DRONE_HOT_FIELDS', codec.DRONE_HOT_FIELDS);
  nombres('DRONES_FRIOS', 'DRONE_COLD_FIELDS', codec.DRONE_COLD_FIELDS);
  nombres('CAMPOS_PRIVADOS', 'PLAYER_PRIVATE_FIELDS', codec.PLAYER_PRIVATE_FIELDS);
  for (const k of ['KEYFRAME_TICKS', 'WILDLIFE_EVERY_TICKS', 'STORM_EVERY_TICKS']) partes.push(`\n/// \`${k}\`\npub const ${k}: u32 = ${codec[k]};\n`);
  return partes.join('');
}

const salida = generar();
if (process.argv.includes('--comprobar')) {
  let actual = '';
  try {
    actual = readFileSync(DESTINO, 'utf8');
  } catch {
    // sin archivo: está desactualizado
  }
  // Con core.autocrlf, Git deja el archivo en CRLF en Windows: se compara el texto, no el fin de línea
  if (actual.replace(/\r\n/g, '\n') !== salida) {
    console.error(`${DESTINO} no está al día: corre node tools/rust/hornearProto.mjs`);
    process.exit(1);
  }
  console.log('columnas_datos.rs al día');
} else {
  writeFileSync(DESTINO, salida);
  console.log(`escrito ${DESTINO}`);
}
