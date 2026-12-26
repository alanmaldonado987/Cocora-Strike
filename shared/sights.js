// shared/sights.js
// Miras (accesorios de punto de mira): definiciones, compatibilidad con cada arma y cálculo del FOV al apuntar.
// Lo usan el cliente (retícula, zoom, HUD), el servidor (botín y catálogo) y las pruebas. Solo importa detMath.js.
// @ts-check

import { datan, dtan } from './detMath.js';

/**
 * @typedef {Object} SightSpec
 * @property {string} id
 * @property {string} label nombre completo
 * @property {string} short texto corto del HUD ("Mira 3x")
 * @property {number} magnification aumentos (1 = sin zoom adicional)
 * @property {boolean} scope true = óptica con máscara circular (pantalla completa); false = punto/holográfica
 * @property {string} reticle id de retícula (ver RETICLES)
 * @property {string} color color de la retícula (y del botín)
 * @property {string} [reticleColor] color de la retícula dentro de la óptica si difiere (mil-dot negra, chevron rojo)
 * @property {boolean} nightVision visión nocturna (fósforo verde)
 * @property {string} housing carcasa del modelo 3D en el arma: tube (punto rojo redondo), box (reflex cuadrado), holo, scope_low (1.5x/2x), scope, scope_nv
 * @property {number} tier orden para elegir la "mejor" mira automáticamente
 * @property {number} lootWeight peso de aparición en el botín (más alto = más común)
 * @property {number} lootCopies copias garantizadas repartidas por el mapa al iniciar
 * @property {boolean} [open] óptica con aumento ABIERTA (1.5x/2x): se mira a través de su tubo, sin máscara negra
 * @property {string} [piggyback] mira doble: id de la mira 1x montada encima (se alterna con la rueda / Z al apuntar)
 * @property {boolean} [factory] mira de fábrica de un arma (no se recoge ni se monta en otras)
 * @property {number} reticleMoa tamaño angular de referencia de la retícula (punto o anillo), en MOA
 * @property {number} eyeReliefM distancia ojo-óptica al apuntar (m)
 * @property {number} mountHeightM altura del eje óptico sobre el riel (m)
 * @property {number} adsTimeAddMs tiempo extra de apuntado con esta mira (ms)
 * @property {number} swayMult balanceo al apuntar (1 = el del arma)
 */

/** Retículas disponibles (el dibujo SVG vive en client/js/ui/reticles.js). */
export const RETICLES = Object.freeze(['dot', 'reflex', 'circle_dot', 'cross_thin', 'post_ticks', 'cross', 'chevron', 'x_mil', 'box', 'sniper', 'duplex']);

