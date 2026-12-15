// shared/mapData.js
// Punto de entrada del módulo compartido (cliente y servidor). Re-exporta:
// - config.js   constantes del juego
// - math.js     RNG determinista, ruido y conversión rejilla/mundo
// - spatial.js  índices espaciales
// - mapGen.js   generación procedural del Valle del Cocora
// - protocol.js nombres de mensajes de red y cuantización
// - weapons.js  registro maestro de armas (inventario inicial y serialización)
// - physics/collision.js  agua/nado, colisión deslizante, separación y física simple
// - physics/raycast.js    raycasts y línea de visión
// - physics/vault.js      obstáculos saltables (parkour)
// - physics/playerController.js  controlador cinemático determinista compartido
// - physics/rapierWorld.js        mundo de colisión Rapier (WASM) para consultas exactas, incluidas mallas GLB
// @ts-check
export * from './config.js';
export * from './math.js';
export * from './spatial.js';
export * from './maps.js';
export * from './mapGen.js';
export * from './map/maleconMap.js';
export * from './protocol.js';

import { generateCocoraMap, generateCocoraMapSteps } from './mapGen.js';
import { generateMaleconMap, generateMaleconMapSteps } from './map/maleconMap.js';
import { UNIFIED_MALECON_ID, generateUnifiedMaleconMap, generateUnifiedMaleconMapSteps } from './map/maleconUnified.js';
import { DEFAULT_MAP_ID, isMaleconMapId, sanitizeMapId } from './maps.js';

/**
 * Genera el mapa seleccionado ('cocora', 'malecon_sur', 'malecon_central' o 'malecon_norte') con la semilla dada.
 * @param {number} [seed]
 * @param {string} [mapId]
 */
export function generateMap(seed, mapId = DEFAULT_MAP_ID) {
  const clean = sanitizeMapId(mapId);
  if (clean === UNIFIED_MALECON_ID) return generateUnifiedMaleconMap(seed);
  return isMaleconMapId(clean) ? generateMaleconMap(seed, clean) : generateCocoraMap(seed);
}

/**
 * Versión generador de generateMap para construcción asíncrona sin congelar el hilo del navegador.
 * @param {number} [seed]
 * @param {string} [mapId]
 */
export function* generateMapSteps(seed, mapId = DEFAULT_MAP_ID) {
  const clean = sanitizeMapId(mapId);
  if (clean === UNIFIED_MALECON_ID) return yield* generateUnifiedMaleconMapSteps(seed);
  if (isMaleconMapId(clean)) {
    return yield* generateMaleconMapSteps(seed, clean);
  }
  return yield* generateCocoraMapSteps(seed);
}
export * from './weapons.js';
export * from './sights.js';
export * from './ballistics.js';
export * from './recoil.js';
export * from './physics/collision.js';
export * from './physics/raycast.js';
export * from './physics/vault.js';
export * from './physics/playerController.js';
export * from './physics/rapierWorld.js';
