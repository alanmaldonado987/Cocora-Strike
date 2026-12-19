// tools/rust/vectoresValle.mjs
// Vectores y hashes del Valle del Cocora para comprobar que rust/cocora-map da exactamente lo mismo que shared/, bit a
// bit (docs/MIGRACION_RUST.md, «Fase 1b»).
//
//   node tools/rust/vectoresValle.mjs rio      cauce del río (getWaterChannelAt, getWaterProfileAt) → tests/data/rio.txt
//   node tools/rust/vectoresValle.mjs terreno  hashes de buildTerrain por semilla y consultas de suelo → tests/data/terreno.txt
//                                              (con --mallas, además las alturas crudas en tests/data/mallas/, fuera de git)
//   node tools/rust/vectoresValle.mjs nivelar  secuencias de levelRectPlatform sobre buildTerrain(202699) → tests/data/nivelar.txt
//
// Cada número va como los 64 bits del double en hexadecimal; los booleanos, como 0 o 1.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRNG, getRiverCenterWorldX, getWaterChannelAt, getWaterProfileAt } from '../../shared/math.js';
import { buildTerrain, createGroundQueries } from '../../shared/map/terrain.js';
import { buildStructuresSteps } from '../../shared/map/buildings.js';

const DATOS = fileURLToPath(new URL('../../rust/cocora-map/tests/data/', import.meta.url));
const ENCABEZADO = `# node ${process.version} v8 ${process.versions.v8} ${process.platform} ${process.arch}`;

const view = new DataView(new ArrayBuffer(8));
/** @param {number} x */
const bits = (x) => {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, '0');
};
/** @param {boolean} b */
const flag = (b) => (b ? '1' : '0');
/** Double siguiente (dir = 1) o anterior (dir = -1) a x, para x finito distinto de 0. @param {number} x @param {1|-1} dir */
function ulp(x, dir) {
  view.setFloat64(0, x);
  const b = view.getBigUint64(0);
  view.setBigUint64(0, (x > 0) === (dir > 0) ? b + 1n : b - 1n);
  return view.getFloat64(0);
}
/** x y sus vecinos a ±1 ULP @param {number} x */
const conVecinos = (x) => [ulp(x, -1), x, ulp(x, 1)];

/** @param {string} nombre @param {string[]} lineas */
function escribir(nombre, lineas) {
  writeFileSync(DATOS + nombre, [ENCABEZADO, ...lineas, ''].join('\n'));
  console.log(`${nombre}: ${lineas.length} líneas`);
}

function rio() {
  const rng = createRNG(20261219);
  const uniforme = (a, b) => a + (b - a) * rng();
  const zs = [];
  for (let i = 0; i <= 2640; i++) zs.push(-330 + i * 0.25);
  // Límites de tramo del cauce (mouthStartZ, centerZ, endZ, endZ + 6) y del angostamiento de z = 56
  for (const z of [194, 252, 296, 302, 56 - 24, 56 - 5, 56 + 5, 56 + 24, 56, 0.1, -0.1]) zs.push(...conVecinos(z));
  const lineas = [];
  for (const wz of zs) {
    const c = getWaterChannelAt(wz);
    lineas.push(`canal ${bits(wz)} ${bits(c.centerX)} ${bits(c.halfWidth)} ${bits(c.lagoonFactor)} ${flag(c.active)}`);
  }
  const pares = [];
  for (let i = 0; i < 4000; i++) pares.push([uniforme(-330, 330), uniforme(-330, 330)]);
  for (let i = 0; i < 500; i++) {
    const wz = uniforme(-330, 330);
    pares.push([getRiverCenterWorldX(wz) + uniforme(-40, 40), wz]);
  }
  for (const z of [194, 252, 296, 302, 56]) pares.push([getRiverCenterWorldX(z), z]);
  for (const [wx, wz] of pares) {
    const p = getWaterProfileAt(wx, wz);
    lineas.push(
      `perfil ${bits(wx)} ${bits(wz)} ${bits(p.centerX)} ${bits(p.halfWidth)} ${bits(p.lagoonFactor)} ` +
        `${flag(p.active)} ${bits(p.distCenter)} ${bits(p.distFromEdge)}`
    );
  }
  escribir('rio.txt', lineas);
}

/** SHA-256 de los bytes de un arreglo tipado (little-endian en x86 y ARM) @param {ArrayBufferView} a */
const sha = (a) => createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex');

const SEMILLAS = [0, 7, 12345, 202699, 4294967295];

