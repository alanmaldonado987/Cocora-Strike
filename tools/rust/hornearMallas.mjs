// tools/rust/hornearMallas.mjs
// Hornea para Rust las mallas de colisión de las edificaciones del Valle y del campo de pruebas: las mismas que arma
// initPhysicsEngine (shared/physics/rapierWorld.js) al leer los .glb, ya normalizadas y simplificadas. Las usa
// rust/cocora-rayos para que un disparo dé en el mismo triángulo que en Node.
//
//   node tools/rust/hornearMallas.mjs              escribe rust/cocora-rayos/datos/edificaciones.bin
//   node tools/rust/hornearMallas.mjs --comprobar  no escribe: sale con código 1 si no está al día
//
// Formato (little-endian): cabecera `CCMALLA1`, cuántas mallas (u32) y, por malla: largo de la clave (u32), clave en
// UTF-8, vértices (u32), triángulos (u32), posiciones (f32 × 3 por vértice) e índices (u32 × 3 por triángulo).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MAP_SEED, FLAT_TEST_MAP_SEED } from '../../shared/config.js';
import { generateMap } from '../../shared/map/mapRegistry.js';
import { getEraCollisionMesh, initPhysicsEngine } from '../../shared/physics/rapierWorld.js';

const MODELOS = new URL('../../client/assets/models/', import.meta.url);
const DESTINO = fileURLToPath(new URL('../../rust/cocora-rayos/datos/edificaciones.bin', import.meta.url));

/** @param {number} n */
function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
}

/** Los bytes de un arreglo con tipo (los equipos donde corre esto son little-endian). @param {ArrayBufferView} a */
const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

async function generar() {
  await initPhysicsEngine({ loadAsset: (rel) => readFile(new URL(rel, MODELOS)) });
  // Las edificaciones del Valle son las mismas con cualquier semilla: solo cambia dónde quedan. El campo de pruebas las
  // exhibe todas.
  const mapas = [DEFAULT_MAP_SEED, FLAT_TEST_MAP_SEED].map((seed) => /** @type {any} */ (generateMap(seed, 'cocora')));
  const claves = [...new Set(mapas.flatMap((map) => map.eraStructures.map((/** @type {{ key: string }} */ e) => e.key)))].sort();
  const partes = [Buffer.from('CCMALLA1', 'latin1'), u32(claves.length)];
  for (const clave of claves) {
    const malla = getEraCollisionMesh(clave);
    if (!malla) throw new Error(`sin malla de colisión para ${clave}: falta su .glb`);
    const nombre = Buffer.from(clave, 'utf8');
    partes.push(u32(nombre.length), nombre, u32(malla.positions.length / 3), u32(malla.indices.length / 3));
    partes.push(bytes(malla.positions), bytes(malla.indices));
    console.log(`${clave}: ${malla.positions.length / 3} vértices, ${malla.indices.length / 3} triángulos`);
  }
  return Buffer.concat(partes);
}

const nuevo = await generar();
if (process.argv.includes('--comprobar')) {
  let actual = Buffer.alloc(0);
  try {
    actual = readFileSync(DESTINO);
  } catch {
    // no existe: no está al día
  }
  if (!actual.equals(nuevo)) {
    console.error('edificaciones.bin no está al día: corre node tools/rust/hornearMallas.mjs');
    process.exit(1);
  }
  console.log('edificaciones.bin está al día');
} else {
  mkdirSync(dirname(DESTINO), { recursive: true });
  writeFileSync(DESTINO, nuevo);
  console.log(`edificaciones.bin: ${(nuevo.length / 1e6).toFixed(2)} MB`);
}