/** @type {Readonly<Record<string, Readonly<SightSpec>>>} */
export const SIGHTS = Object.freeze({
  iron: Object.freeze({ id: 'iron', label: 'Mira de hierro', short: 'Mira de hierro', magnification: 1, scope: false, reticle: 'none', color: '#ffffff', nightVision: false, housing: 'none', tier: 0, lootWeight: 0, lootCopies: 0, reticleMoa: 0, eyeReliefM: 0, mountHeightM: 0, adsTimeAddMs: 0, swayMult: 1 }),
  red_dot: Object.freeze({ id: 'red_dot', label: 'Mira de punto rojo', short: 'Punto rojo', magnification: 1, scope: false, reticle: 'dot', color: '#ff3b30', nightVision: false, housing: 'tube', tier: 1, lootWeight: 5, lootCopies: 3, reticleMoa: 2, eyeReliefM: 0.14, mountHeightM: 0.036, adsTimeAddMs: 0, swayMult: 1 }),
  reflex: Object.freeze({ id: 'reflex', label: 'Mira réflex (círculo rojo)', short: 'Réflex', magnification: 1, scope: false, reticle: 'reflex', color: '#ff2a2a', nightVision: false, housing: 'box', tier: 2, lootWeight: 4, lootCopies: 3, reticleMoa: 3.5, eyeReliefM: 0.16, mountHeightM: 0.02, adsTimeAddMs: 0, swayMult: 1 }),
  holo: Object.freeze({ id: 'holo', label: 'Mira holográfica 1.25x', short: 'Holo 1.25x', magnification: 1.25, scope: false, reticle: 'circle_dot', color: '#ff5a4d', nightVision: false, housing: 'holo', tier: 3, lootWeight: 3, lootCopies: 2, reticleMoa: 68, eyeReliefM: 0.12, mountHeightM: 0.034, adsTimeAddMs: 10, swayMult: 1 }),
  x1_5: Object.freeze({ id: 'x1_5', label: 'Mira telescópica 1.5x', short: 'Mira 1.5x', magnification: 1.5, scope: true, reticle: 'cross_thin', color: '#fca5a5', nightVision: false, housing: 'scope_low', tier: 4, lootWeight: 3, lootCopies: 2, reticleMoa: 1, eyeReliefM: 0.045, mountHeightM: 0.038, adsTimeAddMs: 15, swayMult: 1.05 }),
  x2: Object.freeze({ id: 'x2', label: 'Mira telescópica 2x', short: 'Mira 2x', magnification: 2, scope: true, reticle: 'post_ticks', color: '#fde68a', nightVision: false, housing: 'scope_low', tier: 5, lootWeight: 2.6, lootCopies: 2, reticleMoa: 1, eyeReliefM: 0.045, mountHeightM: 0.04, adsTimeAddMs: 20, swayMult: 1.08 }),
  x2_5: Object.freeze({ id: 'x2_5', label: 'Mira telescópica 2.5x', short: 'Mira 2.5x', magnification: 2.5, scope: true, reticle: 'cross', color: '#f8fafc', nightVision: false, housing: 'scope', tier: 6, lootWeight: 2.4, lootCopies: 2, reticleMoa: 1, eyeReliefM: 0.045, mountHeightM: 0.04, adsTimeAddMs: 25, swayMult: 1.1 }),
  x3: Object.freeze({ id: 'x3', label: 'Mira telescópica 3x', short: 'Mira 3x', magnification: 3, scope: true, reticle: 'x_mil', color: '#fde047', reticleColor: '#0b0f14', nightVision: false, housing: 'scope', tier: 7, lootWeight: 1.8, lootCopies: 2, reticleMoa: 1, eyeReliefM: 0.045, mountHeightM: 0.04, adsTimeAddMs: 30, swayMult: 1.12 }),
  x4: Object.freeze({ id: 'x4', label: 'Mira telescópica 4x', short: 'Mira 4x', magnification: 4, scope: true, reticle: 'chevron', color: '#f8fafc', reticleColor: '#ff3b2f', piggyback: 'red_dot', nightVision: false, housing: 'scope', tier: 8, lootWeight: 1, lootCopies: 1, reticleMoa: 1, eyeReliefM: 0.038, mountHeightM: 0.04, adsTimeAddMs: 45, swayMult: 1.15 }),
  night: Object.freeze({ id: 'night', label: 'Mira de visión nocturna 3x', short: 'Visión nocturna 3x', magnification: 3, scope: true, reticle: 'box', color: '#86efac', nightVision: true, housing: 'scope_nv', tier: 9, lootWeight: 0.6, lootCopies: 1, reticleMoa: 1, eyeReliefM: 0.04, mountHeightM: 0.042, adsTimeAddMs: 50, swayMult: 1.15 }),
  // Telescópica de cazador 3-9x40: la de fábrica del francotirador clásico (v1). Zoom 3x/6x/9x con la tecla de zoom.
  hunter_scope: Object.freeze({ id: 'hunter_scope', label: 'Telescópica de cazador 3-9x', short: 'Cazador 3-9x', magnification: 3, scope: true, reticle: 'duplex', color: '#111827', nightVision: false, housing: 'hunter', tier: 0, lootWeight: 0, lootCopies: 0, factory: true, reticleMoa: 1, eyeReliefM: 0.09, mountHeightM: 0.046, adsTimeAddMs: 60, swayMult: 1.2 })
});

