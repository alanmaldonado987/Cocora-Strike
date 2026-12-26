// shared/footstepSurface.js
// Material bajo los pies para el sonido de los pasos. Usa solo datos que el mapa ya tiene:
// - colisionadores pisables (suelo de casas, segundo piso, balcones, puentes, techos, ruinas...) por su etiqueta,
// - y si no hay ninguno a la altura de los pies, la superficie del terreno (pasto, sendero, empedrado, arena, roca).
// Módulo puro (sin Three.js ni Web Audio) para poder probarlo en Node.
// @ts-check

import { SURFACE } from './config.js';

/** Materiales de pisada que distingue el motor de audio. */
export const FOOTSTEP = Object.freeze({
  GRASS: 'grass', // pasto y tierra
  STONE: 'stone', // concreto, empedrado, roca e interiores
  WOOD: 'wood', // tablas, puentes, muebles, troncos
  METAL: 'metal', // techos de zinc, chatarra
  SAND: 'sand', // arena y grava del río
  WATER: 'water' // charcos y orilla
});

/** Etiqueta del colisionador pisable -> material. */
const TAG_SURFACE = Object.freeze({
  foundation: FOOTSTEP.STONE,
  ruin_floor: FOOTSTEP.STONE,
  ruins_floor: FOOTSTEP.STONE,
  town_sidewalk: FOOTSTEP.STONE,
  rubble: FOOTSTEP.STONE,
  altar: FOOTSTEP.STONE,
  monument_letter: FOOTSTEP.STONE,
  monument_plinth: FOOTSTEP.STONE,
  upper_floor: FOOTSTEP.WOOD,
  balcony: FOOTSTEP.WOOD,
  bridge: FOOTSTEP.WOOD,
  bridge_ramp: FOOTSTEP.WOOD,
  furniture: FOOTSTEP.WOOD,
  cart: FOOTSTEP.WOOD,
  logs: FOOTSTEP.WOOD,
  fallen_log: FOOTSTEP.WOOD,
  sacks: FOOTSTEP.GRASS,
  roof: FOOTSTEP.METAL,
  era_structure: FOOTSTEP.METAL,
  ship_floor: FOOTSTEP.METAL,
  ship_prop: FOOTSTEP.METAL
});

/** Edificaciones de época que son de madera (clave del modelo): suenan a tablas, no a chapa. */
const WOOD_ERA_KEY = /^(arbol_navidad|puente_)/;

/** Superficie del terreno -> material. */
const TERRAIN_SURFACE = Object.freeze({
  [SURFACE.GRASS_VALLEY]: FOOTSTEP.GRASS,
  [SURFACE.GRASS_MOUNTAIN]: FOOTSTEP.GRASS,
  [SURFACE.COFFEE_TERRACE]: FOOTSTEP.GRASS,
  [SURFACE.DIRT_TRAIL]: FOOTSTEP.GRASS,
  [SURFACE.LUMBER_EARTH]: FOOTSTEP.GRASS,
  [SURFACE.SCORCHED_EARTH]: FOOTSTEP.GRASS,
  [SURFACE.ROCK_CLIFF]: FOOTSTEP.STONE,
  [SURFACE.TOWN_COBBLESTONE]: FOOTSTEP.STONE,
  [SURFACE.RUINS_STONE]: FOOTSTEP.STONE,
  [SURFACE.CAVE_ROCK]: FOOTSTEP.STONE,
  [SURFACE.RIVER_SAND]: FOOTSTEP.SAND,
  [SURFACE.RIVER_BED]: FOOTSTEP.SAND,
  [SURFACE.SHIP_DECK]: FOOTSTEP.METAL
});

/** Tolerancia vertical entre los pies y la cara superior de un colisionador para considerarlo "el suelo". */
const FEET_TOLERANCE = 0.3;

/**
 * Material sobre el que pisa el jugador en (x, y, z), con y = altura de los pies.
 * @param {any} map mapa generado (generateCocoraMap) o null
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {string} uno de FOOTSTEP
 */
export function classifyFootstepSurface(map, x, y, z) {
  if (!map) return FOOTSTEP.GRASS;
  if (map.isInWater?.(x, y, z)) return FOOTSTEP.WATER;

  const near = map.colliders?.queryNear?.(x, z, 0.6);
  let best = null;
  let bestY = -Infinity;
  if (near) {
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      if (!c || c.enabled === false || c.type !== 'box' || !c.walkableTop) continue;
      if (x < c.minX - 0.1 || x > c.maxX + 0.1 || z < c.minZ - 0.1 || z > c.maxZ + 0.1) continue;
      if (Math.abs(c.maxY - y) > FEET_TOLERANCE || c.maxY <= bestY) continue;
      best = c;
      bestY = c.maxY;
    }
  }
  if (best) {
    const tag = String(best.tag || '');
    // Edificaciones de madera (el árbol de Navidad: plataforma, peldaños, paseo; y los puentes)
    if (tag === 'era_structure' && WOOD_ERA_KEY.test(String(best.meta?.key || ''))) return FOOTSTEP.WOOD;
    return TAG_SURFACE[tag] ?? (tag.startsWith('heli') ? FOOTSTEP.METAL : FOOTSTEP.STONE);
  }

  const surf = map.getSurfaceAt?.(x, z);
  return TERRAIN_SURFACE[surf] ?? FOOTSTEP.GRASS;
}
