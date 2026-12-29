// @ts-check
// shared/maps.js
// Catálogo de mapas seleccionables en el lobby y modos de iluminación Día/Noche.
// El Gran Malecón del Río está dividido en 3 mapas independientes (Sur, Central y Norte)
// para maximizar FPS, precisión de spawns y limpieza de escena.

export const DEFAULT_MAP_ID = 'cocora';

export const MAP_CATALOG = Object.freeze({
  cocora: Object.freeze({
    id: 'cocora',
    name: 'Valle del Cocora',
    shortName: 'COCORA',
    subtitle: 'Salento · Montaña y pueblo colonial',
    worldHalf: 320,
    supportsNight: true
  }),
  // Los 3 sectores unidos a lo largo del río (shared/map/maleconUnified.js): el mapa que se elige en la sala
  malecon_rio: Object.freeze({
    id: 'malecon_rio',
    sectorKey: 'unified',
    name: 'Gran Malecón del Río',
    shortName: 'GRAN MALECÓN',
    subtitle: 'Barranquilla · Aleta del Tiburón, puentes, Calle 72, Skatepark, Luna del Río y Caimán',
    worldHalf: 880,
    supportsNight: true
  }),
  malecon_sur: Object.freeze({
    id: 'malecon_sur',
    sectorKey: 'south',
    name: 'Gran Malecón - Sector Sur',
    shortName: 'MALECÓN SUR',
    subtitle: 'Barranquilla · Entrada Sur y Puente Campiña',
    worldHalf: 340,
    supportsNight: true
  }),
  malecon_central: Object.freeze({
    id: 'malecon_central',
    sectorKey: 'central',
    name: 'Gran Malecón - Sector Central',
    shortName: 'MALECÓN CENTRAL',
    subtitle: 'Barranquilla · Glorieta Calle 72, Skatepark y Estatua de Shakira',
    worldHalf: 290,
    supportsNight: true
  }),
  malecon_norte: Object.freeze({
    id: 'malecon_norte',
    sectorKey: 'north',
    name: 'Gran Malecón - Sector Norte',
    shortName: 'MALECÓN NORTE',
    subtitle: 'Barranquilla · Luna del Río, Carrusel, Pabellón y Caimán del Río',
    worldHalf: 260,
    supportsNight: true
  }),
  // Mapas pequeños (shared/map/scenarios/): se empieza en tierra, sin avión ni vehículos
  pueblo_atomico: Object.freeze({
    id: 'pueblo_atomico',
    name: 'Pueblo atómico',
    shortName: 'PUEBLO',
    subtitle: 'Desierto · 18 casas, dos calles y patios',
    worldHalf: 320,
    supportsNight: true
  }),
  carguero: Object.freeze({
    id: 'carguero',
    name: 'Carguero',
    shortName: 'BARCO',
    subtitle: 'Altamar · pasillos entre pilas de contenedores',
    worldHalf: 320,
    supportsNight: true
  }),
  castillo_san_felipe: Object.freeze({
    id: 'castillo_san_felipe',
    name: 'Castillo San Felipe',
    shortName: 'CASTILLO',
    subtitle: 'Cartagena · murallas, baterías y rampas del cerro de San Lázaro',
    worldHalf: 320,
    supportsNight: true
  })
});

/**
 * Escenarios pequeños (shared/map/scenarios/), con paredes y techo invisibles: los del modo Resurgimiento. También se
 * eligen en la sala para los demás modos, y ahí se empieza en tierra (no caben el avión ni los vehículos).
 */
export const SCENARIO_MAP_IDS = Object.freeze(['pueblo_atomico', 'carguero', 'castillo_san_felipe']);

/** Todos los mapas que existen. */
export const MAP_IDS = Object.freeze(Object.keys(MAP_CATALOG));

export const TIME_OF_DAY_MODES = Object.freeze(['day', 'night']);

/** Modos de nubosidad elegibles en la sala ('auto' varía determinísticamente según la semilla de la partida). */
export const CLOUDINESS_MODES = Object.freeze(['auto', 'clear', 'partly', 'cloudy']);