/** Ids de miras que se pueden recoger (todas menos la de hierro). */
export const ATTACHABLE_SIGHT_IDS = Object.freeze(Object.keys(SIGHTS).filter((id) => id !== 'iron' && !SIGHTS[id].factory));

/** Prefijo del tipo de botín de una mira: 'sight_red_dot'. */
export const SIGHT_LOOT_PREFIX = 'sight_';

/** @param {string} sightId */
export const sightLootType = (sightId) => SIGHT_LOOT_PREFIX + sightId;

/**
 * Id de mira de un tipo de botín ('sight_x3' -> 'x3'), o null si no es una mira.
 * @param {string} lootType
 * @returns {string | null}
 */
export function sightIdFromLootType(lootType) {
  if (typeof lootType !== 'string' || !lootType.startsWith(SIGHT_LOOT_PREFIX)) return null;
  const id = lootType.slice(SIGHT_LOOT_PREFIX.length);
  return id !== 'iron' && Object.hasOwn(SIGHTS, id) ? id : null;
}

/** Entradas de LOOT_TYPES de todas las miras (se mezclan en shared/config.js). */
export function sightLootTypes() {
  /** @type {Record<string, any>} */
  const out = {};
  for (const id of ATTACHABLE_SIGHT_IDS) {
    const s = SIGHTS[id];
    out[sightLootType(id)] = { id: sightLootType(id), label: s.label, color: s.color, pickupRadius: 1.7, autoPickup: false, sight: id };
  }
  return out;
}

const MAGNIFIED = ['x1_5', 'x2', 'x2_5', 'x3', 'x4', 'night'];
/**
 * Miras que admite cada arma, por su papel (como en los battle royale): pistolas, revólver y escopeta solo miras de
 * 1x (punto rojo y réflex: la escopeta es de corta distancia); subfusil: de 1x, holográfica y las de poco aumento
 * (1.5x/2x); fusiles, rifle de asalto y ametralladora ligera: todas, hasta la 4x y la nocturna; francotirador: solo
 * visión nocturna (su mira de fábrica ya es un telescopio); puños, pesadas emplazadas y explosivos: ninguna.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const COMPATIBLE = Object.freeze({
  pistol: Object.freeze(['red_dot', 'reflex']),
  revolver: Object.freeze(['red_dot', 'reflex']),
  shotgun: Object.freeze(['red_dot', 'reflex']),
  smg: Object.freeze(['red_dot', 'reflex', 'holo', 'x1_5', 'x2']),
  assault_rifle: Object.freeze(['red_dot', 'reflex', 'holo', ...MAGNIFIED]),
  rifle: Object.freeze(['red_dot', 'reflex', 'holo', ...MAGNIFIED]),
  lmg_m60: Object.freeze(['red_dot', 'reflex', 'holo', ...MAGNIFIED]),
  sniper: Object.freeze(['night']),
  // Armas nuevas (diciembre de 2026); la recortada y las dos pistolas no llevan óptica (en la de ráfagas, el subfusil
  // compacto, la réflex quedaba flotando sobre su lomo redondeado: se usa con su mira de hierro)
  burst_rifle: Object.freeze(['red_dot', 'reflex', 'holo', ...MAGNIFIED]),
  battle_rifle: Object.freeze(['red_dot', 'reflex', 'holo', ...MAGNIFIED]),
  drum_shotgun: Object.freeze(['red_dot', 'reflex', 'holo']),
  heavy_sniper: Object.freeze(['night'])
});
const NONE = Object.freeze(/** @type {string[]} */ ([]));

/**
 * Miras compatibles con un arma (sin asignar memoria: devuelve listas congeladas compartidas).
 * @param {string} weaponId
 * @returns {readonly string[]}
 */
export function compatibleSights(weaponId) {
  return COMPATIBLE[weaponId] || NONE;
}

