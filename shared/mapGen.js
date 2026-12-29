// shared/mapGen.js
// Mundo Low-Poly Orgánico de Colombia en Escala Métrica Real (1 unidad = 1.00 metro, Jugador = 1.80m)
// Mapa de 640 x 640 metros con:
// - Nivelación exacta de terrazas para casas (cero huecos, puertas a ras de suelo + cimientos de piedra hasta la pendiente)
// - 4 Puentes elevados sobre las orillas reales (Math.max(izq, der) + 1.2m) con rampas continuas en getGroundHeightAt
// - Arquitectura expandida con edificios de 1, 2 y 3 niveles + azoteas, escaleras interiores transitables, casas destruidas y ruinas
// - 3 Montañas escarpadas con senderos y 3 Cuevas rocosas explorables (techo alto sin colisión forzada + loot de alto nivel)
// - Distribución 100% orgánica y aleatoria de vegetación (sin cuadrículas), avión a ~198m (~10s de caída libre) y Oso de Anteojos letal
//
// Orquestador: el orden de las secciones (y por tanto la secuencia del RNG) es exactamente el original.
//   shared/map/terrain.js    buildTerrain + createGroundQueries
//   shared/map/buildings.js  buildStructures
//   shared/map/props.js      buildProps
//   shared/map/pois.data.js  coordenadas de POIs (datos fuera del código)
// @ts-check

import {
  BLOCK,
  DEFAULT_MAP_SEED,
  FLAT_TEST_MAP_SEED,
  WATER_LEVEL
} from './config.js';
import {
  getWaterProfileAt,
  gridToWorldX,
  gridToWorldZ
} from './math.js';
import {
  resolveSlidingHorizontal
} from './physics/collision.js';
import { buildTerrainSteps, createGroundQueries } from './map/terrain.js';
import { buildStructuresSteps } from './map/buildings.js';
import { buildProps } from './map/props.js';
import { buildFlatTestMapSteps } from './map/flatMap.js';

/**
 * Genera de forma determinista el Valle del Cocora completo (misma semilla => mismo mapa en cliente y servidor).
 * @param {number} [seed] semilla del mapa
 */