/** Perfiles físicos/visuales para cielos poco nublados, parcialmente nublados y muy nublados (nube_niebla_3d.glb). */
export const CLOUDINESS_PRESETS = Object.freeze({
  clear: Object.freeze({
    id: 'clear',
    label: 'Poco nublado',
    count: 14,
    scaleMin: 4.5,
    scaleMax: 7.4,
    altMin: 132,
    altMax: 192,
    opacityMul: 0.82,
    sunMul: 1.0,
    fogMul: 0.92,
    overcastMix: 0.0
  }),
  partly: Object.freeze({
    id: 'partly',
    label: 'Parcialmente nublado',
    count: 30,
    scaleMin: 5.6,
    scaleMax: 9.4,
    altMin: 110,
    altMax: 178,
    opacityMul: 0.96,
    sunMul: 0.91,
    fogMul: 1.05,
    overcastMix: 0.12
  }),
  cloudy: Object.freeze({
    id: 'cloudy',
    label: 'Nublado',
    count: 56,
    scaleMin: 7.2,
    scaleMax: 12.4,
    altMin: 90,
    altMax: 164,
    opacityMul: 1.12,
    sunMul: 0.74,
    fogMul: 1.32,
    overcastMix: 0.36
  })
});

/**
 * Normaliza un identificador de mapa recibido por red o interfaz.
 * Mantiene alias 'malecon' -> 'malecon_central' para compatibilidad con pruebas o clientes previos.
 * @param {unknown} id
 * @returns {'cocora' | 'malecon_rio' | 'malecon_sur' | 'malecon_central' | 'malecon_norte' | 'pueblo_atomico' | 'carguero' | 'castillo_san_felipe'}
 */
export function sanitizeMapId(id) {
  if (id === 'malecon_rio') return 'malecon_rio';
  if (id === 'malecon_sur') return 'malecon_sur';
  if (id === 'malecon_central' || id === 'malecon') return 'malecon_central';
  if (id === 'malecon_norte') return 'malecon_norte';
  if (id === 'pueblo_atomico') return 'pueblo_atomico';
  if (id === 'carguero') return 'carguero';
  if (id === 'castillo_san_felipe') return 'castillo_san_felipe';
  return 'cocora';
}

/**
 * ¿Es un escenario pequeño del modo Resurgimiento? (el valle, el Malecón y lo desconocido, no)
 * @param {unknown} id
 */
export function isScenarioMapId(id) {
  return typeof id === 'string' && SCENARIO_MAP_IDS.includes(id);
}

/**
 * Clave única de un mapa (cachés de navegación, mapa ya armado en el cliente).
 * @param {number} seed
 * @param {unknown} [mapId]
 */
export function mapKey(seed, mapId) {
  return `${sanitizeMapId(mapId)}:${seed}`;
}

/**
 * Indica si un identificador de mapa corresponde a cualquiera de los 3 sectores del Gran Malecón del Río.
 * @param {unknown} id
 */
export function isMaleconMapId(id) {
  return id === 'malecon_rio' || id === 'malecon_sur' || id === 'malecon_central' || id === 'malecon_norte' || id === 'malecon';
}

/**
 * Devuelve la clave interna de sector ('south' | 'central' | 'north') para un mapa del Gran Malecón.
 * @param {unknown} id
 * @returns {'south' | 'central' | 'north'}
 */
export function maleconSectorKey(id) {
  if (id === 'malecon_sur') return 'south';
  if (id === 'malecon_norte') return 'north';
  return 'central';
}

/**
 * Normaliza el modo Día/Noche.
 * @param {unknown} mode
 * @returns {'day' | 'night'}
 */
export function sanitizeTimeOfDay(mode) {
  return mode === 'night' ? 'night' : 'day';
}

/**
 * Normaliza el modo de nubosidad recibido por red o selector de sala.
 * @param {unknown} mode
 * @returns {'auto' | 'clear' | 'partly' | 'cloudy'}
 */
export function sanitizeCloudiness(mode) {
  if (mode === 'clear' || mode === 'partly' || mode === 'cloudy') return mode;
  return 'auto';
}

/**
 * Resuelve la nubosidad efectiva ('clear' | 'partly' | 'cloudy') para una partida:
 * si es 'auto', la deriva de forma determinista de la semilla del mapa para alternar partidas nubladas y despejadas.
 * @param {unknown} mode
 * @param {number} [seed]
 * @returns {'clear' | 'partly' | 'cloudy'}
 */
export function resolveCloudiness(mode, seed = 0) {
  if (mode === 'clear' || mode === 'partly' || mode === 'cloudy') return mode;
  const h = (Math.imul(Number(seed) | 0, 2654435761) >>> 0) % 3;
  return h === 0 ? 'clear' : h === 1 ? 'partly' : 'cloudy';
}
