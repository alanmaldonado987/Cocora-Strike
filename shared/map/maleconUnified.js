// @ts-check
// shared/map/maleconUnified.js
// Gran Malecón del Río completo: los 3 sectores (Sur, Central y Norte) unidos en un solo mapa a lo largo del río.
//
// Cada sector se genera como siempre (generateMaleconMap, en su propio marco) y se coloca con un corrimiento a lo largo
// del corredor (todos comparten el giro de -45°). Orden a lo largo del río: Central → Norte → Sur. El Sur va reflejado
// a lo largo de la avenida (cx → -cx, el río sigue del mismo lado): su glorieta de la Calle 72 pega con el final del
// Norte y la Aleta del Tiburón queda en el extremo. Cada uno aporta solo su ventana de cx: el Central desde después de
// su glorieta repetida de la Calle 72 hasta su final; el Norte entero; el Sur hasta pasada su glorieta. Uniones:
//   - Central cx 228 ↔ Norte cx -175 (donde terminan y empiezan sus avenidas): avenida y ancho del malecón ya
//     coinciden (42 m).
//   - Norte cx 175 ↔ Sur cx 580: misma altura del eje de la avenida; el malecón del Sur se ensancha en sus últimos
//     30 m (southJointBump) hasta el borde del río del Norte.
// Lo de cada sector (suelo, agua, colisiones, árboles, atracciones) se consulta en su marco: un punto del mapa unido
// pertenece al sector cuya ventana contiene su cx.

import { DEFAULT_MAP_SEED, GRID_SIZE, SURFACE, BLOCK, STORM_PHASES_LONG } from '../config.js';
import { SpatialCollisionIndex, SpatialExclusionGrid } from '../spatial.js';
import { resolveSlidingHorizontal } from '../physics/collision.js';
import { generateMaleconMap } from './maleconMap.js';
import { resetMovingEnvelope } from './maleconMovingColliders.js';
import { MALECON_DATA } from './maleconData.data.js';
import { MALECON_EXTRA_COLLIDERS } from './maleconExtraColliders.data.js';
import { SOUTH_PLAZA, corridorToWorldXZ, sampleRoadProfileCz, southCanalInland, southIndustrialBlocked, southIndustrialColliders, groveTreeRadius, southIndustrialLoot, waterCurrentSpeed } from './maleconSouthLayout.js';
import { SKATEPARK_DECK_Y, skateparkHeightAt, skateparkRaisedCells } from './skatepark.js';

const SQRT1_2 = Math.SQRT1_2;
export const UNIFIED_MALECON_ID = 'malecon_rio';

/**
 * Tramos del mapa unido, en orden a lo largo del río. shift: corrimiento (cx, cz) del marco del sector al marco unido;
 * window: cx del sector que se usa (en su propio marco); mirror: el sector va reflejado a lo largo de la avenida
 * (cx unido = shift - cx). El marco unido queda centrado en el origen.
 */
export const UNIFIED_SEGMENTS = Object.freeze([
  // La avenida del GLB Central termina en cx 228 y la del Norte empieza en -175: ahí se empalman sin hueco
  Object.freeze({ key: 'central', mapId: 'malecon_central', shift: Object.freeze([-654, -40.06]), window: Object.freeze([-45, 228]), mirror: false }),
  Object.freeze({ key: 'north', mapId: 'malecon_norte', shift: Object.freeze([-251, -37.17]), window: Object.freeze([-175, 175]), mirror: false }),
  Object.freeze({ key: 'south', mapId: 'malecon_sur', shift: Object.freeze([504, -34.0]), window: Object.freeze([-334, 580]), mirror: true })
]);

/**
 * Media anchura del cuadrado del mundo. El mapa va girado 45°: para que sus esquinas quepan (extremos del malecón contra
 * el límite del lado ciudad) hacen falta ±872 m; con menos, el cuadrado las corta como una pared invisible.
 */
export const UNIFIED_WORLD_HALF = 880;
/**
 * Límite del lado ciudad (cz del corredor unido): una pared invisible justo detrás de las bodegas del Norte, a lo largo de
 * todo el mapa y alta para los helicópteros. Más allá solo queda el fondo (campo y la ciudad a lo lejos), que no se alcanza.
 */
export const UNIFIED_CITY_LIMIT_CZ = 392;

/**
 * Lado ciudad del Sector Norte en el mapa unido: la urbanización (lotes, comercios, bodegas, calles y parqueaderos) se
 * corre tierra adentro; la franja que queda junto a la avenida es de árboles y arbustos, con la malla que separa el
 * malecón de la urbanización (como en el Sur). cz del corredor del Norte desde el que algo es de la urbanización.
 */
export const NORTH_URBAN = Object.freeze({
  fromCz: 26,
  shift: 322,
  fenceCz: 25.5,
  gates: Object.freeze([-60, 60]),
  gateHalf: 2.5,
  span: Object.freeze([-172, 172]),
  seed: 0x6e6f7274,
  clearing: 20
});
/**
 * Lo mismo en el Sector Central: sus comercios y bodegas al fondo, en la misma franja que las del Norte. La entrada es
 * una vía desde la avenida (UNIFIED_ROAD_LINKS[1]) que pasa por el portón de la malla en cx 100.
 */
export const CENTRAL_URBAN = Object.freeze({
  fromCz: 26,
  shift: 300,
  fenceCz: 25.5,
  gates: Object.freeze([100]),
  gateHalf: 5,
  roadGate: true,
  span: Object.freeze([-45, 228]),
  seed: 0x63656e74,
  clearing: 165
});
/** Urbanización corrida de cada sector del mapa unido (o null). */
export function urbanOf(key) {
  return key === 'north' ? NORTH_URBAN : key === 'central' ? CENTRAL_URBAN : null;
}

/**
 * Las 7 bodegas del Norte (reemplazan los edificios del modelo, en sus mismos lotes y con las mismas calles), de formas
 * y tamaños distintos: rectangulares, en L, en T y en U. Cada forma son naves rectangulares del sistema de bodegas
 * enterables (shared/map/maleconSouthLayout.js) unidas por aberturas a todo lo ancho (passage). Marco del Norte: cx a lo
 * largo de la avenida y off = cz del corredor del Norte (ya corrida tierra adentro).
 */
const NS = NORTH_URBAN.shift;
const nw = (id, label, cx0, cx1, cz0, cz1, h, doors, loot = true) =>
  Object.freeze({ id, label, cx0, cx1, off0: cz0 + NS, off1: cz1 + NS, h, doors: Object.freeze(doors), loot });
