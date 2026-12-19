// shared/map/scenarios/puebloAtomico.js
// Escenario «Pueblo atómico» del modo Resurgimiento: un barrio suburbano de los años 50 tipo «Doom Town» hecho con el
// City Kit Suburban de Kenney (CC0; tools/bake_scenarios.mjs -> puebloAtomico.data.js y
// client/assets/models/scenarios/pueblo_atomico/pueblo_atomico.glb).
//
// Va en el mismo marco de 640 × 640 m que el valle (para no tocar lo que asume WORLD_HALF): llanura a PUEBLO_GROUND_Y
// (por encima del río global de shared/math.js, que así nunca aflora), el pueblo en el centro y un área jugable de
// ±PUEBLO_HALF m cerrada por paredes invisibles. La distribución es fija (se aprende como un mapa diseñado); la
// semilla solo cambia el botín.
//
// Pueblo: dos calles este-oeste (z = ±STREET_Z) con una hilera de casas a cada lado, mirando a la calle, y un callejón
// norte-sur en x = 0. Al norte y al sur, las bases de las escuadras (A al norte, B al sur) con cercas y árboles.
// Las casas son sólidas (cobertura, no se entra) y giran solo en pasos de 90° (las cajas de colisión siguen alineadas).
// @ts-check

import { SURFACE } from '../../config.js';
import { createRNG } from '../../math.js';
import { PUEBLO_ATOMICO_MODELS } from './puebloAtomico.data.js';
import { addPropColliders, puebloProps } from './puebloProps.js';
import {
  placeBoxes,
  scenarioGrids,
  scenarioIndexes,
  addPieceColliders,
  addBoundaryWalls,
  squareWalls,
  lootFromSpots,
  assembleScenario, scenarioStorm
} from './scenarioBase.js';
import { datan2 } from '../../detMath.js';

export { placeBoxes };

/** Altura del suelo (m): ≥ WATER_LEVEL + 3 (12,4 + 3,6). */
export const PUEBLO_GROUND_Y = 16;
/** Medio lado del área jugable (m). */
export const PUEBLO_HALF = 80;
/** Medio lado del suelo que se dibuja (m): el área jugable y un llano de arena; ahí empiezan las montañas del paisaje. */
export const PUEBLO_GROUND_HALF = 124;
/** Calles este-oeste (centro en z = ±STREET_Z, ancho STREET_W) y el callejón norte-sur en x = 0. */
const STREET_Z = 24;
const STREET_W = 10;
const LANE_W = 6;
/** Hileras de casas: z del centro de la casa y hacia dónde mira (yaw 0 = puerta hacia +Z, Math.PI = hacia -Z). */
const ROWS = Object.freeze([
  { z: -STREET_Z - 17, yaw: 0 },
  { z: -STREET_Z + 16, yaw: Math.PI },
  { z: STREET_Z - 16, yaw: 0 },
  { z: STREET_Z + 17, yaw: Math.PI }
]);
const SLOT_X = Object.freeze([-60, -36, -12, 12, 36, 60]);
/** Acera a cada lado de las calles y del callejón (m). */
const WALK_W = 2;
const LANE_WALK_W = 1.2;
/** Jardín de cada lote: medio ancho (m) y hasta dónde llega por detrás de las hileras exteriores (|z|). */
const LOT_HALF_W = 10;
const LAWN_BACK_Z = 52;
/**
 * Qué va en cada puesto (hilera × columna): una casa del kit o un patio con cerca. 18 casas y 6 patios, repartidos
 * para que ninguna calle quede sin cobertura.
 */
