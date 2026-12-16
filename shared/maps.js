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
    worldHalf: 700,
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
  })
});

/**
 * Escenarios pequeños (shared/map/scenarios/), con paredes y techo invisibles: los del modo Resurgimiento. También se
 * eligen en la sala para los demás modos, y ahí se empieza en tierra (no caben el avión ni los vehículos).
 */
export const SCENARIO_MAP_IDS = Object.freeze(['pueblo_atomico', 'carguero']);

/** Todos los mapas que existen. */
export const MAP_IDS = Object.freeze(Object.keys(MAP_CATALOG));

export const TIME_OF_DAY_MODES = Object.freeze(['day', 'night']);

/**
 * Normaliza un identificador de mapa recibido por red o interfaz.
 * Mantiene alias 'malecon' -> 'malecon_central' para compatibilidad con pruebas o clientes previos.
 * @param {unknown} id
 * @returns {'cocora' | 'malecon_rio' | 'malecon_sur' | 'malecon_central' | 'malecon_norte' | 'pueblo_atomico' | 'carguero'}
 */
export function sanitizeMapId(id) {
  if (id === 'malecon_rio') return 'malecon_rio';
  if (id === 'malecon_sur') return 'malecon_sur';
  if (id === 'malecon_central' || id === 'malecon') return 'malecon_central';
  if (id === 'malecon_norte') return 'malecon_norte';
  if (id === 'pueblo_atomico') return 'pueblo_atomico';
  if (id === 'carguero') return 'carguero';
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
