// shared/weaponVariants.js
// Catálogo de variantes visuales (apariencias) por ranura de arma. Solo datos: lo usan el cliente (selector del
// lobby y fábrica de modelos) y el servidor (validación de la elección de cada jugador, que viaja en la red para
// que todos vean la apariencia que eligió cada uno). Las variantes NO cambian la balística: solo el modelo.
//
// Fuentes ("source"):
//   - v1:    generadores procedurales de "Modelos 3D/Armas v1" (armasV1.js; el aspecto original del juego)
//   - v2:    generadores procedurales de "Modelos 3D/Armas v2" (idéntico a "Armas v3"), portados a armasV2/
//   - glb:   modelos de época del repo CocoraStrike optimizados en client/assets/models/weapons
//   - melee: armas blancas de "Modelos 3D/Armas V1_cuerpo_acuerpo", portadas a armasMelee/
//   - cafetero: machete cafetero procedural del juego
// @ts-check

/** @typedef {{ id: string, label: string, source: 'v1' | 'v2' | 'glb' | 'melee' | 'cafetero', ref?: string, size?: number }} WeaponVariant */

/** @returns {WeaponVariant} */
const melee = (ref, label) => ({ id: `melee:${ref}`, label, source: 'melee', ref });

/** @type {Readonly<Record<string, readonly WeaponVariant[]>>} */
export const WEAPON_VARIANTS = Object.freeze(/** @type {Record<string, readonly WeaponVariant[]>} */ ({
  fists: Object.freeze([
    { id: 'cafetero', label: 'Machete cafetero (clásico)', source: 'cafetero' },
    { id: 'glb:combat_knife', label: 'Cuchillo de combate (época)', source: 'glb', ref: 'combat_knife' },
    melee('rula-cafetera', 'Rula cafetera clásica'),
    melee('peinilla-llanera', 'Peinilla llanera'),
    melee('barrilete', 'Machete barrilete · barrigón'),
    melee('corvo-andino', 'Corvo andino boyacense'),
    melee('pata-de-cabra', 'Machete pata de cabra'),
    melee('canero', 'Cañero Rioblanco'),
    melee('arrieria', 'Machete curvo de arriería'),
    melee('peinilla-gala', 'Peinilla de gala tricolor'),
    melee('tactico-selvatico', 'Machete táctico selvático'),
    melee('ancestral', 'Machete ancestral forjado'),
    melee('cuchillo-monte', 'Cuchillo de monte · arriero'),
    melee('cuchillo-tactico', 'Cuchillo táctico militar'),
    melee('punal-cuerno', 'Puñal artesanal de cuerno'),
    melee('karambit', 'Karambit · garra')
  ]),
  pistol: Object.freeze([
    { id: 'glb:pistol_9mm', label: 'Pistola 9 mm (época)', source: 'glb', ref: 'pistol_9mm' },
    { id: 'v2:pistola-9mm', label: 'Pistola 9 mm detallada (v2)', source: 'v2', ref: 'pistola-9mm' },
    { id: 'v1', label: 'Pistola clásica (v1)', source: 'v1' }
  ]),
  revolver: Object.freeze([
    { id: 'glb:revolver_38', label: 'Revólver .38 (época)', source: 'glb', ref: 'revolver_38' },
    { id: 'v2:revolver-357', label: 'Revólver .357 detallado (v2)', source: 'v2', ref: 'revolver-357' },
    { id: 'v1', label: 'Revólver clásico (v1)', source: 'v1' }
  ]),
  shotgun: Object.freeze([
    { id: 'glb:shotgun', label: 'Escopeta de corredera (época)', source: 'glb', ref: 'shotgun' },
    { id: 'v2:escopeta-12g', label: 'Escopeta 12G detallada (v2)', source: 'v2', ref: 'escopeta-12g' },
    { id: 'v1', label: 'Escopeta clásica (v1)', source: 'v1' }
  ]),
  smg: Object.freeze([
    { id: 'glb:smg', label: 'Subfusil (época)', source: 'glb', ref: 'smg' },
    { id: 'v2:subfusil-mp9', label: 'Subfusil MP-9 detallado (v2)', source: 'v2', ref: 'subfusil-mp9' },
    { id: 'v1', label: 'Subfusil clásico (v1)', source: 'v1' }
  ]),
  // Rifle de asalto M4-T (5.56): modelos de M4. Antes salía por defecto el AKM, que es el fusil de abajo
  assault_rifle: Object.freeze([
    { id: 'glb:m4_carbine', label: 'Carabina M4 (repo)', source: 'glb', ref: 'm4_carbine' },
    { id: 'v2:rifle-m4t', label: 'Rifle M4-T detallado (v2)', source: 'v2', ref: 'rifle-m4t' },
    { id: 'v1', label: 'Rifle de asalto clásico (v1)', source: 'v1' }
  ]),
  // Fusil clásico AK-M (7.62) con las variantes de época FAL y Galil
  rifle: Object.freeze([
    { id: 'glb:akm', label: 'AKM (época)', source: 'glb', ref: 'akm' },
    { id: 'glb:fal', label: 'FAL (época)', source: 'glb', ref: 'fal' },
    { id: 'glb:galil', label: 'Galil (época)', source: 'glb', ref: 'galil' },
    { id: 'v2:fusil-akm', label: 'Fusil AK-M detallado (v2)', source: 'v2', ref: 'fusil-akm' },
    { id: 'v1', label: 'Rifle clásico (v1)', source: 'v1' }
  ]),
  sniper: Object.freeze([
    { id: 'glb:sniper_338', label: 'Francotirador .338 (repo)', source: 'glb', ref: 'sniper_338' },
    { id: 'v2:francotirador-338', label: 'Francotirador .338 detallado (v2)', source: 'v2', ref: 'francotirador-338' },
    { id: 'v1', label: 'Francotirador clásico (v1)', source: 'v1' }
  ]),
  // Armas pesadas (tecla 3, con las de dos manos): un modelo cada una
  lmg_m60: Object.freeze([{ id: 'glb:m60', label: 'Ametralladora M60 (época)', source: 'glb', ref: 'm60' }]),
  hmg_m2: Object.freeze([{ id: 'glb:m2_50cal', label: 'Ametralladora M2 .50 (época)', source: 'glb', ref: 'm2_50cal' }]),
  rocket_launcher: Object.freeze([{ id: 'v2:lanzacohetes', label: 'Lanzacohetes HEAT 66 mm (v2)', source: 'v2', ref: 'lanzacohetes', size: 0.95 }]),
  javelin: Object.freeze([{ id: 'glb:javelin', label: 'Lanzamisiles Javelin (Meshy)', source: 'glb', ref: 'javelin', size: 1.2 }]),
  mortar_60mm: Object.freeze([{ id: 'glb:mortar_60mm', label: 'Mortero 60 mm (época)', source: 'glb', ref: 'mortar_60mm' }]),
  tatuco: Object.freeze([{ id: 'glb:tatuco', label: 'Tatuco (época)', source: 'glb', ref: 'tatuco' }]),
  // Explosivos lanzables (tecla 4): el tipo en mano es la variante elegida; su comportamiento está en
  // EXPLOSIVES (shared/config.js) con el mismo id
  throwable: Object.freeze([
    { id: 'v2:granada-fragmentacion', label: 'Granada de fragmentación M67 (v2)', source: 'v2', ref: 'granada-fragmentacion', size: 0.12 },
    { id: 'glb:grenade', label: 'Granada (época)', source: 'glb', ref: 'grenade' },
    { id: 'v2:granada-aturdidora', label: 'Granada aturdidora (v2)', source: 'v2', ref: 'granada-aturdidora', size: 0.14 },
    { id: 'v2:granada-humo', label: 'Granada de humo M18 (v2)', source: 'v2', ref: 'granada-humo', size: 0.15 },
    { id: 'v2:bomba-tubo', label: 'Bomba de tubo con temporizador (v2)', source: 'v2', ref: 'bomba-tubo', size: 0.28 },
    { id: 'v2:bomba-mochila', label: 'Carga satchel (v2)', source: 'v2', ref: 'bomba-mochila', size: 0.36 },
    { id: 'v2:casera-tuberia', label: 'Bomba casera de tubería (v2)', source: 'v2', ref: 'casera-tuberia', size: 0.26 },
    { id: 'v2:casera-cinta', label: 'Carga improvisada con cinta (v2)', source: 'v2', ref: 'casera-cinta', size: 0.24 },
    { id: 'v2:molotov', label: 'Cóctel molotov (v2)', source: 'v2', ref: 'molotov', size: 0.3 },
    { id: 'glb:landmine', label: 'Mina antipersonal (época)', source: 'glb', ref: 'landmine' }
  ])
}));