const door = (side, at, w, h = 4.8) => ({ side, at, w, h });
const pass = (side, at, w, h) => ({ side, at, w, h, passage: true });
export const NORTH_WAREHOUSES = Object.freeze([
  // N1: en L
  nw('norte_1', 'BODEGA N1', -101, -80, 56, 68, 8, [door('off0', 0.5, 6), pass('off1', 0.238, 9.4, 7.4)]),
  nw('norte_1b', '', -101, -91, 68, 78, 8, [pass('off0', 0.5, 9.4, 7.4), door('cx0', 0.5, 1.6, 2.4)], false),
  // N2: pequeña
  nw('norte_2', 'BODEGA N2', -76, -61, 57, 67, 6, [door('off0', 0.5, 5, 4.2), door('off1', 0.5, 1.6, 2.4)]),
  // N3: grande
  nw('norte_3', 'BODEGA N3', -24, 5, 55, 73, 10, [door('off0', 0.5, 7, 5.5), door('cx1', 0.5, 1.6, 2.4)]),
  // N4: cuadrada chica
  nw('norte_4', 'BODEGA N4', 8, 21, 58, 69, 6.5, [door('off0', 0.5, 4.5, 4.2), door('cx0', 0.5, 1.6, 2.4)]),
  // N5: en T
  nw('norte_5', 'BODEGA N5', 60, 84, 63, 75, 8.5, [door('off0', 0.5, 6), pass('off1', 0.5, 11.4, 7.9)]),
  nw('norte_5b', '', 66, 78, 75, 86, 8.5, [pass('off0', 0.5, 11.4, 7.9), door('off1', 0.5, 1.6, 2.4)], false),
  // N6: larga y angosta
  nw('norte_6', 'BODEGA N6', 87, 110, 64, 78, 7, [door('off0', 0.5, 6), door('cx1', 0.5, 1.6, 2.4)]),
  // N7: en U (patio en medio)
  nw('norte_7', 'BODEGA N7', 136, 164, 56, 62, 7.5, [door('off0', 0.5, 6), pass('off1', 0.143, 7.4, 6.9), pass('off1', 0.857, 7.4, 6.9)]),
  nw('norte_7b', '', 136, 144, 62, 74, 7.5, [pass('off0', 0.5, 7.4, 6.9), door('cx1', 0.5, 1.6, 2.4)], false),
  nw('norte_7c', '', 156, 164, 62, 74, 7.5, [pass('off0', 0.5, 7.4, 6.9), door('cx0', 0.5, 1.6, 2.4)], false)
]);
/** ¿Es uno de los 7 edificios del modelo del Norte (comercios y bodegas) que reemplaza NORTH_WAREHOUSES? */
export function isNorthModelBuilding(sectorKey, name) {
  return sectorKey === 'north' && /destructible_(commercial|warehouse)_/i.test(name || '');
}
/** Perfil plano para el sistema de bodegas en el marco del Norte (off = cz). */
export const NORTH_FLAT_PROFILE = Object.freeze([Object.freeze([-1e4, 0]), Object.freeze([1e4, 0])]);

/**
 * Tramos de vía que faltan entre sectores (marco unido: polilínea [cx, cz], ancho y altura): la vía de servicio del lado
 * ciudad del Central termina en su cx 205 y la del Norte (corrida tierra adentro) empieza en su cx -170.
 */
export const UNIFIED_ROAD_LINKS = Object.freeze([
  Object.freeze({
    // La calle de atrás del Central (corrida) empalma con la del Norte
    points: Object.freeze([[-452, 296.9], [-444, 298], [-434, 305], [-426, 313], [-420, 318.8]]),
    width: 7,
    y: 0.125
  }),
  Object.freeze({
    // Entrada del Central: de la avenida, por el portón de la malla, a su calle de atrás
    points: Object.freeze([[-554, -16], [-554, 60], [-554, 150], [-554, 230], [-554, 297.5]]),
    width: 7,
    y: 0.125
  })
]);

/**
 * Árboles y arbustos de la franja junto a la avenida del Norte (marco del sector Norte, en mundo) y tramos de la malla.
 * Lo mismo para las colisiones y el dibujo.
 */
export function northEdgeLayout() {
  return urbanEdgeLayout(NORTH_URBAN);
}

/** Franja de bosquecitos y malla de una urbanización corrida (marco de su sector). */
export function urbanEdgeLayout(U) {
  // Bosquecitos casi circulares con el borde deformado (no una cuadrícula), algunos con un claro chico, y un claro
  // grande en medio de la franja. Determinista: lo mismo en el servidor y en el cliente.
  let seed = U.seed;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const top = U.fromCz + U.shift - 8;
  const groves = [];
  for (let cx = U.span[0] + 32; cx <= U.span[1] - 12; cx += 52) {
    for (let cz = 52; cz <= top - 18; cz += 54) {
      groves.push({
        cx: cx + (rnd() - 0.5) * 22,
        cz: cz + (rnd() - 0.5) * 20,
        r: 17 + rnd() * 14,
        p1: rnd() * 6.28,
        p2: rnd() * 6.28,
        hole: rnd() < 0.35 ? { a: rnd() * 6.28, d: 0.35 + rnd() * 0.3, r: 4 + rnd() * 4 } : null
      });
    }
  }
  const bigClearing = { cx: U.clearing, cz: (52 + top) / 2, r: 34 };
  const inGrove = (x, z) =>
    groves.some((g) => {
      const dx = x - g.cx;
      const dz = z - g.cz;
      // (fuera de su caja, ni se calcula el borde deformado)
      if (Math.abs(dx) > g.r * 1.4 || Math.abs(dz) > g.r * 1.4) return false;
      const a = Math.atan2(dz, dx);
      const rr = g.r * (1 + 0.22 * Math.sin(3 * a + g.p1) + 0.12 * Math.sin(5 * a + g.p2));
      if (Math.hypot(dx, dz) > rr) return false;
      if (g.hole) {
        const hx = g.cx + Math.cos(g.hole.a) * g.r * g.hole.d;
        const hz = g.cz + Math.sin(g.hole.a) * g.r * g.hole.d;
        if (Math.hypot(x - hx, z - hz) < g.hole.r) return false;
      }
      return true;
    });
  // Cada bosquecito: árboles sueltos al azar dentro de su forma (sin filas), con separación mínima
  const trees = [];
  const placed = [];
  const minGap = 4.2;
  // Rejilla de los ya plantados: cada uno se compara solo con los de las celdas vecinas (antes con todos)
  const grid = new Map();
  const cellKey = (x, z) => `${Math.floor(x / minGap)},${Math.floor(z / minGap)}`;
  const tooClose = (x, z) => {
    const gx = Math.floor(x / minGap);
    const gz = Math.floor(z / minGap);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const cell = grid.get(`${gx + i},${gz + j}`);
        if (cell && cell.some(([px, pz]) => Math.hypot(px - x, pz - z) < minGap)) return true;
      }
    }
    return false;
  };
  for (const g of groves) {
    const want = Math.round((Math.PI * g.r * g.r) / 34);
    for (let k = 0, tries = 0; k < want && tries < want * 12; tries++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * g.r * 1.35;
      const jx = g.cx + Math.cos(a) * d;
      const jz = g.cz + Math.sin(a) * d;
      if (jz < U.fenceCz + 4 || jz > top || jx < U.span[0] + 12 || jx > U.span[1]) continue;
      // pasos peatonales (o la vía de entrada, que va hasta el fondo)
      if (U.gates.some((gt) => Math.abs(jx - gt) < U.gateHalf + 2.5 && (U.roadGate || jz < 80))) continue;
      if (Math.hypot(jx - bigClearing.cx, jz - bigClearing.cz) < bigClearing.r) continue;
      if (!inGrove(jx, jz)) continue;
      if (tooClose(jx, jz)) continue;
      placed.push([jx, jz]);
      const ck = cellKey(jx, jz);
      if (!grid.has(ck)) grid.set(ck, []);
      grid.get(ck).push([jx, jz]);
      k++;
      const [x, z] = c2w(jx, jz);
      const n = placed.length;
      const shrub = n % 3 === 0;
      trees.push({ x, z, scale: shrub ? 1.2 + rnd() * 0.4 : 3.2 + rnd() * 0.8, kind: n % 3 });
    }
  }
  const fence = [];
  const span = 3.2;
  for (let cx = U.span[0]; cx < U.span[1]; cx += span) {
    if (U.gates.some((g) => cx + span > g - U.gateHalf && cx < g + U.gateHalf)) continue;
    const [x0, z0] = c2w(cx, U.fenceCz);
    const [x1, z1] = c2w(cx + span, U.fenceCz);
    fence.push({ x0, z0, x1, z1 });
  }
  return { trees, fence };
}

