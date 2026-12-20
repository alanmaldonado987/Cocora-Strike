// tools/rust/geometriaUnido.mjs
// Piezas del mapa unido del Gran Malecón (shared/map/maleconUnified.js y skatepark.js) que se calculan sin armar el mapa,
// para comparar con rust/cocora-map/src/malecon/unido/ (docs/MIGRACION_RUST.md, «Fase 1d-2c-1»). vectoresMalecon.mjs
// las escribe en rust/cocora-map/tests/data/malecon_unido_geometria.txt. Una línea por caso, con los números en los
// bits del double; cada lista entera va en una línea `lista <nombre> <largo> <sha de su huella>` y, con --detalle, sus
// hojas van a tests/data/trazas/malecon_unido_geometria.txt.

import { createHash } from 'node:crypto';
import { createRNG } from '../../shared/math.js';
import { MALECON_DATA } from '../../shared/map/maleconData.data.js';
import { southIndustrialColliders, southIndustrialLoot } from '../../shared/map/maleconSouthLayout.js';
import { skateparkHeightAt, skateparkRaisedCells } from '../../shared/map/skatepark.js';
import { SKATEPARK_HEIGHTS } from '../../shared/map/skateparkHeights.data.js';
import {
  CENTRAL_URBAN,
  NORTH_FLAT_PROFILE,
  NORTH_URBAN,
  NORTH_WAREHOUSES,
  UNIFIED_SEGMENTS,
  generateUnifiedMaleconMap,
  isNorthModelBuilding,
  roadblockLayout,
  segmentGlobalWindow,
  segmentIndexAtCx,
  segmentToGlobalCx,
  segmentToLocalCx,
  segmentWorldMatrix,
  segmentWorldOffset,
  unifiedBounds,
  urbanEdgeLayout
} from '../../shared/map/maleconUnified.js';
import { bits, huella, shaLineas } from './huellaValle.mjs';

const b01 = (v) => (v ? '1' : '0');
// Un resultado NaN se escribe siempre como el NaN de la constante: su signo no se ve desde JS y V8 lo cambia según el
// nivel del compilador (Math.min(1, NaN) da fff8… en el intérprete)
const sal = (x) => bits(Number.isNaN(x) ? NaN : x);
const lineaNums = (...xs) => xs.map(bits).join(' ');
const salidas = (...xs) => xs.map(sal).join(' ');

/** Valores de cx fijos: 0, −0, los bordes de cada ventana ±0,5, NaN y ±Infinity. */
function cxFijos() {
  const out = [0, -0, NaN, Infinity, -Infinity];
  for (const s of UNIFIED_SEGMENTS) for (const w of segmentGlobalWindow(s)) out.push(w, w - 0.5, w + 0.5);
  return out;
}

/**
 * Tramos (`segment*`), límites (`unifiedBounds`) y el modelo del Norte (`isNorthModelBuilding`).
 * @returns {string[]}
 */
function casosTramos() {
  const rng = createRNG(20261232);
  const entre = (a, b) => a + rng() * (b - a);
  const fijos = cxFijos();
  const out = [];
  UNIFIED_SEGMENTS.forEach((s, i) => {
    out.push(`tramo ${i} desplazamiento = ${salidas(...segmentWorldOffset(s))}`);
    out.push(`tramo ${i} ventana = ${salidas(...segmentGlobalWindow(s))}`);
    out.push(`tramo ${i} matriz = ${salidas(...segmentWorldMatrix(s))}`);
    for (const [nombre, fn] of [['global', segmentToGlobalCx], ['local', segmentToLocalCx]]) {
      for (let k = 0; k < 200; k++) {
        const cx = k < fijos.length ? fijos[k] : entre(-900, 900);
        out.push(`${nombre} ${i} ${bits(cx)} = ${sal(fn(s, cx))}`);
      }
    }
  });
  for (let k = 0; k < 600; k++) {
    const cx = k < fijos.length ? fijos[k] : entre(-900, 900);
    out.push(`indice ${bits(cx)} = ${segmentIndexAtCx(cx)}`);
  }
  const b = unifiedBounds();
  out.push(`limites = ${salidas(b.cx0, b.cx1, b.czCity)}`);
  // Nombres de los destructibles de los tres sectores y otros hechos a mano (mayúsculas, sin el _ final, en medio)
  const nombres = new Set(Object.values(MALECON_DATA.sectors).flatMap((s) => (s.destructibles || []).map((d) => d.name)));
  for (const n of ['', 'DESTRUCTIBLE_Warehouse_1', 'destructible_warehouse', 'x_destructible_commercial_y', 'Destructible_COMMERCIAL_', 'destructible-warehouse_', 'destructible_ſommercial_']) nombres.add(n);
  for (const nombre of nombres) {
    for (const clave of ['central', 'north', 'south']) out.push(`modelo ${clave} = ${b01(isNorthModelBuilding(clave, nombre))} ${nombre}`);
  }
  return out;
}

/**
 * Zona de tormenta y límite del mapa (`stormStart`, `clampStormCenter`, `limitPosition` del mapa unido de la semilla 7):
 * `tormenta inicio = x z r`, `centro <x> <z> <radio> = x z` y `limite <x> <z> <margen> = x z`.
 * @returns {string[]}
 */
