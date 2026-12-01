// shared/map/eraStructures.js
// Edificaciones de época del repo CocoraStrike (modelos GLB en client/assets/models/structures) colocadas de forma
// determinista alrededor de los Puntos de Interés. La colisión para moverse son las cajas del proxy generado desde
// el GLB (shared/map/eraCollisionProxy.data.js, ver shared/physics/collisionProxy.js): siguen la forma real del
// modelo (porches, aleros, huecos). Si un modelo no tiene proxy se usa una caja del tamaño del modelo.
// Las balas usan la malla exacta con Rapier (shared/physics/rapierWorld.js).
// Cliente y servidor ejecutan este mismo código con la misma semilla, así que la física coincide.
// @ts-check

import { ERA_COLLISION_PROXY } from './eraCollisionProxy.data.js';
import { placeCollisionProxy } from '../physics/collisionProxy.js';

/** Grosor máximo (m) de una caja del proxy para tratarla como superficie transitable (piso, porche, techo). */
const PROXY_WALKABLE_THICKNESS = 0.6;

import { WATER_LEVEL } from '../config.js';

/**
 * Proporciones (x, y, z) de cada modelo tal como vienen en el GLB y su lado mayor objetivo en metros.
 * El cliente escala el modelo con la misma regla (lado mayor = size), así que la caja coincide con lo dibujado.
 */
/** Edificaciones a las que se puede trepar (salto sobre obstáculos) y quedarse encima: barriles y refugio. */
export const CLIMBABLE_ERA_KEYS = new Set(['barrels', 'camp_shelter']);

export const ERA_STRUCTURE_MODELS = Object.freeze({
  tienda: { dims: [0.95, 0.55, 0.95], size: 9 },
  church: { dims: [2.0, 1.63, 1.53], size: 15 },
  finca_1f: { dims: [0.95, 0.6, 0.95], size: 11 },
  lab_shack: { dims: [0.95, 0.6, 0.91], size: 7 },
  outpost: { dims: [0.96, 0.86, 0.96], size: 8 },
  warehouse: { dims: [0.96, 0.59, 0.92], size: 13 },
  rural_house: { dims: [0.96, 0.86, 0.79], size: 9 },
  lumber_house: { dims: [0.95, 0.63, 0.89], size: 9 },
  camp_shelter: { dims: [0.93, 0.7, 0.95], size: 6 },
  andean_ruins: { dims: [0.96, 0.51, 0.31], size: 12 },
  barrels: { dims: [0.95, 0.48, 0.77], size: 2.6 },
  colonial_villa: { dims: [10.5, 6.081, 9.469], size: 10.5 },
  stone_cottage: { dims: [8.199, 8.261, 8.6], size: 8.6 },
  hacienda_courtyard: { dims: [12.0, 4.378, 6.917], size: 12.0 },
  terracotta_cottages: { dims: [13.5, 4.331, 5.884], size: 13.5 },
  colonial_park: { dims: [12.838, 2.157, 13.0], size: 13.0 }
});

/**
 * Qué edificaciones van junto a cada POI (por orden de preferencia).
 * @type {Array<[string, string[]]>}
 */
const PLAN = [
  ['salento', ['church', 'tienda', 'rural_house', 'colonial_villa', 'colonial_park']],
  ['caserioEste', ['tienda', 'rural_house', 'terracotta_cottages']],
  ['fincaOcaso', ['finca_1f', 'hacienda_courtyard', 'barrels']],
  ['fincaPalma', ['finca_1f', 'colonial_villa', 'barrels']],
  ['lumberCamp', ['lumber_house', 'camp_shelter']],
  ['bodegaRio', ['warehouse', 'barrels']],
  ['puestoNorte', ['outpost']],
  ['puestoSur', ['outpost', 'lab_shack']],
  ['mountainRuins', ['andean_ruins', 'stone_cottage']],
  ['mirador', ['camp_shelter', 'stone_cottage']]
];

/**
 * Medidas en metros de la caja del modelo (ancho X, alto, fondo Z) sin girar.
 * @param {string} key
 */
