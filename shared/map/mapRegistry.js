// shared/map/mapRegistry.js
// Generador de cada mapa: el Valle del Cocora, el Gran Malecón (entero y por sectores) y los escenarios pequeños del modo
// Resurgimiento (docs/superpowers/specs/2026-12-15-resurgimiento-design.md). Los ids y sus reglas están en shared/maps.js.
// Todos devuelven la misma forma de objeto que generateCocoraMap, más `mapId`; un escenario agrega playBounds,
// spawnPoints, teamBases y scenarioPieces. Servidor, navegación de bots y cliente piden el mapa por (semilla, mapId).
// @ts-check

import { DEFAULT_MAP_SEED } from '../config.js';
import { generateCocoraMapSteps } from '../mapGen.js';
import { DEFAULT_MAP_ID, MAP_IDS, isMaleconMapId, isScenarioMapId, mapKey, sanitizeMapId } from '../maps.js';
import { generateMaleconMapSteps } from './maleconMap.js';
import { UNIFIED_MALECON_ID, generateUnifiedMaleconMapSteps } from './maleconUnified.js';
import { generatePuebloAtomicoSteps } from './scenarios/puebloAtomico.js';
import { generateCargueroSteps } from './scenarios/carguero.js';
import { generateCastilloSteps } from './scenarios/castillo.js';

export { DEFAULT_MAP_ID, MAP_IDS, isScenarioMapId, mapKey };

/** @param {unknown} v */
export function isMapId(v) {
  return typeof v === 'string' && MAP_IDS.includes(v);
}

/** Id válido (lo desconocido o vacío es el valle). @param {unknown} v */
export function normalizeMapId(v) {
  return sanitizeMapId(v);
}

/**
 * @param {string} id
 * @param {number} seed
 * @returns {Generator<any, any, any>}
 */
function stepsOf(id, seed) {
  if (id === UNIFIED_MALECON_ID) return generateUnifiedMaleconMapSteps(seed);
  if (isMaleconMapId(id)) return generateMaleconMapSteps(seed, id);
  if (id === 'pueblo_atomico') return generatePuebloAtomicoSteps(seed);
  if (id === 'carguero') return generateCargueroSteps(seed);
  if (id === 'castillo_san_felipe') return generateCastilloSteps(seed);
  return generateCocoraMapSteps(seed);
}

/**
 * Generación por pasos (el cliente y la sala ceden el hilo entre pasos). Mismo resultado que generateMap.
 * @param {number} [seed]
 * @param {string} [mapId]
 */
export function* generateMapSteps(seed = DEFAULT_MAP_SEED, mapId = DEFAULT_MAP_ID) {
  const id = sanitizeMapId(mapId);
  const map = yield* stepsOf(id, seed);
  map.mapId = id;
  return map;
}

/**
 * @param {number} [seed]
 * @param {string} [mapId]
 */
export function generateMap(seed = DEFAULT_MAP_SEED, mapId = DEFAULT_MAP_ID) {
  const it = generateMapSteps(seed, mapId);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}
