// shared/map/scenarios/carguero.js
// Escenario «Carguero» del modo Resurgimiento: un buque portacontenedores en altamar. Pilas de contenedores del City
// Kit Industrial de Kenney (CC0; tools/bake_scenarios.mjs -> carguero.data.js y
// client/assets/models/scenarios/carguero/carguero.glb) sobre la cubierta, con pasillos a lo largo (los costados y el
// centro) y de través (entre bodegas); el puente de mando en popa y la proa afilada.
//
// El terreno del mapa ES la cubierta: a CARGUERO_DECK_Y dentro del contorno del casco y en el fondo del mar fuera, así
// la reaparición, el botín, la línea de vista y la navegación de los bots funcionan sin nada especial. El cliente no
// dibuja ese terreno (drawGround: false): dibuja el casco, la cubierta y el puente desde `ship` (shipHull.js), el mar
// a seaLevel y una baranda en el contorno (perimeterFence.js). Paredes invisibles en todo el borde: nadie se cae.
// La distribución es fija; la semilla solo cambia el botín.
// @ts-check

import { SURFACE, WATER_LEVEL } from '../../config.js';
import { createRNG } from '../../math.js';
import { CARGUERO_MODELS } from './carguero.data.js';
import {
  scenarioGrids,
  scenarioIndexes,
  addPieceColliders,
  addBoundaryWalls,
  lootFromSpots,
  assembleScenario
} from './scenarioBase.js';

/** Nivel del mar (m): el del agua del valle. */
export const CARGUERO_SEA_Y = WATER_LEVEL;
/** Altura de la cubierta (m): 8,6 m de francobordo. */
export const CARGUERO_DECK_Y = 21;
/** Fondo del mar bajo el barco (m): solo para que el terreno de fuera quede bajo el agua. */
const SEABED_Y = 4;

/**
 * Casco: eslora a lo largo de Z (proa en bowZ, popa en sternZ), manga de 2·halfBeam; la proa se afila desde bowStartZ
 * hasta una punta de 2·bowTipHalf de ancho.
 */
export const SHIP = Object.freeze({ bowZ: -70, sternZ: 70, halfBeam: 16, bowStartZ: -44, bowTipHalf: 3 });

/** Medio ancho de la cubierta a la altura z (0 fuera de la eslora). */
export function shipHalfWidthAt(z) {
  if (z < SHIP.bowZ || z > SHIP.sternZ) return 0;
  if (z >= SHIP.bowStartZ) return SHIP.halfBeam;
  const t = (z - SHIP.bowZ) / (SHIP.bowStartZ - SHIP.bowZ);
  return SHIP.bowTipHalf + (SHIP.halfBeam - SHIP.bowTipHalf) * Math.pow(t, 0.6);
}

const onDeck = (x, z) => Math.abs(x) <= shipHalfWidthAt(z) + 1e-6;

/** Superestructura (puente de mando) en popa: un bloque macizo; deja pasillos por los costados. */
const SUPERSTRUCTURE = Object.freeze({ minX: -11, maxX: 11, minZ: 50, maxZ: 64, height: 15 });

/** Contenedores en bodegas: columnas (x del centro, de dentro hacia fuera, por banda) y bodegas (z de inicio). */
const COL_X = Object.freeze([3.9, 6.6, 9.3, 12.0]);
const BAY_Z = Object.freeze([-36, -17, 2, 21]);
/** Separación (m) entre los centros de las dos filas de una bodega. */
const ROW_DZ = 5.9;
/**
 * Pilas por bodega y banda (0 = hueco, 1 o 2 contenedores): dos filas de cuatro columnas, de dentro hacia fuera.
 * Pensadas para que cada bodega tenga paredes altas, cobertura baja y huecos por donde cruzar.
 */
const STACKS = Object.freeze([
  { port: [[1, 2, 2, 0], [0, 2, 1, 1]], stbd: [[2, 1, 0, 1], [2, 2, 0, 0]] },
  { port: [[0, 1, 2, 2], [1, 1, 2, 0]], stbd: [[1, 0, 2, 2], [2, 0, 1, 2]] },
  { port: [[2, 0, 1, 2], [2, 1, 0, 2]], stbd: [[0, 2, 2, 1], [1, 2, 1, 0]] },
  { port: [[1, 2, 0, 1], [0, 2, 2, 1]], stbd: [[2, 1, 1, 0], [2, 0, 2, 2]] }
]);
const CONTAINER_H = CARGUERO_MODELS['shipping-container-a'].dims[1];
const COLORS = Object.freeze(['shipping-container-a', 'shipping-container-b', 'shipping-container-c']);

/** Piezas fijas: contenedores en las bodegas, algunos sueltos en proa y frente al puente. */
function layoutPieces() {
  /** @type {{ model: string, x: number, z: number, yaw: number, y: number }[]} */
  const pieces = [];
  let n = 0;
  const container = (x, z, yaw, tier) => {
    const color = (((n++ * 7 + Math.round(x * 3) + Math.round(z)) % 3) + 3) % 3;
    pieces.push({ model: COLORS[color], x, z, yaw, y: CARGUERO_DECK_Y + tier * CONTAINER_H });
  };
  BAY_Z.forEach((z0, b) => {
    for (const [side, sign] of /** @type {['port' | 'stbd', number][]} */ ([['port', -1], ['stbd', 1]])) {
      STACKS[b][side].forEach((row, r) => {
        row.forEach((h, c) => {
          for (let tier = 0; tier < h; tier++) container(sign * COL_X[c], z0 + 2.9 + r * ROW_DZ, 0, tier);
        });
      });
    }
  });
  // Proa: dos de través detrás de la base A; frente al puente, dos de través a los lados de la base B
  for (const x of [-6, 6]) container(x, -52, Math.PI / 2, 0);
  container(6, -52, Math.PI / 2, 1);
  for (const x of [-8.5, 8.5]) container(x, 45, Math.PI / 2, 0);
  return pieces;
}

