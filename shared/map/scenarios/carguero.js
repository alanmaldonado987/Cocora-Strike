// shared/map/scenarios/carguero.js
// Escenario «Carguero»: un buque portacontenedores en altamar, con su torre de mando de cuatro pisos y dos pisos bajo
// cubierta (camarotes, cocina, baños y sala de máquinas). El barco y sus choques salen del modelo horneado (ship.js); los
// contenedores, de cargueroStacks.js: pilas de 1, 2 y 3 de nueve marcas que se trepan (physics/vault.js) y se destruyen
// (los de arriba caen: map/containers.js).
//
// Hay pisos por debajo de la cubierta, así que el terreno queda por debajo de todos ellos (map.multiLevel): para la altura del
// suelo se usa getGroundHeightAt, no getTerrainHeightAt. El cliente no dibuja ese terreno (drawGround: false): dibuja el
// barco (shipModel.js) y el mar a seaLevel. Paredes invisibles en todo el borde: nadie se cae.
// La distribución es fija; la semilla solo cambia el botín.
// @ts-check

import { SURFACE, WATER_LEVEL } from '../../config.js';
import { createRNG } from '../../math.js';
import { CARGUERO_MODELS, CONTAINER_FLOOR_Y } from './carguero.data.js';
import { SHIP_DECK, SHIP_FUNNEL } from './barco.data.js';
import { addShip, inHatch, shipGround, shipHalfWidthAt, shipNavRamps } from './ship.js';
import { cargoStacks } from './cargueroStacks.js';
import { createContainers } from '../containers.js';
import {
  scenarioGrids,
  scenarioIndexes,
  addBoundaryWalls,
  lootFromSpots,
  assembleScenario, scenarioStorm
} from './scenarioBase.js';
import { datan2 } from '../../detMath.js';

export { shipHalfWidthAt };

/** Nivel del mar (m): el del agua del valle. */
export const CARGUERO_SEA_Y = WATER_LEVEL;
/** Altura de la cubierta (m): 8,6 m sobre el mar. */
export const CARGUERO_DECK_Y = CARGUERO_SEA_Y + SHIP_DECK;
/** Fondo del mar bajo el barco (m): solo para que el terreno de fuera quede bajo el agua. */
const SEABED_Y = 4;
/** Pisos (m sobre el mar): los dos de bajo cubierta y los cuatro de la torre (el primero, al ras de la cubierta). */
export const SHIP_FLOORS = Object.freeze({ lower: 1.8, upper: 5.4, l2: 12.05, l3: 15.5, bridge: 18.95 });

/** Casco: eslora a lo largo de Z (proa en bowZ, popa en sternZ), manga de 2·halfBeam. */
export const SHIP = Object.freeze({ bowZ: -70, sternZ: 70, halfBeam: 16 });
/** Tramo con pisos bajo cubierta (z); más a proa, el casco es macizo. */
const HOLD_FROM_Z = -42;

const onDeck = (/** @type {number} */ x, /** @type {number} */ z) => Math.abs(x) <= shipHalfWidthAt(z) + 1e-6;

/** Terreno: bajo el piso inferior donde hay bodega, casi al ras de la cubierta en la proa y el fondo del mar fuera. */
const terrainAt = (/** @type {number} */ x, /** @type {number} */ z) =>
  (!onDeck(x, z) ? SEABED_Y : z >= HOLD_FROM_Z ? CARGUERO_SEA_Y + SHIP_FLOORS.lower - 0.1 : CARGUERO_DECK_Y - 0.4);

const BRANDS = Object.freeze(['atsu', 'boru', 'cbfu', 'dptu', 'fvmu', 'glfu', 'hymu', 'ndsu', 'tclu']);
/** Marcas cuyo modelo trae las puertas abiertas. */
const OPEN_BRANDS = Object.freeze(['atsu', 'dptu', 'fvmu']);


/** Las pilas de cargueroStacks.js con la marca de cada contenedor. */
function layoutStacks() {
  /** @type {{ x: number, z: number, models: { model: string, yaw: number, open: boolean }[] }[]} */
  const stacks = [];
  /** @type {{ brand: string, x: number, z: number, tier: number }[]} */
  const placed = [];
  for (const s of cargoStacks()) {
    const models = [];
    for (let tier = 0; tier < s.height; tier++) {
      const open = s.open && tier === 0;
      // La marca menos usada de las que no tiene ningún vecino (al lado, delante, encima o debajo)
      const near = new Set(placed.filter((p) => Math.abs(p.x - s.x) < 5 && Math.abs(p.z - s.z) < 7 && Math.abs(p.tier - tier) < 2).map((p) => p.brand));
      const used = (/** @type {string} */ b) => placed.filter((p) => p.brand === b).length;
      const all = open ? OPEN_BRANDS : BRANDS;
      const free = all.filter((b) => !near.has(b));
      // Sin marca libre (bloque muy denso), que al menos no la tenga el de abajo
      const below = models.length ? models[models.length - 1].model.split('_')[1] : '';
      const list = free.length ? free : all.filter((b) => b !== below);
      const turn = (/** @type {string} */ b) => (BRANDS.indexOf(b) * 4 + placed.length) % 9;
      const brand = [...list].sort((a, b) => used(a) - used(b) || turn(a) - turn(b))[0];
      placed.push({ brand, x: s.x, z: s.z, tier });
      models.push({ model: `cont_${brand}${open ? '_abierto' : ''}`, yaw: s.yaw, open });
    }
    stacks.push({ x: s.x, z: s.z, models });
  }
  return stacks;
}

