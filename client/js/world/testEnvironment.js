// client/js/world/testEnvironment.js
// Control del entorno en el campo de pruebas, solo en este cliente: hora del día (dirección, color e intensidad del
// sol, cielo, niebla y luz del hemisferio), densidad de la niebla y nubes. Cambia los valores "base" a los que vuelve
// updateStormAtmosphere (sky.js) cada fotograma, así que la tormenta y el humo del helicóptero se siguen mezclando.

import { setSunDirection } from './lights.js';

/** Ajustes predefinidos de hora. `null` en elevación = sol por defecto del juego. */
export const TIME_PRESETS = Object.freeze({
  mediodia: { label: 'Mediodía', elevation: null, azimuth: 0, sky: '#a6cbe4', fog: '#a6cbe4', hemiSky: '#eef8ff', hemiGround: '#3a5f41', sun: '#fff2c4', hemi: 0.98, sunI: 1.48 },
  amanecer: { label: 'Amanecer', elevation: 12, azimuth: 70, sky: '#f4b98a', fog: '#e9b493', hemiSky: '#ffd9b8', hemiGround: '#4a4a3a', sun: '#ffb36b', hemi: 0.72, sunI: 1.15 },
  atardecer: { label: 'Atardecer', elevation: 9, azimuth: 250, sky: '#e98a5f', fog: '#d98a6c', hemiSky: '#ffc49a', hemiGround: '#4b3a33', sun: '#ff8a47', hemi: 0.66, sunI: 1.05 },
  nublado: { label: 'Nublado', elevation: 60, azimuth: 30, sky: '#9aa5ae', fog: '#9ca6ae', hemiSky: '#d6dde2', hemiGround: '#3f4a44', sun: '#e5e7eb', hemi: 1.05, sunI: 0.55 },
  noche: { label: 'Noche', elevation: 35, azimuth: 160, sky: '#0b1426', fog: '#0d1729', hemiSky: '#3b4f7a', hemiGround: '#141a22', sun: '#9fb4ff', hemi: 0.32, sunI: 0.38 }
});

/** Densidades de niebla con nombre (la del juego es 0.00155). */
export const FOG_PRESETS = Object.freeze({ no: 0, baja: 0.00155, media: 0.006, alta: 0.018, densa: 0.04 });

/**
 * @param {any} world VoxelWorld
 */
export function createTestEnvironment(world) {
  const defaults = {
    sky: world.clearSkyColor.clone(),
    fog: world.clearFogColor.clone(),
    hemiSky: world.baseHemiSky.clone(),
    hemiGround: world.baseHemiGround.clone(),
    sun: world.baseSunColor.clone()
  };
  let current = 'mediodia';

  function setTime(name) {
    const p = TIME_PRESETS[name];
    if (!p) return false;
    current = name;
    world.clearSkyColor.set(p.sky);
    world.clearFogColor.set(p.fog);
    world.baseHemiSky.set(p.hemiSky);
    world.baseHemiGround.set(p.hemiGround);
    world.baseSunColor.set(p.sun);
    world.baseHemiIntensity = p.hemi;
    world.baseSunIntensity = p.sunI;
    setSunDirection(p.elevation, p.azimuth);
    return true;
  }

  /** @param {number} density densidad de FogExp2 */
  function setFog(density) {
    world.baseFogDensity = Math.max(0, Math.min(0.08, density));
  }

  function setClouds(on) {
    world.skyCloudsOff = !on;
    if (world.skyBodies?.cloudMeshes.length) world.syncSkyBodiesDayNight();
    // Las de bolas son solo el respaldo: con las del GLB en el cielo no se encienden (reset() corre en cada partida)
    else if (world.cloudInstancedMesh) world.cloudInstancedMesh.visible = Boolean(on);
  }

  /** Vuelve todo a como lo deja el juego. */
  function reset() {
    world.clearSkyColor.copy(defaults.sky);
    world.clearFogColor.copy(defaults.fog);
    world.baseHemiSky.copy(defaults.hemiSky);
    world.baseHemiGround.copy(defaults.hemiGround);
    world.baseSunColor.copy(defaults.sun);
    delete world.baseHemiIntensity;
    delete world.baseSunIntensity;
    delete world.baseFogDensity;
    setSunDirection(null);
    setClouds(true);
    current = 'mediodia';
  }

  return {
    setTime,
    setFog,
    setClouds,
    reset,
    get time() { return current; },
    get fog() { return world.baseFogDensity ?? FOG_PRESETS.baja; },
    get clouds() { return !world.skyCloudsOff; }
  };
}