/** Bordes del mapa unido (corredor): extremos del malecón (cx) y límite del lado ciudad (cz). */
export function unifiedBounds() {
  return {
    cx0: segmentGlobalWindow(UNIFIED_SEGMENTS[0])[0],
    cx1: segmentGlobalWindow(UNIFIED_SEGMENTS[UNIFIED_SEGMENTS.length - 1])[1],
    czCity: UNIFIED_CITY_LIMIT_CZ
  };
}

/**
 * Choques que cierran las vías donde el mapa se acaba (justo antes de la pared invisible): en el extremo del Central un
 * avión de carga caído sobre la avenida y el malecón y carros contra la calle de atrás; en el extremo Sur carros
 * atravesados en las dos salidas a la ciudad, en la vía del río y en el parqueadero. cx, cz del corredor unido; w ancho
 * a tapar (a lo largo de cz).
 */
export const UNIFIED_ROADBLOCKS = Object.freeze([
  Object.freeze({ end: 0, cz: -30, w: 40, kind: 'plane' }),
  Object.freeze({ end: 0, cz: 297, w: 9, kind: 'cars' }),
  Object.freeze({ end: 1, cz: 108.3, w: 9, kind: 'cars' }),
  Object.freeze({ end: 1, cz: -14.7, w: 9, kind: 'cars' }),
  Object.freeze({ end: 1, cz: -81.7, w: 9, kind: 'cars' }),
  Object.freeze({ end: 1, cz: -50, w: 30, kind: 'cars' })
]);
const WRECK_CARS = Object.freeze(['taxi_co', 'spark_gt', 'suzuki_swift', 'tesla_m3', 'hummer', 'taxi_co', 'suzuki_swift']);

/**
 * Huella del avión estrellado a la altura del cuerpo, medida sobre el modelo dibujado (ac130_transport.glb): [dcz, dcx0,
 * dcx1] en metros desde su centro. Si cambia su len, yaw, roll o pitch, hay que volver a medirla.
 */
const PLANE_FOOTPRINT = Object.freeze([
  [-15, 2, 3], [-14, 2, 4], [-13, 2, 4], [-12, 1, 4], [-11, 1, 4], [-10, 1, 4],
  [-9, 1, 3], [-8, 1, 3], [-7, 0, 3], [-6, 0, 3], [-5, 0, 3], [-4, 0, 2],
  [-3, 1, 2], [-2, -9, -3], [-1, -9, 1], [0, -7, 5], [1, -2, 8], [2, 2, 8],
  [3, -2, -2], [4, -2, 0], [5, -2, 1], [6, -3, 0], [7, -3, -2], [8, -3, 0],
  [9, -2, 0]
]);

/**
 * Piezas de los choques (cliente y colisiones): { model, cx, cz, yaw, roll, len, wid, top } en el corredor unido; yaw 0 =
 * el frente del vehículo hacia +cx (a lo largo de la avenida), π/2 hacia +cz (atravesado).
 */
export function roadblockLayout() {
  const B = unifiedBounds();
  let seed = 0x63686f71;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const out = [];
  let k = 0;
  for (const rb of UNIFIED_ROADBLOCKS) {
    const dir = rb.end === 0 ? 1 : -1; // hacia adentro del mapa
    const edge = rb.end === 0 ? B.cx0 : B.cx1;
    if (rb.kind === 'plane') {
      // Fuselaje atravesado (a lo largo de cz), la nariz enterrada hacia el río, un ala sobre la avenida
      out.push({ model: 'ac130', cx: edge + dir * 22, cz: rb.cz, yaw: Math.PI / 2 + 0.22, roll: 0.16, pitch: -0.07, len: 30, wid: 4, top: 6, footprint: PLANE_FOOTPRINT });
      // y dos carros que se estrellaron contra él
      for (const [dz, dx] of [[-6, 9], [5, 8]]) {
        out.push({ model: WRECK_CARS[k++ % WRECK_CARS.length], cx: edge + dir * (22 + dx), cz: rb.cz + 14 + dz, yaw: (rnd() - 0.5) * 1.2, roll: 0, len: 4.4, wid: 1.9, top: 1.6 });
      }
      continue;
    }
    const n = Math.max(2, Math.round(rb.w / 3.4));
    for (let i = 0; i < n; i++) {
      const cz = rb.cz - rb.w / 2 + (rb.w * (i + 0.5)) / n + (rnd() - 0.5) * 0.8;
      const side = i % 3 === 1; // uno de cada tres, volcado de lado
      out.push({
        model: WRECK_CARS[k++ % WRECK_CARS.length],
        cx: edge + dir * (4 + rnd() * 3),
        cz,
        yaw: Math.PI / 2 + (rnd() - 0.5) * 1.1,
        roll: side ? Math.PI / 2 : (rnd() - 0.5) * 0.12,
        len: 4.4,
        wid: 1.9,
        top: side ? 2 : 1.6
      });
    }
  }
  return out;
}

/** Corredor → mundo. */
function c2w(cx, cz) {
  return [(cx - cz) * SQRT1_2, (cx + cz) * SQRT1_2];
}

/** Traslación en mundo de un tramo (su shift en el corredor). */
export function segmentWorldOffset(seg) {
  return c2w(seg.shift[0], seg.shift[1]);
}

/** cx del marco del sector → cx del marco unido. */
export function segmentToGlobalCx(seg, cx) {
  return seg.mirror ? seg.shift[0] - cx : seg.shift[0] + cx;
}

/** cx del marco unido → cx del marco del sector. */
export function segmentToLocalCx(seg, cx) {
  return seg.mirror ? seg.shift[0] - cx : cx - seg.shift[0];
}

/** Ventana del tramo en cx del marco unido. */
export function segmentGlobalWindow(seg) {
  const a = segmentToGlobalCx(seg, seg.window[0]);
  const b = segmentToGlobalCx(seg, seg.window[1]);
  return [Math.min(a, b), Math.max(a, b)];
}

/**
 * Matriz (fila mayor, 4x4) del marco del sector al mundo: traslación y, si va reflejado, (x, z) → (-z, -x), que en el
 * corredor es cx → -cx con cz igual.
 * @returns {number[]}
 */
