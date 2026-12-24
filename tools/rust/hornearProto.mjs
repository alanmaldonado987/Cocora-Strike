// tools/rust/hornearProto.mjs
// Hornea a Rust las columnas de las cuatro tablas binarias del world_tick (shared/snapshotBinary.js, en el orden de
// los campos de shared/snapshotCodec.js), que lee rust/cocora-proto. Ver docs/MIGRACION_RUST.md.
//
//   node tools/rust/hornearProto.mjs              escribe rust/cocora-proto/src/columnas_datos.rs
//   node tools/rust/hornearProto.mjs --comprobar  no escribe: sale con código 1 si no está al día

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TABLAS } from './huellaProto.mjs';

const DESTINO = fileURLToPath(new URL('../../rust/cocora-proto/src/columnas_datos.rs', import.meta.url));

/** @param {import('../../shared/snapshotBinary.js').Column} col */
function columna(col) {
  if (col.type === 'i32') {
    if (!Number.isInteger(col.scale) || col.scale <= 0) throw new Error(`escala no válida: ${col.scale}`);
    return `Columna::I32 { escala: ${col.scale}.0 }`;
  }
  const variante = { u8: 'U8', u16: 'U16', str: 'Texto', prefixed: 'Prefijo' }[col.type];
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