/**
 * Paredes invisibles del borde: los costados, la popa y la proa en escalones de 1 m que siguen su curva por dentro de la
 * borda. Las escalas que bajan al mar por los costados quedan fuera.
 */
function boundaryWalls() {
  const { bowZ, sternZ, halfBeam: hb } = SHIP;
  const straight = -38;
  const walls = [
    [hb - 0.1, hb + 2, straight, sternZ + 2],
    [-hb - 2, -hb + 0.1, straight, sternZ + 2],
    [14.95, hb + 2, 1.9, 14.1],
    [-hb - 2, -14.95, 1.9, 14.1],
    [-hb - 2, hb + 2, sternZ - 0.15, sternZ + 2],
    [-6, 6, bowZ - 2, bowZ + 1.6]
  ];
  for (let z0 = bowZ; z0 < straight; z0++) {
    const inner = Math.max(0.6, shipHalfWidthAt(z0) - 0.3);
    walls.push([inner, inner + 4, z0, z0 + 1], [-inner - 4, -inner, z0, z0 + 1]);
  }
  return walls;
}

/** Puntos de reaparición: los pasillos de los costados, los de través y la proa, mirando al centro. */
function spawnPoints() {
  const pts = [];
  for (const x of [-13.2, 13.2]) for (const z of [-32, -10, 22, 44]) pts.push([x, z]);
  for (const z of [-16, 6, 28]) for (const x of [-8, 8]) pts.push([x, z]);
  pts.push([-5, -43.4], [5, -43.4], [0, 34], [0, -5]);
  return pts.map(([x, z]) => ({ x, z, yaw: datan2(-x, -z) }));
}

/** Sitio libre para alguien de pie en la cubierta. */
function deckFree(/** @type {any} */ colliders, /** @type {number} */ x, /** @type {number} */ z, r = 0.7) {
  if (!onDeck(x, z) || inHatch(x, z)) return false;
  return !colliders.queryNear(x, z, r).some((/** @type {any} */ c) => {
    if (c.maxY <= CARGUERO_DECK_Y + 0.05 || c.minY >= CARGUERO_DECK_Y + 2) return false;
    if (c.type === 'cylinder') return Math.hypot(x - c.x, z - c.z) < c.r + r;
    return Math.hypot(Math.max(c.minX - x, 0, x - c.maxX), Math.max(c.minZ - z, 0, z - c.maxZ)) < r;
  });
}

/**
 * Puestos de salida de cada bando (teams.js: placeTeamsAtBases): en la proa y frente a la torre, donde no caben las filas de
 * siempre por las escotillas y las máquinas de cubierta. Los más cercanos a la base, primero.
 */
function teamSlots(/** @type {any} */ colliders, /** @type {{ A: any, B: any }} */ bases) {
  const pick = (/** @type {any} */ base, /** @type {number} */ z0, /** @type {number} */ z1, /** @type {number} */ yaw) => {
    const out = [];
    for (let z = z0; z <= z1 + 1e-6; z += 1.8) for (let x = -12.6; x <= 12.7; x += 1.8) if (deckFree(colliders, x, z)) out.push({ x, z, yaw });
    return out.sort((a, b) => Math.hypot(a.x - base.x, a.z - base.z) - Math.hypot(b.x - base.x, b.z - base.z)).slice(0, 20);
  };
  return { A: pick(bases.A, -56, -42.2, 0), B: pick(bases.B, 49, 51, Math.PI) };
}