export function segmentWorldMatrix(seg) {
  const [ox, oz] = segmentWorldOffset(seg);
  return seg.mirror
    ? [0, 0, -1, ox, 0, 1, 0, 0, -1, 0, 0, oz, 0, 0, 0, 1]
    : [1, 0, 0, ox, 0, 1, 0, 0, 0, 0, 1, oz, 0, 0, 0, 1];
}

/** Índice del tramo al que pertenece el cx del marco unido (el más cercano si cae fuera de todos). */
export function segmentIndexAtCx(cx) {
  for (let i = 0; i < UNIFIED_SEGMENTS.length; i++) {
    const [a, b] = segmentGlobalWindow(UNIFIED_SEGMENTS[i]);
    if (cx <= b || i === UNIFIED_SEGMENTS.length - 1) return cx < a && i > 0 ? i - 1 : i;
  }
  return UNIFIED_SEGMENTS.length - 1;
}

/** Pasa una colisión del marco del sector al mundo (las cajas siguen alineadas a los ejes: el reflejo cambia x por z). */
function placeCollider(col, seg) {
  const { ox, oz } = seg;
  if (col.type === 'cylinder') {
    if (seg.mirror) [col.x, col.z] = [ox - col.z, oz - col.x];
    else {
      col.x += ox;
      col.z += oz;
    }
  } else if (seg.mirror) {
    const { minX, maxX, minZ, maxZ } = col;
    col.minX = ox - maxZ;
    col.maxX = ox - minZ;
    col.minZ = oz - maxX;
    col.maxZ = oz - minX;
  } else {
    col.minX += ox;
    col.maxX += ox;
    col.minZ += oz;
    col.maxZ += oz;
  }
}

function colliderCenterCx(col) {
  const x = col.type === 'cylinder' ? col.x : (col.minX + col.maxX) * 0.5;
  const z = col.type === 'cylinder' ? col.z : (col.minZ + col.maxZ) * 0.5;
  return (x + z) * SQRT1_2;
}

/**
 * Genera el Gran Malecón del Río completo (misma interfaz que generateMaleconMap / generateCocoraMap).
 * @param {number} [seed]
 */