const LAYOUT = Object.freeze([
  ['building-type-a', 'building-type-h', 'patio', 'building-type-k', 'building-type-c', 'building-type-g'],
  ['building-type-q', 'patio', 'building-type-p', 'building-type-i', 'building-type-l', 'patio'],
  ['patio', 'building-type-o', 'building-type-r', 'building-type-j', 'patio', 'building-type-e'],
  ['building-type-m', 'building-type-u', 'building-type-k', 'patio', 'building-type-s', 'building-type-t']
]);
/** Piezas fijas del pueblo: { model, x, z, yaw } (sin la semilla). */
function layoutPieces() {
  /** @type {{ model: string, x: number, z: number, yaw: number }[]} */
  const pieces = [];
  const add = (model, x, z, yaw = 0) => pieces.push({ model, x, z, yaw });
  ROWS.forEach((row, r) => {
    SLOT_X.forEach((x, c) => {
      const what = LAYOUT[r][c];
      const front = row.yaw === 0 ? 1 : -1; // hacia la calle
      if (what === 'patio') {
        // Patio cercado (abierto hacia la calle) con un árbol y una matera
        add('fence-2x3', x, row.z, row.yaw);
        add('tree-large', x - 3, row.z - front * 1.5);
        add('planter', x + 3, row.z + front * 1.5, row.yaw);
        return;
      }
      add(what, x, row.z, row.yaw);
      const d = PUEBLO_ATOMICO_MODELS[what].dims[2];
      // Camino de la puerta a la calle y entrada de garaje al lado
      add('path-long', x, row.z + front * (d / 2 + 2), row.yaw);
      add('driveway-long', x + 6.5, row.z + front * (d / 2 + 2), row.yaw);
    });
  });
  // Árboles en las aceras (entre puestos), a los dos lados de cada calle
  for (const sz of [-STREET_Z, STREET_Z]) {
    for (const x of [-48, -24, 24, 48]) {
      add('tree-small', x, sz - STREET_W / 2 - 1.5);
      add('tree-small', x + 4, sz + STREET_W / 2 + 1.5);
    }
  }
  // Bases: cercas como parapetos y árboles, abiertas hacia el pueblo
  for (const [bz, yaw] of [[-68, 0], [68, Math.PI]]) {
    add('fence-1x4', -30, bz, yaw);
    add('fence-1x4', 30, bz, yaw);
    add('fence', -10, bz + (yaw === 0 ? 6 : -6), yaw);
    add('fence', 10, bz + (yaw === 0 ? 6 : -6), yaw);
    for (const x of [-56, 56]) add('fence-low', x, bz + (yaw === 0 ? 2 : -2), yaw);
    add('planter', 0, bz + (yaw === 0 ? 10 : -10), yaw);
  }
  // Parapetos en el callejón y en los cruces de calle
  for (const sz of [-STREET_Z, STREET_Z]) {
    add('planter', -6, sz);
    add('planter', 6, sz, Math.PI / 2);
    add('fence', 0, sz + (sz < 0 ? -9 : 9), Math.PI / 2);
  }
  add('planter', 0, 0, Math.PI / 2);
  add('fence', -18, 0, 0);
  add('fence', 18, 0, 0);
  return pieces;
}

/** Puntos de reaparición por el perímetro interior, mirando al centro. */
function spawnRing() {
  const pts = [];
  const yawTo = (x, z) => datan2(-x, -z);
  for (const z of [-48, -16, 16, 48]) for (const x of [-73, 73]) pts.push({ x, z, yaw: yawTo(x, z) });
  for (const x of [-48, -16, 16, 48]) for (const z of [-73, 73]) pts.push({ x, z, yaw: yawTo(x, z) });
  return pts;
}

/** Medidas del suelo para dibujarlo (client/js/world/puebloGround.js): las mismas zonas que surfaceAtWorld. */
export const PUEBLO_GROUND = Object.freeze({
  streetZ: STREET_Z, streetW: STREET_W, laneW: LANE_W, walkW: WALK_W, laneWalkW: LANE_WALK_W,
  slotX: SLOT_X, lotHalfW: LOT_HALF_W, lawnBackZ: LAWN_BACK_Z
});

