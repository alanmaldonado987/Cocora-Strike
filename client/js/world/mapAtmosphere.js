// client/js/world/mapAtmosphere.js
// Cielo, niebla y luz de base según el bioma del mapa (map.biome): el valle andino de siempre o el desierto del pueblo
// del modo Resurgimiento. Solo cambia los colores «despejados» del mundo; la tormenta y el incendio del helicóptero se
// siguen mezclando encima (sky.js). Módulo hoja (solo THREE): se prueba en Node.

/** Colores por bioma (cielo, niebla, luz hemisférica de cielo y de suelo, sol). */
export const MAP_ATMOSPHERES = Object.freeze({
  valley: Object.freeze({ sky: '#a6cbe4', fog: '#a6cbe4', hemiSky: '#eef8ff', hemiGround: '#3a5f41', sun: '#fff2c4' }),
  // Calima de desierto: cielo pálido, niebla de polvo, rebote cálido de la arena y sol más amarillo
  desert: Object.freeze({ sky: '#cfd3cf', fog: '#d6c4a4', hemiSky: '#f6efe2', hemiGround: '#8c6c48', sun: '#ffe7b8' }),
  // Altamar: cielo azul limpio, bruma de mar, rebote azul del agua y sol blanco
  ocean: Object.freeze({ sky: '#8fc3e6', fog: '#a9cbe0', hemiSky: '#eef6ff', hemiGround: '#3d5d74', sun: '#fff6e0' })
});

/**
 * Pone en el mundo los colores del bioma (lo desconocido o sin bioma es el valle).
 * @param {{ clearSkyColor: any, clearFogColor: any, baseHemiSky: any, baseHemiGround: any, baseSunColor: any }} world
 * @param {string} [biome]
 */
export function applyMapAtmosphere(world, biome) {
  const a = MAP_ATMOSPHERES[biome] || MAP_ATMOSPHERES.valley;
  world.clearSkyColor.set(a.sky);
  world.clearFogColor.set(a.fog);
  world.baseHemiSky.set(a.hemiSky);
  world.baseHemiGround.set(a.hemiGround);
  world.baseSunColor.set(a.sun);
}