function casosZona() {
  const mapa = generateUnifiedMaleconMap(7);
  const rng = createRNG(20261233);
  const entre = (a, b) => a + rng() * (b - a);
  const raro = () => [NaN, Infinity, -Infinity][Math.floor(rng() * 3)];
  const out = [];
  const s = mapa.stormStart;
  out.push(`tormenta inicio = ${salidas(s.x, s.z, s.radius)}`);
  for (let i = 0; i < 500; i++) {
    const x = rng() < 0.05 ? raro() : entre(-900, 900);
    const z = rng() < 0.05 ? raro() : entre(-900, 900);
    const r = rng() < 0.05 ? raro() : entre(0, 900);
    const c = mapa.clampStormCenter(x, z, r);
    out.push(`centro ${lineaNums(x, z, r)} = ${salidas(c.x, c.z)}`);
  }
  for (let i = 0; i < 500; i++) {
    const x = rng() < 0.05 ? raro() : entre(-900, 900);
    const z = rng() < 0.05 ? raro() : entre(-900, 900);
    const margen = [0, 1.2, 5, 30][i % 4];
    const p = mapa.limitPosition(x, z, margen);
    out.push(`limite ${lineaNums(x, z, margen)} = ${salidas(p.x, p.z)}`);
  }
  return out;
}

/**
 * Piso del skatepark: el SHA de la rejilla decodificada (`skate.alturas <sha>`, int16 little-endian) y
 * `skateparkHeightAt` en 3.000 puntos (`skate <lx> <lz> = <altura|null>`): dentro del skatepark, en los centros y bordes
 * de celda (también fuera de la rejilla), en cada celda sin piso y lejos, más NaN, ±Infinity y −0.
 * @returns {string[]}
 */
function casosSkatepark() {
  const S = SKATEPARK_HEIGHTS;
  const b = Buffer.from(S.b64, 'base64');
  const out = [`skate.alturas ${createHash('sha256').update(b.subarray(0, b.length - (b.length % 2))).digest('hex')}`];
  const rng = createRNG(20261234);
  const entre = (a, c) => a + rng() * (c - a);
  const raros = [0, -0, NaN, Infinity, -Infinity, S.x0, S.z0];
  const pares = [];
  for (const a of raros) for (const c of raros) pares.push([a, c]);
  // Cada celda sin piso (el respaldo busca el piso más cercano en anillos, y en el primero hay empates)
  const h = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 2)));
  h.forEach((v, i) => {
    if (v === -32768) pares.push([S.x0 + (i % S.nx) * S.step, S.z0 + Math.floor(i / S.nx) * S.step]);
  });
  while (pares.length < 3000) {
    const caso = rng();
    if (caso < 0.6) pares.push([entre(-26, 26), entre(-18, 18)]);
    else if (caso < 0.8) {
      const ix = Math.floor(entre(-2, S.nx + 2));
      const iz = Math.floor(entre(-2, S.nz + 2));
      const medio = rng() < 0.5 ? 0.5 : 0;
      pares.push([S.x0 + (ix + medio) * S.step, S.z0 + (iz + medio) * S.step]);
    } else pares.push([entre(-60, 60), entre(-60, 60)]);
  }
  for (const [lx, lz] of pares) {
    const h = skateparkHeightAt(lx, lz);
    out.push(`skate ${bits(lx)} ${bits(lz)} = ${h === null ? 'null' : sal(h)}`);
  }
  return out;
}

/**
 * Las listas enteras, en orden: [nombre, lista].
 * @returns {Array<[string, any[]]>}
 */
function listasUnido() {
  const norte = urbanEdgeLayout(NORTH_URBAN);
  const central = urbanEdgeLayout(CENTRAL_URBAN);
  const bodegasNorte = southIndustrialColliders(NORTH_FLAT_PROFILE, { warehouses: NORTH_WAREHOUSES, roads: [], yards: [], piles: [], containers: [] });
  return [
    ['borde.north.trees', norte.trees],
    ['borde.north.fence', norte.fence],
    ['borde.central.trees', central.trees],
    ['borde.central.fence', central.fence],
    ['choques', roadblockLayout()],
    ['skate.celdas', skateparkRaisedCells()],
    // Bodegas del Norte (en el mapa unido, solo bodegas: sin planta, patios ni contenedores)
    ...Object.entries(bodegasNorte).map(([k, v]) => [`bodegasNorte.${k}`, v]),
    ['bodegasNorte.botin', southIndustrialLoot(NORTH_FLAT_PROFILE, NORTH_WAREHOUSES)]
  ];
}

/**
 * Líneas de malecon_unido_geometria.txt y, para --detalle, las hojas de cada lista.
 * @returns {{ lineas: string[], hojas: string[] }}
 */
export function casosGeometriaUnido() {
  const lineas = [...casosTramos(), ...casosZona(), ...casosSkatepark()];
  const hojas = [];
  for (const [nombre, lista] of listasUnido()) {
    const h = huella(lista, nombre);
    lineas.push(`lista ${nombre} ${lista.length} ${shaLineas(h)}`);
    hojas.push(...h);
  }
  return { lineas, hojas };
}