/**
 * Explosivos y armas pesadas en una sola lista, para la pestaña «Arsenal» del lobby. Ya se recogen en el mapa y se
 * usan en partida (ranuras de armas pesadas y de lanzables); aquí solo se listan para verlos de cerca.
 * @type {readonly WeaponVariant[]}
 */
export const ARSENAL_PREVIEW_ONLY = Object.freeze(/** @type {WeaponVariant[]} */ ([
  { id: 'v2:granada-fragmentacion', label: 'Granada de fragmentación M67 (v2)', source: 'v2', ref: 'granada-fragmentacion' },
  { id: 'v2:granada-aturdidora', label: 'Granada aturdidora (v2)', source: 'v2', ref: 'granada-aturdidora' },
  { id: 'v2:granada-humo', label: 'Granada de humo M18 (v2)', source: 'v2', ref: 'granada-humo' },
  { id: 'v2:bomba-tubo', label: 'Bomba de tubo con temporizador (v2)', source: 'v2', ref: 'bomba-tubo' },
  { id: 'v2:bomba-mochila', label: 'Carga satchel (v2)', source: 'v2', ref: 'bomba-mochila' },
  { id: 'v2:lanzacohetes', label: 'Lanzacohetes HEAT 66 mm (v2)', source: 'v2', ref: 'lanzacohetes' },
  { id: 'v2:casera-tuberia', label: 'Bomba casera de tubería (v2)', source: 'v2', ref: 'casera-tuberia' },
  { id: 'v2:casera-cinta', label: 'Carga improvisada con cinta (v2)', source: 'v2', ref: 'casera-cinta' },
  { id: 'v2:molotov', label: 'Cóctel molotov (v2)', source: 'v2', ref: 'molotov' },
  { id: 'glb:grenade', label: 'Granada (época)', source: 'glb', ref: 'grenade' },
  { id: 'glb:landmine', label: 'Mina antipersonal (época)', source: 'glb', ref: 'landmine' },
  { id: 'glb:tatuco', label: 'Tatuco (época)', source: 'glb', ref: 'tatuco' },
  { id: 'glb:mortar_60mm', label: 'Mortero 60 mm (época)', source: 'glb', ref: 'mortar_60mm' },
  { id: 'glb:m60', label: 'Ametralladora M60 (época)', source: 'glb', ref: 'm60' },
  { id: 'glb:m2_50cal', label: 'Ametralladora M2 .50 (época)', source: 'glb', ref: 'm2_50cal' }
]));