function terreno() {
  const lineas = [];
  const mallas = process.argv.includes('--mallas');
  if (mallas) mkdirSync(DATOS + 'mallas', { recursive: true });
  for (const seed of SEMILLAS) {
    const ctx = buildTerrain(seed);
    lineas.push(`malla ${seed} ${sha(ctx.heightGrid)} ${sha(ctx.surfaceGrid)}`);
    if (mallas) writeFileSync(`${DATOS}mallas/${seed}.f32`, ctx.heightGrid);
  }

  // Consultas sobre el mapa por defecto. createGroundQueries solo necesita edificios y puentes para getGroundHeightAt,
  // que no se porta aquí: normal, pendiente y superficie leen solo la malla.
  const ctx = buildTerrain(202699);
  const q = createGroundQueries({ ...ctx, buildings: [], evaluateBridgeHeight: () => null });
  const rng = createRNG(20261220);
  const uniforme = (a, b) => a + (b - a) * rng();
  const puntos = [];
  for (let i = 0; i < 3000; i++) puntos.push([uniforme(-330, 330), uniforme(-330, 330)]);
  const g = (i) => (i - 160) * 2; // vértice de la malla → mundo
  const bordes = [0, 1, 160, 319, 320];
  for (const gx of bordes) for (const gz of bordes) puntos.push([g(gx), g(gz)]);
  // Sobre la diagonal de las celdas (tx + tz = 1) y muy cerca de ella
  for (let i = 0; i < 300; i++) {
    const gx = Math.floor(uniforme(0, 320));
    const gz = Math.floor(uniforme(0, 320));
    const t = rng();
    puntos.push([g(gx + t), g(gz + 1 - t)]);
    puntos.push([g(gx + t), ulp(g(gz + 1 - t), 1)]);
  }
  for (const v of [-400, -320, 320, 400]) {
    for (const w of [-400, -320, 0, 320, 400]) puntos.push([v, w], [w, v]);
  }
  for (const [wx, wz] of puntos) {
    const n = q.getTerrainNormalAt(wx, wz);
    const e = `${bits(wx)} ${bits(wz)}`;
    lineas.push(`altura ${e} ${bits(ctx.getTerrainHeightAt(wx, wz))}`);
    lineas.push(`normal ${e} ${bits(n.x)} ${bits(n.y)} ${bits(n.z)}`);
    lineas.push(`pendiente ${e} ${bits(q.getSlopeAt(wx, wz))}`);
    lineas.push(`superficie ${e} ${q.getSurfaceAt(wx, wz)}`);
  }
  escribir('terreno.txt', lineas);
}

/**
 * Llamadas reales a levelRectPlatform del mapa 202699 (buildings.js, eraStructures.js, destructibleHouses.js), con los
 * valores por defecto ya puestos. Corre buildStructuresSteps sobre un contexto cuyo levelRectPlatform anota y delega.
 */
function llamadasReales() {
  const ctx = { seed: 202699, ...buildTerrain(202699) };
  const original = ctx.levelRectPlatform;
  const llamadas = [];
  ctx.levelRectPlatform = (cx, cz, halfW, halfD, targetY, blendMargin = 5.0, raiseOnly = false, surfOverride = null) => {
    llamadas.push([cx, cz, halfW, halfD, targetY, blendMargin, raiseOnly, surfOverride]);
    return original(cx, cz, halfW, halfD, targetY, blendMargin, raiseOnly, surfOverride);
  };
  const it = buildStructuresSteps(ctx);
  while (!it.next().done);
  return llamadas;
}

function nivelar() {
  const base = buildTerrain(202699);
  const h = base.getTerrainHeightAt;
  const orilla = getWaterProfileAt(0, 0);
  const xOrilla = orilla.centerX + orilla.halfWidth + 3;
  /** @type {Record<string, any[][]>} cx, cz, halfW, halfD, targetY, blendMargin, raiseOnly, surfOverride */
  const secuencias = {
    sola: [[56, 4, 40, 40, 21.5, 10, false, 7]],
    solapadas: [
      [0, -150, 10, 8, 25, 5, false, null],
      [6, -146, 10, 8, 18, 5, false, 3],
      [-4, -152, 6, 6, 30, 4, false, null]
    ],
    // Ladera del Cerro Morrogacho: la meseta queda entre el terreno más alto y el más bajo
    solo_subir: [
      [-60, -230, 12, 12, h(-60, -230), 6, true, null],
      [-130, -215, 8, 8, h(-130, -215) - 5, 6, true, 4],
      [-75, -280, 8, 8, h(-75, -280) + 5, 6, true, null]
    ],
    junto_al_agua: [[xOrilla, 0, 6, 6, 15, 5, false, 8]],
    borde: [
      [318, 318, 4, 4, 40, 5, false, null],
      [-318, -318, 4, 4, 40, 5, false, 9],
      [318, -318, 6, 2, 35, 8, true, null],
      [-320, 100, 3, 3, 30, 5, false, null]
    ],
    acumulada: llamadasReales()
  };
  const lineas = [];
  for (const [nombre, llamadas] of Object.entries(secuencias)) {
    const ctx = buildTerrain(202699);
    for (const a of llamadas) {
      ctx.levelRectPlatform(...a);
      const nums = a.slice(0, 6).map(bits).join(' ');
      lineas.push(`llamada ${nombre} ${nums} ${flag(a[6])} ${a[7] === null ? -1 : a[7]}`);
    }
    lineas.push(`secuencia ${nombre} ${sha(ctx.heightGrid)} ${sha(ctx.surfaceGrid)}`);
  }
  escribir('nivelar.txt', lineas);
}

const MODOS = { rio, terreno, nivelar };
const pedidos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!pedidos.length || pedidos.some((m) => !(m in MODOS))) {
  console.error(`uso: node tools/rust/vectoresValle.mjs ${Object.keys(MODOS).join('|')} [...]`);
  process.exit(2);
}
for (const m of pedidos) MODOS[/** @type {keyof typeof MODOS} */ (m)]();