/** Botín bajo cubierta y en la torre: [x, z, altura del piso sobre el mar]. */
const INDOOR_LOOT = Object.freeze([
  // Piso de arriba: cocina y comedor, baños, camarotes y pasillo
  ...[[-5, 38], [4, 33], [8, 21], [-8, 21], [0, 24], [8, 3], [-8, 3], [6, -9], [-6, -9], [6, -24], [-6, -24], [0, -20]].map(([x, z]) => [x, z, 5.4]),
  // Piso de abajo: camarotes, almacén y pasillo
  ...[[5, 36], [-6, 36], [6, 16], [-6, 16], [6, -6], [-6, -6], [5, -22], [-6, -22], [0, 10], [0, -30]].map(([x, z]) => [x, z, 1.8]),
  // Sala de máquinas, en el piso y en la pasarela
  ...[[0, 48], [-1.5, 64.5], [-13, 47]].map(([x, z]) => [x, z, 1.8]), [0, 56, 5.4], [13, 56, 5.4],
  // Torre
  ...[[0, 55], [6, 56], [-6, 56]].map(([x, z]) => [x, z, 8.6]),
  ...[[0, 56], [6, 62], [-6, 62]].flatMap(([x, z]) => [[x, z, 12.05], [x, z, 15.5]]),
  ...[[5, 57], [-5, 57], [0, 64]].map(([x, z]) => [x, z, 18.95])
]);

/**
 * Genera el escenario (mismas claves que el valle más playBounds, spawnPoints, teamBases, scenarioPieces y `ship`).
 * @param {number} seed solo cambia el botín
 */
export function* generateCargueroSteps(seed) {
  const grids = scenarioGrids(terrainAt, (x, z) => (onDeck(x, z) ? SURFACE.SHIP_DECK : SURFACE.RIVER_BED));
  yield;

  const idx = scenarioIndexes();
  const containers = createContainers(idx, layoutStacks(), CARGUERO_MODELS, CARGUERO_DECK_Y);
  const scenarioPieces = containers.map(({ model, x, z, yaw, y }) => ({ model, x, z, yaw, y }));
  const { doors, windows } = addShip(idx, CARGUERO_SEA_Y);
  addBoundaryWalls(idx, boundaryWalls(), CARGUERO_DECK_Y);
  yield;

  // Botín en la cubierta: pasillos del centro, de los costados y de través, la proa y la popa
  const rng = createRNG(seed * 7 + 709);
  const spots = [];
  for (const x of [-13.2, 13.2]) for (const z of [-34, -22, -8, 8, 20, 34, 46, 58]) spots.push([x, z]);
  for (const z of [-28, -8, 10, 20, 38]) spots.push([0, z]);
  for (const z of [-16, 6, 28]) for (const x of [-5, 5, -11, 11]) spots.push([x, z]);
  spots.push([0, -57], [-6, -43], [6, -43], [-9, 50], [9, 50], [4, 68], [-4, 68]);
  const ground = shipGround(terrainAt, CARGUERO_SEA_Y);
  const lootSpawns = lootFromSpots(spots, rng, (x, z) => ground(x, z, undefined));
  // Dentro de cada contenedor abierto, siempre uno (sobre su piso de madera)
  for (const c of containers) if (c.open) lootSpawns.push({ x: c.x, y: CARGUERO_DECK_Y + CONTAINER_FLOOR_Y, z: c.z, preferredType: null, onFlatStructure: true });
  for (const [x, z, y] of INDOOR_LOOT) if (rng() < 0.8) lootSpawns.push({ x, y: CARGUERO_SEA_Y + y, z, preferredType: null, onFlatStructure: true });

  const map = assembleScenario({ seed, ...grids, getTerrainHeightAt: terrainAt, ...idx, lootSpawns, doors, windows, groundAt: ground });
  const playBounds = { minX: -SHIP.halfBeam, maxX: SHIP.halfBeam, minZ: SHIP.bowZ, maxZ: SHIP.sternZ };
  const teamBases = { A: { x: 4.2, z: -43.4 }, B: { x: 4, z: 50 } };
  return Object.assign(map, {
    playBounds,
    ...scenarioStorm(playBounds),
    // La cámara libre del espectador no se aleja más de esto del centro (spectator.js)
    groundHalf: 100,
    // El cliente no dibuja el terreno: dibuja el barco (shipModel.js) y el mar a seaLevel
    drawGround: false,
    // Se camina a varias alturas: el terreno no es el suelo (getGroundHeightAt)
    multiLevel: true,
    navRamps: shipNavRamps(CARGUERO_SEA_Y),
    // Puertas de 1,3 m y escaleras de 1 m: con las celdas de 40 cm de siempre no pasaban (rust/cocora-bots/src/geometria.rs)
    navAgent: { cellSize: 0.2, cellHeight: 0.1, radius: 0.38 },
    biome: 'ocean',
    seaLevel: CARGUERO_SEA_Y,
    // La baranda ya viene en el modelo del barco (perimeterFence.js)
    fenceStyle: 'none',
    // Nadie se cae del barco: sin el aviso de «te sales del área» (teamHud.js)
    boundsWarning: false,
    ship: { deckY: CARGUERO_DECK_Y, seaY: CARGUERO_SEA_Y, funnel: SHIP_FUNNEL },
    spawnPoints: spawnPoints(),
    teamBases,
    teamSlots: teamSlots(idx.colliders, teamBases),
    scenarioPieces,
    containers,
    containerBaseY: CARGUERO_DECK_Y
  });
}
