// shared/map/mapRegistry.js
// Registro de mapas: el Valle del Cocora (battle royale, Equipos) y los escenarios pequeños del modo Resurgimiento
// (docs/superpowers/specs/2026-12-15-resurgimiento-design.md). Todos van en el mismo marco de 640 × 640 m y devuelven
// la misma forma de objeto que generateCocoraMap, más `mapId`; un escenario agrega playBounds, spawnPoints, teamBases y
// scenarioPieces. Servidor, navegación de bots y cliente piden el mapa por (semilla, mapId).
// @ts-check

import { DEFAULT_MAP_SEED } from '../config.js';
import { generateCocoraMapSteps } from '../mapGen.js';
import { generatePuebloAtomicoSteps } from './scenarios/puebloAtomico.js';
import { generateCargueroSteps } from './scenarios/carguero.js';

/** Mapas que existen. 'cocora' es el valle (por defecto). */
export const MAP_IDS = Object.freeze(/** @type {const} */ (['cocora', 'pueblo_atomico', 'carguero']));
export const DEFAULT_MAP_ID = 'cocora';

/** Generador por pasos de cada mapa. */
const GENERATORS = Object.freeze({
  cocora: generateCocoraMapSteps,
  pueblo_atomico: generatePuebloAtomicoSteps,
  carguero: generateCargueroSteps
});

/** @param {unknown} v */
export function isMapId(v) {
  return typeof v === 'string' && /** @type {readonly string[]} */ (MAP_IDS).includes(v);
}

/** Id válido (lo desconocido o vacío es el valle). @param {unknown} v */
export function normalizeMapId(v) {
  return isMapId(v) ? /** @type {string} */ (v) : DEFAULT_MAP_ID;
}

/** Un escenario pequeño del modo Resurgimiento (todo mapa que no sea el valle; lo desconocido es el valle). */
export function isScenarioMapId(v) {
  return normalizeMapId(v) !== DEFAULT_MAP_ID;
}

/** Clave única de un mapa (cachés de navegación, mapa ya armado en el cliente). */
export function mapKey(seed, mapId) {
  return `${normalizeMapId(mapId)}:${seed}`;
}

/**
 * Generación por pasos (el cliente y la sala ceden el hilo entre pasos). Mismo resultado que generateMap.
 * @param {number} [seed]
 * @param {string} [mapId]
 */
export function* generateMapSteps(seed = DEFAULT_MAP_SEED, mapId = DEFAULT_MAP_ID) {
  const id = normalizeMapId(mapId);
  const map = yield* GENERATORS[/** @type {keyof typeof GENERATORS} */ (id)](seed);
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