export function eraStructureSize(key) {
  const m = ERA_STRUCTURE_MODELS[key];
  const s = m.size / Math.max(m.dims[0], m.dims[1], m.dims[2]);
  return { w: m.dims[0] * s, h: m.dims[1] * s, d: m.dims[2] * s };
}

/**
 * Coloca las edificaciones: busca en anillos alrededor de cada POI un sitio libre (registro de exclusión), poco
 * inclinado y fuera del agua; nivela la parcela y registra la colisión de caja.
 * @param {any} ctx contexto de buildStructures (colliders, exclusion, levelRectPlatform, getTerrainHeightAt, rng, POIs)
 * @returns {Array<{ key: string, x: number, y: number, z: number, rotY: number, w: number, h: number, d: number }>}
 */
export function placeEraStructures(ctx) {
  const { colliders, exclusion, levelRectPlatform, getTerrainHeightAt } = ctx;
  const out = [];
  let seed = (ctx.seed ?? 1) * 2654435761 >>> 0;
  const rng = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const [poiKey, keys] of PLAN) {
    const poi = ctx[poiKey];
    if (!poi) continue;
    for (const key of keys) {
      const { w, h, d } = eraStructureSize(key);
      const quarter = Math.floor(rng() * 4);
      const rotY = quarter * (Math.PI / 2);
      // Caja alineada a ejes tras el giro (cuartos de vuelta)
      const halfX = (quarter % 2 === 0 ? w : d) * 0.5;
      const halfZ = (quarter % 2 === 0 ? d : w) * 0.5;
      const reach = Math.hypot(halfX, halfZ) + 1.5;
      const startAng = rng() * Math.PI * 2;
      let placed = false;
      for (let ring = 0; ring < 5 && !placed; ring++) {
        const r = poi.radius * 0.75 + reach + ring * 7;
        for (let k = 0; k < 14 && !placed; k++) {
          const a = startAng + (k / 14) * Math.PI * 2;
          const x = poi.x + Math.cos(a) * r;
          const z = poi.z + Math.sin(a) * r;
          if (!exclusion.canPlace(x, z, reach)) continue;
          // Terreno: poco desnivel y por encima del agua
          let lo = Infinity;
          let hi = -Infinity;
          for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
            const gy = getTerrainHeightAt(x + sx * halfX, z + sz * halfZ);
            lo = Math.min(lo, gy);
            hi = Math.max(hi, gy);
          }
          if (hi - lo > 3.2 || lo < WATER_LEVEL + 1.2) continue;
          const y = (lo + hi) * 0.5;
          levelRectPlatform(x, z, halfX + 1.2, halfZ + 1.2, y, 4.0);
          // meta.era: índice en la lista de edificaciones (Rapier agrupa así las cajas de cada una); meta.key: modelo
          // (p. ej. a barriles y refugios se puede trepar con el salto sobre obstáculos, ver physics/vault.js)
          const meta = { era: out.length, key };
          const proxy = ERA_COLLISION_PROXY.models[key];
          // Barriles y refugios: todas sus cajas son transitables (se puede trepar y quedarse encima)
          const climbable = CLIMBABLE_ERA_KEYS.has(key);
          if (proxy) {
            // Solo las cajas delgadas (pisos, porches, techos) son "transitables": el controlador deja subir a ellas
            // caminando si están a menos de ~0.85 m. Las macizas (paredes, cajones) bloquean siempre; se puede caer
            // encima de ellas al saltar (querySupportSurfaceY), pero no meterse a medias.
            placeCollisionProxy(ERA_COLLISION_PROXY, proxy.boxes, { x, y, z, rotY }, (x0, x1, y0, y1, z0, z1) => {
              const walkable = climbable || y1 - y0 <= PROXY_WALKABLE_THICKNESS;
              colliders.addBox(x0, x1, y0, y1, z0, z1, walkable, 'era_structure', meta, true);
            });
          } else {
            colliders.addBox(x - halfX, x + halfX, y, y + h, z - halfZ, z + halfZ, true, 'era_structure', meta);
          }
          exclusion.register(x, z, reach);
          out.push({ key, x, y, z, rotY, w, h, d });
          placed = true;
        }
      }
    }
  }
  return out;
}
