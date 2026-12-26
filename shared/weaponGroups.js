// shared/weaponGroups.js
// Ranuras del personaje (tecla de cada una):
//   1. Cuerpo a cuerpo: el machete o el arma blanca que se haya recogido (cambia su apariencia).
//   2. Una mano (secundaria): una pistola, el revólver o la escopeta recortada.
//   3 y 4. Dos armas principales (dos manos / pesada): escopetas, subfusil, fusiles, francotiradores, ametralladoras,
//      lanzacohetes y Javelin. Cada una se queda en la tecla en que entró (orden de recogida: syncPrimaries).
//   5. Bombas: cualquier tipo de explosivo lanzable, cada uno hasta su maxCarry (shared/config.js EXPLOSIVES).
// Recoger a mano un arma de un grupo lleno suelta una de las que se llevaban (rust/cocora-sala/src/botin.rs); al pasar por
// encima no se cambia. La práctica y el modo por equipos con «Arsenal completo» dan todas las armas (p.fullArsenal) y no tienen
// esta regla.
// @ts-check

export const ONE_HAND_WEAPON_IDS = Object.freeze(['pistol', 'revolver', 'sawed_off', 'burst_pistol', 'rapid_pistol']);
export const TWO_HAND_WEAPON_IDS = Object.freeze([
  'shotgun',
  'smg',
  'assault_rifle',
  'rifle',
  'sniper',
  'burst_rifle',
  'battle_rifle',
  'drum_shotgun',
  'heavy_sniper',
  'lmg_m60',
  'hmg_m2',
  'rocket_launcher',
  'javelin'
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

/** Armas principales que se pueden llevar a la vez (teclas 3 y 4). */
export const PRIMARY_SLOT_COUNT = 2;

/**
 * @typedef {{ weapons?: Record<string, { unlocked?: boolean }>, primaries?: (string | null)[], equipped?: string,
 *   fullArsenal?: boolean }} WeaponCarrier
 */

/**
 * Ranuras de las armas principales en orden de recogida: cada una sigue en su ranura mientras se lleve; la que se
 * suelta deja su hueco y la siguiente que se recoge entra en él (si llegan varias a la vez, en el orden del catálogo).
 * Actualiza y devuelve `p.primaries` (siempre PRIMARY_SLOT_COUNT entradas; null = vacía). Con todo el arsenal solo
 * caben las dos primeras.
 * @param {WeaponCarrier} p
 * @returns {(string | null)[]}
 */
export function syncPrimaries(p) {
  const prev = Array.isArray(p.primaries) ? p.primaries : [];
  const has = (/** @type {string | null | undefined} */ id) => Boolean(id) && TWO_HAND_WEAPON_IDS.includes(/** @type {string} */ (id)) && Boolean(p.weapons?.[/** @type {string} */ (id)]?.unlocked);
  /** @type {(string | null)[]} */
  const out = [];
  for (let i = 0; i < PRIMARY_SLOT_COUNT; i++) out.push(has(prev[i]) && !out.includes(prev[i]) ? prev[i] : null);
  for (const id of TWO_HAND_WEAPON_IDS) {
    if (!has(id) || out.includes(id)) continue;
    const free = out.indexOf(null);
    if (free < 0) break;
    out[free] = id;
  }
  p.primaries = out;
  return out;
}

/**
 * Arma principal de la tecla 3 (index 0) o 4 (index 1), o null. Con todo el arsenal (práctica, «Arsenal completo») no
 * hay ranuras fijas: la 3 es la principal en la mano (o la primera) y la 4 la anterior de la lista.
 * @param {WeaponCarrier} p
 * @param {number} index
 * @returns {string | null}
 */
export function primaryInSlot(p, index) {
  if (p.fullArsenal) {
    const owned = TWO_HAND_WEAPON_IDS.filter((id) => p.weapons?.[id]?.unlocked);
    if (owned.length === 0) return null;
    const cur = Math.max(0, owned.indexOf(/** @type {string} */ (p.equipped)));
    return index === 0 ? owned[cur] : owned.length > 1 ? owned[(cur - 1 + owned.length) % owned.length] : null;
  }
  return syncPrimaries(p)[index] ?? null;
}

/**
 * Otra arma que el jugador ya lleva en el grupo de `type` (la que habría que soltar para llevar `type`), o null.
 * Principales: solo con las dos ranuras llenas; se cambia la que está en la mano o, si en la mano va otra cosa, la de
 * la tecla 3. Sin regla para quien tiene todo el arsenal (práctica, «Arsenal completo»).
 * @param {WeaponCarrier} p
 * @param {string} type
 * @returns {string | null}
 */
export function weaponHeldInGroup(p, type) {
  if (p.fullArsenal) return null;
  const group = weaponGroupOf(type);
  if (group === 'twoHand') {
    const others = syncPrimaries(p).filter((id) => id && id !== type);
    if (others.length < PRIMARY_SLOT_COUNT) return null;
    return others.includes(/** @type {string} */ (p.equipped)) ? /** @type {string} */ (p.equipped) : others[0];
  }
  for (const id of idsOfGroup(group)) {
    if (id !== type && p.weapons?.[id]?.unlocked) return id;
  }
  return null;
}
