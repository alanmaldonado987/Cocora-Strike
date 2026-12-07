// shared/weaponGroups.js
// Ranuras del personaje: solo se lleva UN arma de cada grupo, más las bombas.
//   1. Cuerpo a cuerpo: el machete o el arma blanca que se haya recogido (cambia su apariencia).
//   2. Una mano: pistola o revólver.
//   3. Dos manos / pesada: escopeta, subfusil, fusiles, francotirador, ametralladoras, lanzacohetes, Javelin y morteros.
//   4. Bombas: cualquier tipo de explosivo lanzable, cada uno hasta su maxCarry (shared/config.js EXPLOSIVES).
// Recoger a mano un arma de un grupo ocupado suelta la que se llevaba (server/room/loot.js); al pasar por encima no
// se cambia. La práctica y el modo por equipos con «Arsenal completo» dan todas las armas (p.fullArsenal) y no tienen
// esta regla.
// @ts-check

export const ONE_HAND_WEAPON_IDS = Object.freeze(['pistol', 'revolver']);
export const TWO_HAND_WEAPON_IDS = Object.freeze([
  'shotgun',
  'smg',
  'assault_rifle',
  'rifle',
  'sniper',
  'lmg_m60',
  'hmg_m2',
  'rocket_launcher',
  'javelin',
  'mortar_60mm',
  'tatuco'
]);

/** Grupo de un arma: 'melee', 'oneHand', 'twoHand', 'throwable' o null. */
export function weaponGroupOf(type) {
  if (type === 'fists' || type === 'melee') return 'melee';
  if (ONE_HAND_WEAPON_IDS.includes(type)) return 'oneHand';
  if (TWO_HAND_WEAPON_IDS.includes(type)) return 'twoHand';
  if (type === 'throwable') return 'throwable';
  return null;
}

/** Ids de las armas de fuego de un grupo (una o dos manos). */
function idsOfGroup(group) {
  return group === 'oneHand' ? ONE_HAND_WEAPON_IDS : group === 'twoHand' ? TWO_HAND_WEAPON_IDS : [];
}

/**
 * Otra arma que el jugador ya lleva en el grupo de `type` (la que habría que soltar para llevar `type`), o null.
 * Sin regla para quien tiene todo el arsenal (práctica, «Arsenal completo»).
 * @param {{ weapons?: Record<string, { unlocked?: boolean }>, fullArsenal?: boolean }} p
 * @param {string} type
 * @returns {string | null}
 */
export function weaponHeldInGroup(p, type) {
  if (p.fullArsenal) return null;
  for (const id of idsOfGroup(weaponGroupOf(type))) {
    if (id !== type && p.weapons?.[id]?.unlocked) return id;
  }
  return null;
}