export function generateUnifiedMaleconMap(seed = DEFAULT_MAP_SEED) {
  const colliders = new SpatialCollisionIndex();
  const exclusion = new SpatialExclusionGrid();
  const worldHalf = UNIFIED_WORLD_HALF;

  /** @type {any[]} */
  const segs = UNIFIED_SEGMENTS.map((s) => {
    const map = generateMaleconMap(seed, s.mapId);
    const [ox, oz] = segmentWorldOffset(s);
    return { ...s, map, ox, oz, gWindow: segmentGlobalWindow(s) };
  });
  const inWindow = (seg, localCx, margin = 0) => localCx >= seg.window[0] - margin && localCx <= seg.window[1] + margin;
  // Marco del sector ↔ mundo (reflejado: (x, z) → (ox - z, oz - x), que es su propia inversa salvo la traslación)
  const toWorld = (seg, lx, lz) => (seg.mirror ? [seg.ox - lz, seg.oz - lx] : [lx + seg.ox, lz + seg.oz]);
  const toLocal = (seg, wx, wz) => (seg.mirror ? [seg.oz - wz, seg.ox - wx] : [wx - seg.ox, wz - seg.oz]);
  // Rumbo (vehículos): reflejar la dirección (sin h, cos h) → h' = -π/2 - h
  const toWorldHeading = (seg, h) => (seg.mirror ? Number((-Math.PI / 2 - h).toFixed(4)) : h);
  const segAtWorld = (wx, wz) => segs[segmentIndexAtCx((wx + wz) * SQRT1_2)];

  // Norte: la urbanización del lado ciudad se corre tierra adentro (en su propio marco, antes de colocarla)
  const isUrban = (seg, x, z) => {
    const U = urbanOf(seg.key);
    return !!U && (-x + z) * SQRT1_2 > U.fromCz;
  };
  const urbanD = (seg) => {
    const sh = urbanOf(seg.key)?.shift || 0;
    return [-sh * SQRT1_2, sh * SQRT1_2];
  };
  const moveUrban = (seg, p) => {
    if (!isUrban(seg, p.x, p.z)) return p;
    const [dx, dz] = urbanD(seg);
    return { ...p, x: p.x + dx, z: p.z + dz };
  };

  // 1. Colisiones de cada sector, corridas a su lugar (los mismos objetos: el batiente sigue apagando su baranda)
  // Piezas que se mueven con el reloj (maleconMovingColliders.js): se registran con la envolvente de su recorrido y
  // cada tick su sector las pone en el mundo con la misma regla (moverUrban: ¿se corren con la urbanización?)
  const shiftUrban = (seg, col) => {
    const [urbanDx, urbanDz] = urbanD(seg);
    if (col.type === 'cylinder') {
      col.x += urbanDx;
      col.z += urbanDz;
    } else {
      col.minX += urbanDx;
      col.maxX += urbanDx;
      col.minZ += urbanDz;
      col.maxZ += urbanDz;
    }
  };
  for (const seg of segs) {
    for (const col of seg.map.colliders.allColliders) {
      const moving = col.meta?.moving;
      if (moving) resetMovingEnvelope(col);
      if (!inWindow(seg, colliderCenterCx(col), 0.5)) {
        col.enabled = false;
        if (moving) col.meta.dead = true;
        continue;
      }
      const cxz = col.type === 'cylinder' ? [col.x, col.z] : [(col.minX + col.maxX) / 2, (col.minZ + col.maxZ) / 2];
      const urban = isUrban(seg, cxz[0], cxz[1]) && !(col.meta && col.meta.treeId !== undefined);
      if (moving) moving.urban = urban;
      if (urban) shiftUrban(seg, col);
      placeCollider(col, seg);
      colliders.adopt(col);
    }
    seg.map.movingColliders?.setPlacement((col) => {
      if (col.meta.moving.urban) shiftUrban(seg, col);
      placeCollider(col, seg);
    });
    seg.map.updateSouthClock?.(0);
  }
  // Franjas de árboles y mallas del lado ciudad del Norte y del Central
  const northSeg = segs.find((sg) => sg.key === 'north');
  /** @type {Record<string, { trees: any[], fence: any[] }>} */
  const edges = {};
  for (const edgeSeg of segs) {
    const U = urbanOf(edgeSeg.key);
    if (!U) continue;
    const edge = (edges[edgeSeg.key] = urbanEdgeLayout(U));
    for (const t of edge.trees) {
      // Creados en el marco del sector y colocados como los demás
      const c = { type: 'cylinder', x: t.x, z: t.z, r: groveTreeRadius(t.kind, t.scale), minY: 0.08, maxY: 1.9 * t.scale, walkableTop: false, tag: 'malecon_static', enabled: true, meta: null };
      placeCollider(c, edgeSeg);
      colliders.adopt(c);
    }
    for (const fs of edge.fence) {
      const n = Math.max(1, Math.ceil(Math.hypot(fs.x1 - fs.x0, fs.z1 - fs.z0) / 0.7));
      for (let i = 0; i <= n; i++) {
        const x = fs.x0 + ((fs.x1 - fs.x0) * i) / n;
        const z = fs.z0 + ((fs.z1 - fs.z0) * i) / n;
        const c = { type: 'box', minX: x - 0.26, maxX: x + 0.26, minY: 0.08, maxY: 2.05, minZ: z - 0.26, maxZ: z + 0.26, walkableTop: false, tag: 'tall_fence', enabled: true, meta: null }; // (se trepa)
        placeCollider(c, edgeSeg);
        colliders.adopt(c);
      }
    }
  }

  // Bodegas del Norte (enterables, con estanterías y cargas)
  const northWh = { warehouses: NORTH_WAREHOUSES, roads: [], yards: [], piles: [], containers: [] };
  if (northSeg) {
    const ind = southIndustrialColliders(NORTH_FLAT_PROFILE, northWh);
    const put = (c) => {
      placeCollider(c, northSeg);
      colliders.adopt(c);
    };
    const box = (minX, maxX, minY, maxY, minZ, maxZ, walkableTop, tag) => ({ type: 'box', minX, maxX, minY, maxY, minZ, maxZ, walkableTop, tag, enabled: true, meta: null });
    for (const p of ind.posts) put(box(p.x - p.half, p.x + p.half, 0.08, p.top, p.z - p.half, p.z + p.half, false, p.tag));
    for (const b of ind.boxes) put(box(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, b.walkable, 'malecon_static'));
  }

  // Límite del mapa del lado ciudad: postes invisibles encadenados (las cajas de colisión no giran)
  {
    const a = segmentGlobalWindow(UNIFIED_SEGMENTS[0])[0] - 30;
    const b = segmentGlobalWindow(UNIFIED_SEGMENTS[UNIFIED_SEGMENTS.length - 1])[1] + 30;
    for (let cx = a; cx <= b; cx += 1) {
      const [x, z] = c2w(cx, UNIFIED_CITY_LIMIT_CZ);
      colliders.adopt({ type: 'box', minX: x - 0.75, maxX: x + 0.75, minY: -5, maxY: 420, minZ: z - 0.75, maxZ: z + 0.75, walkableTop: false, tag: 'map_limit', enabled: true, meta: null });
    }
  }

  // Paredes invisibles en los dos extremos del malecón (del río hasta el límite del lado ciudad, también en el agua)
  const bounds = unifiedBounds();
  for (const [cx, dir] of [[bounds.cx0, -1], [bounds.cx1, 1]]) {
    for (let cz = -560; cz <= bounds.czCity + 1; cz += 1) {
      const [x, z] = c2w(cx + dir * 1.2, cz);
      colliders.adopt({ type: 'box', minX: x - 0.75, maxX: x + 0.75, minY: -8, maxY: 420, minZ: z - 0.75, maxZ: z + 0.75, walkableTop: false, tag: 'map_limit', enabled: true, meta: null });
    }
  }
  // Choques que tapan las vías en los extremos: postes a lo largo de cada vehículo (el avión, sobre su huella dibujada)
  for (const p of roadblockLayout()) {
    const ax = Math.cos(p.yaw);
    const az = Math.sin(p.yaw);
    const post = (cx, cz, half, top) => {
      const [x, z] = c2w(cx, cz);
      colliders.adopt({ type: 'box', minX: x - half, maxX: x + half, minY: 0, maxY: top, minZ: z - half, maxZ: z + half, walkableTop: false, tag: 'malecon_static', enabled: true, meta: null });
    };
    if (p.footprint) {
      for (const [dz, dx0, dx1] of p.footprint) for (let dx = dx0; dx <= dx1; dx++) post(p.cx + dx, p.cz + dz, 0.45, 2.2);
      continue;
    }
    const n = Math.max(2, Math.ceil(p.len / 0.8));
    for (let i = 0; i <= n; i++) {
      const t = (i / n - 0.5) * (p.len - p.wid * 0.6);
      post(p.cx + ax * t, p.cz + az * t, p.wid * 0.45, p.top);
    }
  }

  // Piezas mudadas a la plaza del Sur (setos de Shakira, cerca de la cancha): su huella del GLB del Central, corrida
  // como la corre el cliente (maleconLoader.js, moveCentralPlazaPieces: solo traslación en el mundo)
  {
    const cSeg = segs.find((sg) => sg.key === 'central');
    const sSeg = segs.find((sg) => sg.key === 'south');
    const extra = MALECON_EXTRA_COLLIDERS.central;
    if (cSeg && sSeg && extra) {
      const prof = MALECON_DATA.sectors.south.roadProfile;
      for (const g of Object.values(extra)) {
        const piece = g.piece && SOUTH_PLAZA.moved.find((p) => p.id === g.piece);
        if (!piece) continue;
        const [fx, fz] = toWorld(cSeg, ...corridorToWorldXZ(piece.from[0], piece.from[1]));
        const [tx, tz] = toWorld(sSeg, ...corridorToWorldXZ(piece.to[0], sampleRoadProfileCz(prof, piece.to[0]) + piece.to[1]));
        for (let i = 0; i + 3 < g.cells.length; i += 4) {
          const [x0, z0] = toWorld(cSeg, g.cells[i], g.cells[i + 1]);
          const x = x0 + tx - fx;
          const z = z0 + tz - fz;
          colliders.adopt({ type: 'box', minX: x - 0.2, maxX: x + 0.2, minY: Math.min(g.cells[i + 2], 0.2) - 0.1, maxY: g.cells[i + 3] - 0.1, minZ: z - 0.2, maxZ: z + 0.2, walkableTop: g.walkable, tag: 'malecon_static', enabled: true, meta: null });
        }
      }
    }
  }

  // Skatepark (plaza del Sur): centro en el corredor unido, el mismo punto donde el cliente pone el modelo
  // (maleconLoader.js, moveCentralPlazaPieces); su x va a lo largo del corredor y su z transversal
  const skPiece = SOUTH_PLAZA.moved.find((p) => p.id === 'skatepark');
  const skSeg = segs.find((sg) => sg.key === 'south');
  let skCx = NaN;
  let skCz = NaN;
  if (skPiece && skSeg) {
    const prof = MALECON_DATA.sectors.south.roadProfile;
    const [lx, lz] = corridorToWorldXZ(skPiece.to[0], sampleRoadProfileCz(prof, skPiece.to[0]) + skPiece.to[1]);
    const [wx, wz] = toWorld(skSeg, lx, lz);
    skCx = (wx + wz) * SQRT1_2;
    skCz = (-wx + wz) * SQRT1_2;
    // Torres de luz de las 4 esquinas (medidas sobre el modelo)
    for (const [lx, lz] of [[-25.08, -17.2], [25.08, -17.2], [-25.08, 17.2], [25.08, 17.2]]) {
      const [x, z] = c2w(skCx + lx, skCz + lz);
      colliders.adopt({ type: 'cylinder', x, z, r: 0.45, minY: SKATEPARK_DECK_Y - 0.1, maxY: SKATEPARK_DECK_Y + 6.8, walkableTop: false, tag: 'malecon_static', enabled: true, meta: null });
    }
    // Barra plana sobre el funbox (medida sobre el modelo): se choca y se puede subir a ella
    for (let lx = 9.75; lx <= 13.25; lx += 0.35) {
      const [x, z] = c2w(skCx + lx, skCz - 2.75);
      colliders.adopt({ type: 'box', minX: x - 0.12, maxX: x + 0.12, minY: SKATEPARK_DECK_Y + 0.9, maxY: SKATEPARK_DECK_Y + 1.46, minZ: z - 0.12, maxZ: z + 0.12, walkableTop: true, tag: 'malecon_static', enabled: true, meta: null });
    }
    // Módulos elevados (funbox, plataformas, bancos): bloques pisables, no un terreno que sube de golpe
    for (const c of skateparkRaisedCells()) {
      const [x, z] = c2w(skCx + c.lx, skCz + c.lz);
      colliders.adopt({ type: 'box', minX: x - 0.26, maxX: x + 0.26, minY: SKATEPARK_DECK_Y - 0.1, maxY: SKATEPARK_DECK_Y + c.top, minZ: z - 0.26, maxZ: z + 0.26, walkableTop: true, tag: 'malecon_static', enabled: true, meta: null });
    }
  }
  /** Piso hundido del skatepark en (wx, wz) (bowl, snake run), o null si ahí no hay hundido. */
  function skateDepthAt(wx, wz) {
    if (!Number.isFinite(skCx)) return null;
    const dcx = (wx + wz) * SQRT1_2 - skCx;
    const dcz = (-wx + wz) * SQRT1_2 - skCz;
    if (Math.abs(dcx) > 26 || Math.abs(dcz) > 18) return null;
    const h = skateparkHeightAt(dcx, dcz);
    if (h === null || h > -0.03) return null;
    return SKATEPARK_DECK_Y + h;
  }

  // Monte por dentro del límite en el Sur (el Norte y el Central tienen ahí sus bodegas y la calle de atrás): bosquecitos
  // de borde irregular, lejos de lo que ya hay (edificios, cercas, árboles), de las vías y del agua
  /** @type {Array<{ x: number, z: number, scale: number, kind: number }>} */
  const innerTrees = [];
  {
    let seed = 0x696e6e72;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const southSeg = segs.find((sg) => sg.key === 'south');
    const [sa, sb] = southSeg ? segmentGlobalWindow(southSeg) : [0, -1];
    const southProfile = southSeg?.map.maleconData.roadProfile;
    const busy = (x, z, r) =>
      colliders.queryNear(x, z, r).some((c) => {
        if (c.enabled === false || c.tag === 'map_limit') return false;
        const px = c.type === 'cylinder' ? c.x : Math.max(c.minX, Math.min(c.maxX, x));
        const pz = c.type === 'cylinder' ? c.z : Math.max(c.minZ, Math.min(c.maxZ, z));
        return Math.hypot(px - x, pz - z) < r;
      });
    const depth = 75;
    // Bosquecitos en el prado vacío entre los caños y el límite (no en la plaza ni en el parque, más al norte)
    const groves = [];
    for (let gx = 230; gx <= sb - 20; gx += 58) {
      for (let gz = 70; gz <= bounds.czCity - 40; gz += 58) {
        if (rnd() < 0.3) continue; // claros grandes
        groves.push({ cx: gx + (rnd() - 0.5) * 30, cz: gz + (rnd() - 0.5) * 30, r: 16 + rnd() * 14, p: rnd() * 6.28 });
      }
    }
    const inGrove = (cx, cz) =>
      groves.some((g) => {
        const a = Math.atan2(cz - g.cz, cx - g.cx);
        return Math.hypot(cx - g.cx, cz - g.cz) < g.r * (1 + 0.24 * Math.sin(3 * a + g.p) + 0.1 * Math.sin(5 * a + g.p * 2));
      });
    const added = [];
    // Tresbolillo (columnas corridas media celda) con desorden: ni cuadrícula ni filas rectas
    let col = 0;
    for (let cx = sa + 4; cx <= sb - 3; cx += 5.6, col++) {
      for (let cz = 30 + (col % 2) * 2.8; cz <= bounds.czCity - 2.5; cz += 5.6) {
        const jx = cx + (rnd() - 0.5) * 4.8;
        const jz = cz + (rnd() - 0.5) * 4.8;
        // franja junto al límite (borde irregular hacia adentro, algunos claros) o un bosquecito del prado
        const edge = depth * (0.55 + 0.3 * Math.sin(jx * 0.031) + 0.15 * Math.sin(jx * 0.11 + 1.7));
        const band = bounds.czCity - jz <= edge && Math.sin(jx * 0.07) * Math.sin(jz * 0.09) <= 0.72;
        if (!band && !inGrove(jx, jz)) continue;
        if (jx > sb - 100 && jz < 135) continue; // vías y parqueadero del extremo Sur
        // ni dentro del parque de diversiones (su piso no tiene colisiones): llega hasta cx ~105 del corredor
        if (jx < 112) continue;
        const [x, z] = c2w(jx, jz);
        if (getTerrainHeightAt(x, z) < -0.2) continue; // caños y río
        // Ni dentro de las bodegas ni en sus patios, vías, montañas de arena, tanques o contenedores
        if (southSeg) {
          const lcx = segmentToLocalCx(southSeg, jx);
          const lcz = jz - southSeg.shift[1];
          const loff = lcz - sampleRoadProfileCz(southProfile, lcx);
          if (southIndustrialBlocked(southProfile, lcx, loff, 3.5)) continue;
          if (southCanalInland(lcx, loff, 2.5)) continue; // ni en el borde de los caños
        }
        if (busy(x, z, 6)) continue;
        if (added.some(([ax, az]) => Math.hypot(ax - x, az - z) < 4)) continue;
        added.push([x, z]);
        const n = added.length;
        // 0-2 árboles de Meshy, 3 arbusto, 4 copa sencilla
        const r = rnd();
        const kind = r < 0.25 ? 3 : r < 0.6 ? 4 : n % 3;
        const t = { x, z, scale: kind === 3 ? 1.1 + rnd() * 0.5 : 3.0 + rnd() * 1.2, kind };
        innerTrees.push(t);
      }
    }
    for (const t of innerTrees) {
      colliders.adopt({ type: 'cylinder', x: t.x, z: t.z, r: t.kind === 3 ? 0.7 : groveTreeRadius(t.kind, t.scale), minY: 0.08, maxY: t.kind === 3 ? 1.4 : 1.9 * t.scale, walkableTop: false, tag: 'malecon_static', enabled: true, meta: null });
    }
  }

  // 2. Árboles destructibles: ids nuevos en el mapa unido; los de fuera de la ventana no existen
  /** @type {any[]} */
  const maleconTrees = [];
  for (const seg of segs) {
    for (const t of seg.map.maleconTrees) {
      const localCx = (t.x + t.z) * SQRT1_2;
      const id = maleconTrees.length;
      const [tx, tz] = toWorld(seg, t.x, t.z);
      const tree = { ...t, id, sector: seg.key, x: tx, z: tz };
      if (!inWindow(seg, localCx, 0)) {
        tree.destroyed = true;
        if (t.collider) t.collider.enabled = false;
      }
      if (tree.collider?.meta) tree.collider.meta.treeId = id;
      maleconTrees.push(tree);
    }
  }

  // 3. Estructuras destructibles (ids ya llevan el sector) y atracciones del Norte
  /** @type {any[]} */
  const maleconDestructibles = [];
  for (const seg of segs) {
    for (const d of seg.map.maleconDestructibles) {
      const localCx = (d.pivot[0] + d.pivot[2]) * SQRT1_2;
      // Norte: los 7 edificios del modelo los reemplazan las bodegas de NORTH_WAREHOUSES
      if (!inWindow(seg, localCx, 2) || isNorthModelBuilding(seg.key, d.name)) {
        for (const c of d.colliders) c.enabled = false;
        continue;
      }
      const size = seg.mirror ? [d.size[2], d.size[1], d.size[0]] : d.size;
      const mp = moveUrban(seg, { x: d.pivot[0], z: d.pivot[2] });
      const [qx, qz] = toWorld(seg, mp.x, mp.z);
      maleconDestructibles.push({ ...d, pivot: [qx, d.pivot[1], qz], size });
    }
  }
  const north = segs.find((s) => s.key === 'north');
  const south = segs.find((s) => s.key === 'south');
  const central = segs.find((s) => s.key === 'central');
  const nf = north?.map.attractions?.ferris;
  const nc = north?.map.attractions?.carousel;
  const placeV3 = (seg, p) => {
    const [x, z] = toWorld(seg, p[0], p[2]);
    return [x, p[1], z];
  };
  const attractions = {
    ferris: nf ? { ...nf, pivotWorld: placeV3(north, nf.pivotWorld) } : null,
    carousel: nc ? { ...nc, centerWorld: placeV3(north, nc.centerWorld) } : null
  };

  // 4. Hitos, botín y vehículos dentro de su ventana
  const pick = (seg, list, shiftObj) =>
    list.filter((p) => inWindow(seg, (p.x + p.z) * SQRT1_2, 0)).map((p) => ({ ...p, ...shiftObj(p) }));
  const landmarks = [];
  const lootSpawns = [];
  const vehicleSpawns = [];
  for (const seg of segs) {
    const sh = (p0) => {
      const p = moveUrban(seg, p0);
      const [x, z] = toWorld(seg, p.x, p.z);
      const out = { x: Number(x.toFixed(2)), z: Number(z.toFixed(2)) };
      if (typeof p.heading === 'number') out.heading = toWorldHeading(seg, p.heading);
      return out;
    };
    landmarks.push(...pick(seg, seg.map.landmarks, sh));
    if (seg.key === 'north') {
      southIndustrialLoot(NORTH_FLAT_PROFILE, NORTH_WAREHOUSES).forEach((p, i) => {
        const [x, z] = toWorld(seg, p.x, p.z);
        lootSpawns.push({ x: Number(x.toFixed(2)), y: 0.32, z: Number(z.toFixed(2)), hint: ['rifle', 'smg', 'shotgun', 'medkit', 'ammo', 'armor'][i % 6], isHighTier: i % 3 === 0 });
      });
    }
    lootSpawns.push(...pick(seg, seg.map.lootSpawns, sh));
    // Reflejar el Sur deja cada carro en su carril pero mirando al revés: en la avenida se da la vuelta (doble sentido a la
    // derecha: del lado del río suben hacia el Central, del lado ciudad bajan hacia el Sur)
    const vs = pick(seg, seg.map.vehicleSpawns, sh);
    if (seg.mirror) {
      for (const v of vs) {
        if (typeof v.heading !== 'number') continue;
        const along = (Math.sin(v.heading) + Math.cos(v.heading)) * SQRT1_2;
        if (Math.abs(along) > 0.9) v.heading = Number((v.heading + Math.PI).toFixed(4));
      }
    }
    vehicleSpawns.push(...vs);
  }
  const cs = central.map.playerSpawn;
  const [psx, psz] = toWorld(central, cs.x, cs.z);
  const playerSpawn = { ...cs, x: psx, z: psz };

  // 5. Suelo, agua y superficie: los del sector del punto, en su marco
  function getTerrainHeightAt(wx, wz) {
    // Skatepark de la plaza del Sur: el bowl y el snake run son hundidos de verdad
    const sk = skateDepthAt(wx, wz);
    if (sk !== null) return sk;
    const seg = segAtWorld(wx, wz);
    const [lx, lz] = toLocal(seg, wx, wz);
    return seg.map.getTerrainHeightAt(lx, lz);
  }
  function isInWater(wx, wy, wz) {
    const seg = segAtWorld(wx, wz);
    const [lx, lz] = toLocal(seg, wx, wz);
    return seg.map.isInWater(lx, wy, lz);
  }
  function getSurfaceAt(wx, wz) {
    const seg = segAtWorld(wx, wz);
    const [lx, lz] = toLocal(seg, wx, wz);
    return seg.map.getSurfaceAt(lx, lz);
  }
  /** Borde del agua (cz del marco unido) en el cx del marco unido. */
  function getRiverEdgeCz(cx) {
    const seg = segs[segmentIndexAtCx(cx)];
    return seg.map.getRiverEdgeCz(segmentToLocalCx(seg, cx)) + seg.shift[1];
  }
  function getGroundHeightAt(wx, wz, refY = null) {
    let bestY = getTerrainHeightAt(wx, wz);
    const near = colliders.queryNear(wx, wz, 0.9);
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      if (c.enabled === false || !c.walkableTop) continue;
      if (wx >= c.minX - 0.12 && wx <= c.maxX + 0.12 && wz >= c.minZ - 0.12 && wz <= c.maxZ + 0.12) {
        if ((refY == null || c.maxY <= refY + 1.05) && c.maxY > bestY) bestY = c.maxY;
      }
    }
    return bestY;
  }
  const getFloorBelowY = (wx, wy, wz) => getGroundHeightAt(wx, wz, wy);
  const getTopSolidY = (wx, wz) => getGroundHeightAt(wx, wz, 260);
  function getSafePromenadeRespawn(wx, wz) {
    const seg = segAtWorld(wx, wz);
    const [lx, lz] = toLocal(seg, wx, wz);
    const r = seg.map.getSafePromenadeRespawn(lx, lz);
    const [rx, rz] = toWorld(seg, r.x, r.z);
    const pushed = resolveSlidingHorizontal({ colliders, worldHalf }, rx, 0.5, rz, 0.55, 1.8);
    return { x: pushed.x, y: 0.5, z: pushed.z };
  }
  function findSafeLootPlacement(wx, wyHint, wz) {
    const pushed = resolveSlidingHorizontal({ colliders, worldHalf }, wx, wyHint, wz, 0.55, 1.0);
    return { x: pushed.x, y: getFloorBelowY(pushed.x, wyHint + 0.9, pushed.z), z: pushed.z, onFlatStructure: true };
  }

  // 6. Rejillas de alturas (minimapa, Rapier) sobre todo el mapa unido
  const V = GRID_SIZE + 1;
  const heightGrid = new Float32Array(V * V);
  const surfaceGrid = new Uint8Array(V * V);
  const step = (worldHalf * 2) / GRID_SIZE;
  for (let vz = 0; vz < V; vz++) {
    const wz = (vz - GRID_SIZE / 2) * step;
    for (let vx = 0; vx < V; vx++) {
      const wx = (vx - GRID_SIZE / 2) * step;
      const idx = vz * V + vx;
      heightGrid[idx] = getTerrainHeightAt(wx, wz);
      surfaceGrid[idx] = getSurfaceAt(wx, wz);
    }
  }

  const waterY = MALECON_DATA.waterY;
  return {
    mapId: UNIFIED_MALECON_ID,
    sectorKey: 'unified',
    worldHalf,
    seed,
    heightGrid,
    surfaceGrid,
    surfaceHeights: { [SURFACE.GRASS]: 0.24, [SURFACE.TOWN_COBBLESTONE]: 0.24, [SURFACE.DIRT_TRAIL]: 0.25, [SURFACE.WATER_BED]: waterY },
    landmarks,
    mountainPeaks: [],
    trailSegments: [],
    riverCrossings: [],
    buildings: [],
    eraStructures: [],
    destructibleHouses: [],
    ruinedHouses: [],
    caves: [],
    bridges: [],
    ruins: [],
    logPiles: [],
    doors: [],
    windows: [],
    interiorItems: {
      tables: [], chairs: [], shelves: [], counters: [], beds: [], rugs: [], paintings: [], lamps: [],
      schoolDesks: [], schoolChalkboards: [], restaurantTables: [], cafeBars: [], shopShelves: [],
      churchPews: [], churchAltars: [], sofas: [], coffeeBags: []
    },
    cocoraMonument: null,
    helicopterWreck: null,
    blastCrater: null,
    props: [],
    lootSpawns,
    wildlifeSpawns: [],
    colliders,
    exclusion,
    waterLevel: waterY,
    riverFlowDir: MALECON_DATA.riverFlowDir || [-SQRT1_2, 0, -SQRT1_2],
    riverCurrentSpeed: 3.5,
    /** Corriente en (wx, wz) → out.x, out.z (m/s): fuerte lejos del malecón, suave en la orilla y en los caños. */
    getWaterFlowAt(wx, wz, out) {
      const cx = (wx + wz) * SQRT1_2;
      const cz = (-wx + wz) * SQRT1_2;
      const d = getRiverEdgeCz(cx) - cz;
      const fd = MALECON_DATA.riverFlowDir || [-SQRT1_2, 0, -SQRT1_2];
      if (d > 0.35) {
        const v = waterCurrentSpeed(d);
        out.x = fd[0] * v;
        out.z = fd[2] * v;
      } else {
        const v = waterCurrentSpeed(NaN);
        out.x = SQRT1_2 * v;
        out.z = -SQRT1_2 * v;
      }
      return out;
    },
    playerSpawn,
    vehicleSpawns,
    getRiverEdgeCz,
    getSafePromenadeRespawn,
    // Fases de la zona para un mapa de este largo (las del Cocora cierran demasiado rápido: config.js)
    stormPhases: STORM_PHASES_LONG,
    // La zona segura arranca por fuera del mapa: centrada en el malecón y con radio hasta pasar sus dos extremos
    stormStart: (() => {
      const a = segmentGlobalWindow(UNIFIED_SEGMENTS[0])[0];
      const b = segmentGlobalWindow(UNIFIED_SEGMENTS[UNIFIED_SEGMENTS.length - 1])[1];
      const [x, z] = c2w((a + b) / 2, 30);
      return { x, z, radius: Math.round((b - a) / 2 + 120) };
    })(),
    /**
     * Centro de la siguiente zona segura: sobre el malecón (a lo largo del río, no encima del agua ni fuera del mapa),
     * a la distancia que permita que el círculo nuevo quepa dentro del mapa.
     */
    clampStormCenter(x, z, radius) {
      const a = segmentGlobalWindow(UNIFIED_SEGMENTS[0])[0];
      const b = segmentGlobalWindow(UNIFIED_SEGMENTS[UNIFIED_SEGMENTS.length - 1])[1];
      let cx = (x + z) * SQRT1_2;
      let cz = (-x + z) * SQRT1_2;
      const m = Math.min(radius, (b - a) / 2 - 1);
      cx = Math.max(a + m, Math.min(b - m, cx));
      cz = Math.max(-40, Math.min(160, cz));
      const [wx, wz] = c2w(cx, cz);
      return { x: wx, z: wz };
    },
    /** Lleva (x, z) de vuelta adentro del límite del lado ciudad (con margen). */
    limitPosition(x, z, margin = 0) {
      const cz = (-x + z) * SQRT1_2;
      const cx = (x + z) * SQRT1_2;
      const ccz = Math.min(cz, bounds.czCity - margin);
      const ccx = Math.max(bounds.cx0 + margin, Math.min(bounds.cx1 - margin, cx));
      if (ccz === cz && ccx === cx) return { x, z };
      const [wx, wz] = c2w(ccx, ccz);
      return { x: wx, z: wz };
    },
    // El cliente arma cada sector en su marco y lo corre a su lugar (maleconLoader.js)
    maleconData: {
      sectorKey: 'unified',
      mapId: UNIFIED_MALECON_ID,
      unified: true,
      // Bordes del mapa y orilla del río en cada extremo (el cliente pone ahí el monte, el campo y los choques)
      boundary: { ...bounds, riverCz: [getRiverEdgeCz(bounds.cx0 + 2), getRiverEdgeCz(bounds.cx1 - 2)], innerTrees },
      worldHalf,
      waterY,
      corridorRotY: MALECON_DATA.corridorRotY,
      segments: segs.map((s) => ({
        key: s.key,
        mapId: s.mapId,
        shift: [...s.shift],
        window: [...s.window],
        mirror: !!s.mirror,
        // Norte: la urbanización corrida tierra adentro, y la franja de árboles y la malla junto a la avenida
        urbanShift: urbanOf(s.key)?.shift || 0,
        urbanFromCz: urbanOf(s.key)?.fromCz || 0,
        edge: edges[s.key] || null,
        offset: [s.ox, s.oz],
        matrix: segmentWorldMatrix(s),
        data: s.map.maleconData
      }))
    },
    maleconDestructibles,
    maleconTrees,
    attractions,
    southContext: south.map.southContext,
    // Caseta del puente levadizo, llevada al marco unido (el reflejo no cambia sus medidas a lo largo de la avenida)
    basculeCabinWorld: (() => {
      const cab = south.map.basculeCabinWorld;
      if (!cab) return null;
      const [x, z] = toWorld(south, cab.x, cab.z);
      return { ...cab, x, z };
    })(),
    /** Reloj de atracciones: mueve el batiente del Sur y las piezas móviles de cada tramo (parque, rueda, carrusel) */
    updateSouthClock(sec) {
      for (const seg of segs) seg.map.updateSouthClock(sec);
    },
    getTerrainHeightAt,
    getGroundHeightAt,
    getTerrainNormalAt: () => ({ x: 0, y: 1, z: 0 }),
    getSlopeAt: () => 0,
    getSurfaceAt,
    getFloorBelowY,
    getTopSolidY,
    isInWater,
    isConcealedInBush: () => false,
    findSafeLootPlacement,
    BLOCK
  };
}

/** Versión generador compatible con generateMapSteps. */
export function* generateUnifiedMaleconMapSteps(seed = DEFAULT_MAP_SEED) {
  yield;
  return generateUnifiedMaleconMap(seed);
}