/**
 * Paredes invisibles del borde: los costados, la popa y la proa en escalones de 2 m que siguen su curva por dentro
 * (así nadie pisa las celdas del borde, donde el terreno baja de la cubierta al mar).
 */
function boundaryWalls() {
  const { bowZ, sternZ, halfBeam: hb, bowStartZ } = SHIP;
  const walls = [
    [hb, hb + 2, bowStartZ, sternZ + 2],
    [-hb - 2, -hb, bowStartZ, sternZ + 2],
    [-hb - 2, hb + 2, sternZ, sternZ + 2],
    [-6, 6, bowZ - 2, bowZ + 2]
  ];
  for (let z0 = bowZ; z0 < bowStartZ; z0 += 2) {
    const inner = Math.max(0.6, shipHalfWidthAt(z0) - 2);
    walls.push([inner, inner + 4, z0, z0 + 2], [-inner - 4, -inner, z0, z0 + 2]);
  }
  return walls;
}

/** Contorno del casco (para el cliente: casco, cubierta y baranda), de popa a babor y vuelta por proa. */
function hullOutline() {
  /** @type {number[][]} */
  const pts = [[SHIP.halfBeam, SHIP.sternZ], [SHIP.halfBeam, SHIP.bowStartZ]];
  for (let z = SHIP.bowStartZ - 2; z > SHIP.bowZ; z -= 2) pts.push([shipHalfWidthAt(z), z]);
  pts.push([SHIP.bowTipHalf, SHIP.bowZ], [-SHIP.bowTipHalf, SHIP.bowZ]);
  for (let z = SHIP.bowZ + 2; z < SHIP.bowStartZ; z += 2) pts.push([-shipHalfWidthAt(z), z]);
  pts.push([-SHIP.halfBeam, SHIP.bowStartZ], [-SHIP.halfBeam, SHIP.sternZ]);
  return pts;
}

/** Puntos de reaparición: pasillos de los costados, pasillos de través y junto a las bases, mirando al centro. */
function spawnPoints() {
  const pts = [];
  for (const x of [-14.4, 14.4]) for (const z of [-30, -10, 10, 30]) pts.push([x, z]);
  for (const z of [-20.65, -1.65, 17.35]) for (const x of [-8, 8]) pts.push([x, z]);
  pts.push([-10, -42], [10, -42], [-12.5, 40], [12.5, 40]);
  return pts.map(([x, z]) => ({ x, z, yaw: Math.atan2(-x, -z) }));
}

/**
 * Genera el escenario (mismas claves que el valle más playBounds, spawnPoints, teamBases, scenarioPieces y `ship`).
 * @param {number} seed solo cambia el botín
 */
export function* generateCargueroSteps(seed) {
  const heightAt = (x, z) => (onDeck(x, z) ? CARGUERO_DECK_Y : SEABED_Y);
  const grids = scenarioGrids(heightAt, (x, z) => (onDeck(x, z) ? SURFACE.SHIP_DECK : SURFACE.RIVER_BED));
  yield;

  const idx = scenarioIndexes();
  const scenarioPieces = layoutPieces();
  addPieceColliders(idx, scenarioPieces, CARGUERO_MODELS, () => CARGUERO_DECK_Y, () => true, 'Carguero');
  const s = SUPERSTRUCTURE;
  idx.colliders.addBox(s.minX, s.maxX, CARGUERO_DECK_Y - 1, CARGUERO_DECK_Y + s.height, s.minZ, s.maxZ, true, 'scenario_house', { model: 'superstructure' });
  addBoundaryWalls(idx, boundaryWalls(), CARGUERO_DECK_Y);
  yield;

  // Botín: pasillos de los costados y del centro, de través, bases y proa
  const rng = createRNG(seed * 7 + 709);
  const spots = [];
  for (const x of [-14.6, 14.6]) for (const z of [-38, -24, -6, 12, 28, 46, 58]) spots.push([x, z]);
  for (const z of [-30, -12, 8, 26]) spots.push([0, z]);
  for (const z of [-20.65, -1.65, 17.35]) for (const x of [-4, 4, -11, 11]) spots.push([x, z]);
  spots.push([0, -60], [-3, -46], [3, -46], [0, 40], [-4, 47], [4, 47]);
  const lootSpawns = lootFromSpots(spots, rng, heightAt);

  const map = assembleScenario({ seed, ...grids, getTerrainHeightAt: heightAt, ...idx, lootSpawns });
  const outline = hullOutline();
  return Object.assign(map, {
    playBounds: { minX: -SHIP.halfBeam, maxX: SHIP.halfBeam, minZ: SHIP.bowZ, maxZ: SHIP.sternZ },
    // La cámara libre del espectador no se aleja más de esto del centro (spectator.js)
    groundHalf: 100,
    // El cliente no dibuja el terreno: dibuja el barco (shipHull.js) y el mar a seaLevel
    drawGround: false,
    biome: 'ocean',
    seaLevel: CARGUERO_SEA_Y,
    // Baranda de barco por el borde del casco (perimeterFence.js)
    boundaryOutline: outline,
    fenceStyle: 'rail',
    // Nadie se cae del barco: sin el aviso de «te sales del área» (teamHud.js)
    boundsWarning: false,
    ship: {
      outline,
      deckY: CARGUERO_DECK_Y,
      seaY: CARGUERO_SEA_Y,
      superstructure: [{ ...SUPERSTRUCTURE }]
    },
    spawnPoints: spawnPoints(),
    teamBases: { A: { x: 0, z: -40 }, B: { x: 0, z: 40 } },
    scenarioPieces
  });
}
