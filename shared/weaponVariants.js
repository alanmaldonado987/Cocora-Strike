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

/** @typedef {{ id: string, label: string, source: 'v1' | 'v2' | 'glb' | 'melee' | 'cafetero', ref?: string, size?: number, factoryScope?: string }} WeaponVariant  (factoryScope: id de la mira de fábrica que trae el arma, p. ej. 'hunter_scope') */

/** @type {Readonly<Record<string, readonly WeaponVariant[]>>} */
export const WEAPON_VARIANTS = Object.freeze(/** @type {Record<string, readonly WeaponVariant[]>} */ ({
  // Una sola versión por arma (modelos de packs CC0, tools/import_cc0_weapon.mjs; catálogo en cocoraAssets.js)
  // Armas blancas: el machete (por defecto) y los dos cuchillos de los packs de primera persona de DJMaesen (su modelo
  // suelto en weapons/, tools/import_fp_pack.mjs "melee.export"; en la mano, su pack: client/js/player/fpMelee.js)
  fists: Object.freeze([
    { id: 'cafetero', label: 'Machete cafetero', source: 'cafetero' },
    { id: 'glb:knife_tactical', label: 'Cuchillo táctico', source: 'glb', ref: 'knife_tactical' },
    { id: 'glb:knife_combat', label: 'Cuchillo de combate', source: 'glb', ref: 'knife_combat' }
  ]),
  pistol: Object.freeze([{ id: 'glb:makarov', label: 'Pistola Makarov PM', source: 'glb', ref: 'makarov' }]),
  revolver: Object.freeze([{ id: 'glb:revolver_357', label: 'Revólver .357 Magnum', source: 'glb', ref: 'revolver_357' }]),
  shotgun: Object.freeze([{ id: 'glb:shotgun_870', label: 'Escopeta de corredera 870', source: 'glb', ref: 'shotgun_870' }]),
  smg: Object.freeze([{ id: 'glb:mp5', label: 'Subfusil HK MP5', source: 'glb', ref: 'mp5' }]),
  assault_rifle: Object.freeze([{ id: 'glb:m4a1', label: 'Carabina M4A1', source: 'glb', ref: 'm4a1' }]),
  rifle: Object.freeze([{ id: 'glb:ak47', label: 'Fusil AK-47', source: 'glb', ref: 'ak47' }]),
  sniper: Object.freeze([{ id: 'glb:awm', label: 'Francotirador AWM .338', source: 'glb', ref: 'awm', factoryScope: 'hunter_scope' }]),
  // Armas pesadas (tecla 8): un modelo cada una
  lmg_m60: Object.freeze([{ id: 'glb:m249', label: 'Ametralladora M249', source: 'glb', ref: 'm249' }]),
  hmg_m2: Object.freeze([{ id: 'glb:m2_50cal', label: 'Ametralladora M2 .50', source: 'glb', ref: 'm2_50cal' }]),
  rocket_launcher: Object.freeze([{ id: 'glb:rpg7', label: 'Lanzacohetes RPG-7', source: 'glb', ref: 'rpg7', size: 0.95 }]),
  javelin: Object.freeze([{ id: 'glb:javelin', label: 'Lanzamisiles Javelin', source: 'glb', ref: 'javelin', size: 1.2 }]),
  mortar_60mm: Object.freeze([{ id: 'glb:mortar_60mm', label: 'Mortero 60 mm', source: 'glb', ref: 'mortar_60mm' }]),
  tatuco: Object.freeze([{ id: 'glb:tatuco', label: 'Tatuco', source: 'glb', ref: 'tatuco' }]),
  // Explosivos lanzables (tecla 9): el tipo en mano es la variante elegida; su comportamiento está en
  // EXPLOSIVES (shared/config.js) con el mismo id (los ids conservan su nombre histórico)
  throwable: Object.freeze([
    { id: 'v2:granada-fragmentacion', label: 'Granada de fragmentación', source: 'glb', ref: 'grenade_frag', size: 0.1 },
    { id: 'v2:granada-aturdidora', label: 'Granada aturdidora', source: 'glb', ref: 'flashbang', size: 0.13 },
    { id: 'v2:granada-humo', label: 'Granada de humo M18', source: 'glb', ref: 'smoke_m18', size: 0.15 },
    { id: 'v2:bomba-tubo', label: 'Bomba de tubo', source: 'glb', ref: 'pipe_bomb', size: 0.25 },
    { id: 'v2:bomba-mochila', label: 'Carga C4', source: 'glb', ref: 'c4', size: 0.22 },
    { id: 'v2:molotov', label: 'Cóctel molotov', source: 'glb', ref: 'molotov', size: 0.24 },
    { id: 'glb:landmine', label: 'Mina Claymore', source: 'glb', ref: 'claymore', size: 0.24 }
  ])
}));

/**
 * Explosivos y armas pesadas en una sola lista, para la pestaña «Arsenal» del lobby. Ya se recogen en el mapa y se
 * usan en partida (ranuras de armas pesadas y de lanzables); aquí solo se listan para verlos de cerca.
 * @type {readonly WeaponVariant[]}
 */
export const ARSENAL_PREVIEW_ONLY = Object.freeze(/** @type {WeaponVariant[]} */ ([
  ...WEAPON_VARIANTS.throwable,
  ...['lmg_m60', 'hmg_m2', 'rocket_launcher', 'javelin', 'mortar_60mm', 'tatuco'].flatMap((slot) => WEAPON_VARIANTS[slot])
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
