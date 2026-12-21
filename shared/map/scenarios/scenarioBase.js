// shared/map/scenarios/scenarioBase.js
// Lo común a los escenarios pequeños del modo Resurgimiento (docs/ESCENARIOS.md): las rejillas de altura y superficie
// en el marco de 640 m del valle, las colisiones de las piezas horneadas (tools/bake_scenarios.mjs), las paredes y el
// techo invisibles del borde, el botín en lugares fijos y el armado final con la misma forma de objeto que el valle
// (createGroundQueries + assembleMap). Cada escenario (puebloAtomico.js, carguero.js) solo pone su distribución.
// @ts-check

import { CELL_SIZE, GRID_SIZE, WORLD_HALF } from '../../config.js';
import { SpatialCollisionIndex, SpatialExclusionGrid } from '../../spatial.js';
import { createGroundQueries } from '../terrain.js';
import { assembleMap } from '../../mapGen.js';
import { quarterTurnRect } from '../../physics/collisionProxy.js';

/** Altura de las paredes invisibles del borde (m sobre el suelo). */
export const WALL_H = 40;

/** Listas de props del valle (vacías en un escenario: el cliente y el servidor las recorren sin comprobar si existen). */
const PROP_KEYS = Object.freeze([
  'waxPalms', 'cloudTrees', 'stealthBushes', 'coffeeBushes', 'ferns', 'tallGrass', 'boulders', 'riverCobbles',
  'riverFoam', 'stoneWalls', 'coffeeSacks', 'barrels', 'woodenCarts', 'fences', 'fallenLogs', 'parkBenchesRustic',
  'parkBenchesModern', 'equestrianTrails', 'mossyPaths', 'stoneSteps', 'streetlightsMountain', 'streetlightsTwin',
  'streetlightsLantern', 'jungleTrees', 'junglePalms', 'guadua', 'plantains'
]);

/**
 * Cajas del modelo giradas yaw (múltiplo de 90°) y llevadas a (x, z).
 * @param {number[][]} boxes [x0, y0, z0, x1, y1, z1]
 */
export function placeBoxes(boxes, x, z, yaw) {
  return boxes.map(([x0, y0, z0, x1, y1, z1]) => {
    const [minX, maxX, minZ, maxZ] = quarterTurnRect(yaw, x0, x1, z0, z1); // mismo giro que las edificaciones del valle
    return [x + minX, y0, z + minZ, x + maxX, y1, z + maxZ];
  });
}

/**
 * Rejillas de altura y superficie de todo el marco (una muestra por vértice).
 * @param {(x: number, z: number) => number} heightAt
 * @param {(x: number, z: number) => number} surfaceAt
 */
export function scenarioGrids(heightAt, surfaceAt) {
  const V = GRID_SIZE + 1;
  const heightGrid = new Float32Array(V * V);
  const surfaceGrid = new Uint8Array(V * V);
  for (let gz = 0; gz < V; gz++) {
    for (let gx = 0; gx < V; gx++) {
      const x = gx * CELL_SIZE - WORLD_HALF;
      const z = gz * CELL_SIZE - WORLD_HALF;
      heightGrid[gz * V + gx] = heightAt(x, z);
      surfaceGrid[gz * V + gx] = surfaceAt(x, z);
    }
  }
  return { V, heightGrid, surfaceGrid, surfaceHeights: new Uint8Array(GRID_SIZE * GRID_SIZE) };
}

/** Índices vacíos de colisión, exclusión y arbustos. */
export function scenarioIndexes() {
  return { colliders: new SpatialCollisionIndex(10), exclusion: new SpatialExclusionGrid(8), stealthBushGrid: new SpatialExclusionGrid(6) };
}

/**
 * Colisiones de las piezas: las cajas de su modelo (girado y en su sitio), apoyadas en piece.y o en el suelo.
 * @param {{ colliders: any, exclusion: any }} idx
 * @param {{ model: string, x: number, z: number, yaw: number, y?: number }[]} pieces
 * @param {Record<string, { dims: number[], boxes: number[][] }>} models
 * @param {(x: number, z: number) => number} groundAt
 * @param {(model: string) => boolean} isSolid las grandes (casas, contenedores): tag 'scenario_house', se ven en el
 *   minimapa y no usan la rejilla fina; el resto, 'scenario_prop'
 * @param {string} name del escenario (para el error si falta un modelo)
 */