/** Superficie de una celda: calles, callejón y aceras duras; jardines de césped; el resto, arena. */
function surfaceAtWorld(x, z) {
  for (const sz of [-STREET_Z, STREET_Z]) if (Math.abs(z - sz) <= STREET_W / 2 + WALK_W && Math.abs(x) <= PUEBLO_HALF) return SURFACE.TOWN_COBBLESTONE;
  if (Math.abs(x) <= LANE_W / 2 + LANE_WALK_W && Math.abs(z) <= STREET_Z + STREET_W / 2) return SURFACE.TOWN_COBBLESTONE;
  // Jardines: el lote de cada puesto (casa o patio), de la calle hasta el fondo; entre lotes y fuera, arena
  const inLot = SLOT_X.some((sx) => Math.abs(x - sx) <= LOT_HALF_W);
  const inRowBand = Math.abs(z) <= STREET_Z - STREET_W / 2 || (Math.abs(z) >= STREET_Z + STREET_W / 2 && Math.abs(z) <= LAWN_BACK_Z);
  return inLot && inRowBand ? SURFACE.GRASS_VALLEY : SURFACE.RIVER_SAND;
}

/**
 * Genera el escenario (mismas claves que el valle más playBounds, spawnPoints, teamBases y scenarioPieces).
 * @param {number} seed solo cambia el botín
 */
export function* generatePuebloAtomicoSteps(seed) {
  const grids = scenarioGrids(() => PUEBLO_GROUND_Y, surfaceAtWorld);
  yield;

  const idx = scenarioIndexes();
  const scenarioPieces = layoutPieces();
  const ground = () => PUEBLO_GROUND_Y;
  addPieceColliders(idx, scenarioPieces, PUEBLO_ATOMICO_MODELS, ground, (m) => m.startsWith('building-type-'), 'Pueblo atómico');
  // Patios, aceras, vehículos quietos y torres (puebloProps.js)
  const lots = ROWS.flatMap((row, r) => SLOT_X.map((x, c) => ({ x, z: row.z, front: row.yaw === 0 ? 1 : -1, what: LAYOUT[r][c] })));
  const props = puebloProps({
    patios: lots.filter((l) => l.what === 'patio'),
    houses: lots.filter((l) => l.what !== 'patio'),
    streetZ: STREET_Z,
    walkOut: STREET_W / 2 + WALK_W
  });
  addPropColliders(idx, props, PUEBLO_GROUND_Y);
  const H = PUEBLO_HALF;
  addBoundaryWalls(idx, squareWalls(H), PUEBLO_GROUND_Y);
  yield;

  // Botín: lugares fijos (porches, patios, calles y bases) y la semilla elige cuáles y los corre un poco
  const rng = createRNG(seed * 7 + 501);
  const spots = [];
  ROWS.forEach((row, r) => {
    const front = row.yaw === 0 ? 1 : -1;
    SLOT_X.forEach((x, c) => {
      const what = LAYOUT[r][c];
      const d = what === 'patio' ? 8 : PUEBLO_ATOMICO_MODELS[what].dims[2];
      spots.push([x - 3, row.z + front * (d / 2 + 1.2)], [x + 3, row.z + front * (d / 2 + 4)]);
    });
  });
  for (const sz of [-STREET_Z, STREET_Z]) for (const x of [-54, -30, -18, 18, 30, 54]) spots.push([x, sz + (rng() - 0.5) * 4]);
  for (const bz of [-62, 62]) for (const x of [-20, 0, 20]) spots.push([x, bz]);
  for (const z of [-12, 12]) spots.push([0, z]);
  const lootSpawns = lootFromSpots(spots, rng, ground);

  const map = assembleScenario({ seed, ...grids, getTerrainHeightAt: ground, ...idx, lootSpawns });
  const playBounds = { minX: -H, maxX: H, minZ: -H, maxZ: H };
  return Object.assign(map, {
    playBounds,
    ...scenarioStorm(playBounds),
    groundHalf: PUEBLO_GROUND_HALF,
    // El suelo lo dibuja puebloGround.js (zonas con borde limpio), no el terreno del valle
    drawGround: false,
    groundStyle: 'pueblo',
    // Paisaje, cielo y niebla del cliente (horizonLandscape.js, mapAtmosphere.js): pueblo en el desierto
    biome: 'desert',
    spawnPoints: spawnRing(),
    teamBases: { A: { x: 0, z: -66 }, B: { x: 0, z: 66 } },
    scenarioPieces,
    scenarioProps: props
  });
}