/**
 * @param {string} weaponId
 * @param {string} sightId
 */
export function isSightCompatible(weaponId, sightId) {
  return compatibleSights(weaponId).includes(sightId);
}

/**
 * La mejor mira (mayor `tier`) entre las que se tienen y valen para el arma; 'iron' si no hay ninguna.
 * @param {string} weaponId
 * @param {Record<string, boolean> | null | undefined} owned
 */
export function bestSight(weaponId, owned) {
  const list = compatibleSights(weaponId);
  let best = 'iron';
  let bestTier = 0;
  if (!owned) return best;
  for (let i = 0; i < list.length; i++) {
    const id = list[i];
    if (owned[id] && SIGHTS[id].tier > bestTier) {
      best = id;
      bestTier = SIGHTS[id].tier;
    }
  }
  return best;
}

/**
 * Siguiente mira de la rotación [hierro, ...compatibles que se tienen] tras `current` (tecla de cambio de mira).
 * @param {string} weaponId
 * @param {Record<string, boolean> | null | undefined} owned
 * @param {string} current
 */
export function nextSight(weaponId, owned, current) {
  const list = compatibleSights(weaponId);
  // Rotación sin asignar: se recorre la lista a partir de la posición de la actual
  const startIdx = current === 'iron' ? -1 : list.indexOf(current);
  for (let step = 1; step <= list.length + 1; step++) {
    const idx = startIdx + step;
    if (idx >= list.length) return 'iron';
    if (owned && owned[list[idx]]) return list[idx];
  }
  return 'iron';
}

const DEG = Math.PI / 180;
/**
 * FOV vertical resultante de ampliar `fovDeg` por `magnification` aumentos (relación de tangentes, como una óptica).
 * @param {number} fovDeg
 * @param {number} magnification
 */
export function fovForMagnification(fovDeg, magnification) {
  const m = Math.max(1, magnification);
  return 2 * datan(dtan((fovDeg * DEG) / 2) / m) / DEG;
}

/** FOV de partida sobre el que se calculan los aumentos de las ópticas (el de primera persona de fábrica). */
export const SIGHT_BASE_FOV = 78;

/**
 * FOV objetivo al apuntar con una mira:
 * - hierro y punto rojo: el FOV de apuntado del arma (adsFov);
 * - holográfica: el del arma ampliado 1.25x;
 * - ópticas: SIGHT_BASE_FOV ampliado por sus aumentos (nunca más ancho que el del arma).
 * @param {string} sightId
 * @param {number} weaponAdsFov
 */
export function adsFovForSight(sightId, weaponAdsFov) {
  const s = SIGHTS[sightId] || SIGHTS.iron;
  if (s.magnification <= 1) return weaponAdsFov;
  if (!s.scope) return fovForMagnification(weaponAdsFov, s.magnification);
  return Math.min(weaponAdsFov, fovForMagnification(SIGHT_BASE_FOV, s.magnification));
}

/**
 * Los dos niveles de zoom del francotirador: el de siempre y uno más lejano. Alternan con la tecla de zoom.
 */
/** Aumentos de la telescópica de cazador (francotirador clásico): 3x, 6x y 9x con la tecla de zoom. */
export const HUNTER_SCOPE_ZOOMS = Object.freeze([3, 6, 9].map((m) => Object.freeze({ fov: fovForMagnification(SIGHT_BASE_FOV, m), label: `${m}X` })));

/**
 * Tiempo de apuntado de un arma con una mira: el del arma más el extra de la mira (ms).
 * @param {number} weaponAdsMs
 * @param {string} sightId
 */
export function adsTimeWithSight(weaponAdsMs, sightId) {
  return weaponAdsMs + (SIGHTS[sightId]?.adsTimeAddMs || 0);
}

export const SNIPER_ZOOMS = Object.freeze([
  Object.freeze({ fov: 22, label: '8X' }),
  Object.freeze({ fov: 11, label: '16X' })
]);
