// shared/mapData.js
// Punto de entrada del módulo compartido (cliente y servidor). Re-exporta:
// - config.js   constantes del juego
// - math.js     RNG determinista, ruido y conversión rejilla/mundo
// - spatial.js  índices espaciales
// - mapGen.js   generación procedural del Valle del Cocora
// - map/mapRegistry.js  generateMap por (semilla, mapId): el valle, el Gran Malecón y los escenarios del modo Resurgimiento
// - maps.js     catálogo de mapas y hora del día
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
export * from './map/mapRegistry.js';
export * from './map/maleconMap.js';
export * from './protocol.js';

export * from './weapons.js';
export * from './sights.js';
export * from './ballistics.js';
export * from './recoil.js';
export * from './physics/collision.js';
export * from './physics/raycast.js';
export * from './physics/vault.js';
export * from './physics/playerController.js';
export * from './physics/rapierWorld.js';