export function generateCocoraMap(seed = DEFAULT_MAP_SEED) {
  const it = generateCocoraMapSteps(seed);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/**
 * Generación del mapa por pasos (generador): el cliente cede el hilo entre pasos al armar el mapa en la sala o al
 * cargar. Mismo resultado que generateCocoraMap.
 * @param {number} [seed]
 */
export function* generateCocoraMapSteps(seed = DEFAULT_MAP_SEED) {
  /** @type {any} */
  let ctx;
  if (seed === FLAT_TEST_MAP_SEED) {
    // Campo de pruebas (shared/map/flatMap.js): plano, sin río ni vegetación, con sus zonas fijas
    ctx = { seed, ...(yield* buildFlatTestMapSteps(seed)) };
    Object.assign(ctx, createGroundQueries(ctx));
    return assembleMap(ctx);
  }
  ctx = { seed, ...(yield* buildTerrainSteps(seed)) };
  yield;
  Object.assign(ctx, yield* buildStructuresSteps(ctx));
  yield;
  Object.assign(ctx, createGroundQueries(ctx));
  yield;
  Object.assign(ctx, buildProps(ctx));
  return assembleMap(ctx);
}

/**
 * Objeto del mapa a partir del estado de la generación: datos más las consultas de suelo, agua, botín y colisión
 * que no dependen del valle (también lo usan los escenarios de shared/map/scenarios/).
 * @param {any} ctx
 */
export function assembleMap(ctx) {
  /** 'flat' solo en el campo de pruebas: sin agua, y el cliente no dibuja el río ni el pasto. */
  const kind = ctx.kind === 'flat' ? 'flat' : null;
  const {
    blastCrater,
    bridges,
    buildings,
    eraStructures,
    destructibleHouses,
    caves,
    christmasTree,
    cocoraMonument,
    colliders,
    doors,
    exclusion,
    getGroundHeightAt,
    getSlopeAt,
    getSurfaceAt,
    getTerrainHeightAt,
    getTerrainNormalAt,
    heightGrid,
    helicopterWreck,
    interiorItems,
    landmarks,
    logPiles,
    lootSpawns,
    mountainPeaks,
    props,
    riverCrossings,
    ruinedHouses,
    ruins,
    stealthBushGrid,
    surfaceGrid,
    surfaceHeights,
    trailSegments,
    wildlifeSpawns,
    windows,
    seed
  } = ctx;

  function getFloorBelowY(wx, wy, wz) {
    let bestY = getGroundHeightAt(wx, wz, wy);
    const near = colliders.queryNear(wx, wz, 0.9);
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      if (c.enabled === false || !c.walkableTop) continue;
      if (wx >= c.minX - 0.12 && wx <= c.maxX + 0.12 && wz >= c.minZ - 0.12 && wz <= c.maxZ + 0.12) {
        if (c.maxY <= wy + 1.05 && c.maxY > bestY) {
          bestY = c.maxY;
        }
      }
    }
    return bestY;
  }

  function getTopSolidY(wx, wz) {
    return getFloorBelowY(wx, 260, wz);
  }

  function isInWater(wx, wy, wz) {
    if (kind === 'flat' || wy > WATER_LEVEL + 0.3) return false;
    const wp = getWaterProfileAt(wx, wz);
    return wp.active && wp.distFromEdge < -0.12;
  }

  function isConcealedInBush(wx, wz) {
    return !stealthBushGrid.canPlace(wx, wz, 0.15);
  }

  function findSafeLootPlacement(wx, wyHint, wz) {
    const pushed = resolveSlidingHorizontal({ colliders }, wx, wyHint, wz, 0.55, 1.0);
    const surfY = getFloorBelowY(pushed.x, wyHint + 0.9, pushed.z);
    return {
      x: pushed.x,
      y: surfY,
      z: pushed.z,
      onFlatStructure: surfY > getTerrainHeightAt(pushed.x, pushed.z) + 0.03
    };
  }

  return {
    seed,
    // Solo el campo de pruebas lleva kind (el Valle queda idéntico a su huella de referencia)
    ...(kind === 'flat' ? { kind } : {}),
    heightGrid,
    surfaceGrid,
    surfaceHeights,
    landmarks,
    mountainPeaks,
    trailSegments,
    riverCrossings,
    buildings,
    eraStructures,
    destructibleHouses,
    ruinedHouses,
    caves,
    bridges,
    ruins,
    logPiles,
    doors,
    windows,
    interiorItems,
    cocoraMonument,
    helicopterWreck,
    christmasTree,
    blastCrater,
    props,
    lootSpawns,
    wildlifeSpawns,
    colliders,
    exclusion,
    getTerrainHeightAt,
    getGroundHeightAt,
    getTerrainNormalAt,
    getSlopeAt,
    getSurfaceAt,
    getFloorBelowY,
    getTopSolidY,
    isInWater,
    isConcealedInBush,
    findSafeLootPlacement,
    // Pueblo de Salento: altura de la calle y andenes de sus fincas (solo el Valle; en el mapa plano y los escenarios, null:
    // el campo está siempre, como los demás, para que todos los mapas tengan la misma forma)
    salentoTown: ctx.salentoTown ?? null,
    getBlock(gx, gy, gz) {
      if (kind === 'flat') return BLOCK.AIR;
      const wx = gridToWorldX(gx);
      const wz = gridToWorldZ(gz);
      const wp = getWaterProfileAt(wx, wz);
      if (gy === 2 && wp.active && wp.distFromEdge < 0) return BLOCK.WATER;
      return BLOCK.AIR;
    }
  };
}

/** Mapa generado por generateCocoraMap (datos + consultas de suelo/agua/colisión). */
/** @typedef {ReturnType<typeof generateCocoraMap>} CocoraMap */