export function addPieceColliders(idx, pieces, models, groundAt, isSolid, name) {
  for (const p of pieces) {
    const m = models[p.model];
    if (!m) throw new Error(`${name}: falta el modelo ${p.model} (npm run escenarios)`);
    const base = p.y ?? groundAt(p.x, p.z);
    const solid = isSolid(p.model);
    for (const [x0, y0, z0, x1, y1, z1] of placeBoxes(m.boxes, p.x, p.z, p.yaw)) {
      idx.colliders.addBox(x0, x1, base + y0, base + y1, z0, z1, true, solid ? 'scenario_house' : 'scenario_prop', { model: p.model }, !solid);
    }
    idx.exclusion.register(p.x, p.z, Math.max(m.dims[0], m.dims[2]) * 0.5);
  }
}

/**
 * Paredes invisibles del borde (cajas [minX, maxX, minZ, maxZ], de floorY - 5 a floorY + WALL_H) y un techo sobre todo
 * su rectángulo: nada (a pie, granadas, cohetes) sale del área de juego.
 * @param {{ colliders: any }} idx
 * @param {number[][]} walls
 * @param {number} floorY
 */
export function addBoundaryWalls(idx, walls, floorY) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x0, x1, z0, z1] of walls) {
    idx.colliders.addBox(x0, x1, floorY - 5, floorY + WALL_H, z0, z1, false, 'bounds');
    minX = Math.min(minX, x0); maxX = Math.max(maxX, x1); minZ = Math.min(minZ, z0); maxZ = Math.max(maxZ, z1);
  }
  idx.colliders.addBox(minX, maxX, floorY + WALL_H, floorY + WALL_H + 2, minZ, maxZ, false, 'bounds');
}

/** Las 4 paredes de un área cuadrada de medio lado `half` (2 m de grueso, por fuera). */
export function squareWalls(half) {
  const H = half;
  return [[-H - 2, -H, -H - 2, H + 2], [H, H + 2, -H - 2, H + 2], [-H - 2, H + 2, -H - 2, -H], [-H - 2, H + 2, H, H + 2]];
}

/**
 * Zona de un escenario en Battle Royale: arranca por fuera de su área y se cierra en cuatro fases cortas, con el centro
 * siempre dentro de ella.
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} b área jugable (simétrica respecto al centro)
 */
export function scenarioStorm(b) {
  const radius = Math.ceil(Math.hypot(b.maxX, b.maxZ)) + 6;
  const phase = (waitSec, shrinkSec, k, dps) => ({ waitSec, shrinkSec, targetRadius: Math.round(radius * k), dps });
  return {
    stormStart: { x: 0, z: 0, radius },
    stormPhases: [phase(60, 30, 0.62, 1), phase(30, 25, 0.36, 3), phase(20, 20, 0.16, 6), phase(15, 15, 0, 10)],
    /** @param {number} x @param {number} z */
    clampStormCenter(x, z) {
      return { x: Math.max(b.minX * 0.6, Math.min(b.maxX * 0.6, x)), z: Math.max(b.minZ * 0.6, Math.min(b.maxZ * 0.6, z)) };
    }
  };
}

/**
 * Botín: de cada lugar fijo, la semilla elige si va (72 %) y lo corre un poco.
 * @param {number[][]} spots [x, z]
 * @param {() => number} rng
 * @param {(x: number, z: number) => number} groundAt
 */
export function lootFromSpots(spots, rng, groundAt) {
  const out = [];
  for (const [sx, sz] of spots) {
    if (rng() > 0.72) continue;
    const x = sx + (rng() - 0.5) * 1.6;
    const z = sz + (rng() - 0.5) * 1.6;
    out.push({ x, y: groundAt(x, z), z, preferredType: null, onFlatStructure: false });
  }
  return out;
}

/**
 * El mapa armado con la misma forma que el valle (sin nada del valle: ni río, ni edificaciones, ni props).
 * @param {{ seed: number, V: number, heightGrid: Float32Array, surfaceGrid: Uint8Array, surfaceHeights: Uint8Array,
 *   getTerrainHeightAt: (x: number, z: number) => number, colliders: any, exclusion: any, stealthBushGrid: any,
 *   lootSpawns: any[], doors?: any[], windows?: any[], groundAt?: (x: number, z: number, refY?: number) => number }} parts
 *   groundAt: altura del suelo de un mapa con pisos bajo la cubierta (ship.js); sin ella, el terreno
 */
export function assembleScenario(parts) {
  const ctx = {
    ...parts,
    evaluateBridgeHeight: () => null,
    landmarks: [],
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
    doors: parts.doors || [],
    windows: parts.windows || [],
    interiorItems: [],
    cocoraMonument: null,
    helicopterWreck: null,
    christmasTree: null,
    blastCrater: null,
    props: Object.fromEntries(PROP_KEYS.map((k) => [k, []])),
    wildlifeSpawns: []
  };
  Object.assign(ctx, createGroundQueries(ctx));
  if (parts.groundAt) /** @type {any} */ (ctx).getGroundHeightAt = parts.groundAt;
  return assembleMap(ctx);
}