export const WEAPON_VARIANT_SLOTS = Object.freeze(Object.keys(WEAPON_VARIANTS));

/** Apariencia por defecto de cada ranura (la primera de su lista). */
export const DEFAULT_WEAPON_SKINS = Object.freeze(
  Object.fromEntries(WEAPON_VARIANT_SLOTS.map((slot) => [slot, WEAPON_VARIANTS[slot][0].id]))
);

/**
 * @param {string} slot
 * @param {string} variantId
 * @returns {WeaponVariant | null}
 */
export function getWeaponVariant(slot, variantId) {
  return WEAPON_VARIANTS[slot]?.find((v) => v.id === variantId) || null;
}

/**
 * Normaliza la elección de un jugador: ranuras conocidas y variantes válidas; lo demás vuelve al valor por defecto.
 * Es lo que aplica el servidor a lo que llega por red.
 * @param {unknown} input
 * @returns {Record<string, string>}
 */
export function sanitizeWeaponSkins(input) {
  /** @type {Record<string, string>} */
  const out = { ...DEFAULT_WEAPON_SKINS };
  if (!input || typeof input !== 'object') return out;
  for (const slot of WEAPON_VARIANT_SLOTS) {
    const v = /** @type {Record<string, unknown>} */ (input)[slot];
    if (typeof v === 'string' && getWeaponVariant(slot, v)) out[slot] = v;
  }
  return out;
}
