// shared/suppressor.js
// Silenciador (accesorio de botín). Quien lo recoge lo guarda en sus accesorios (p.attachments.suppressor) y se
// enrosca solo en las armas que lo admiten; con la tecla U se pone o se quita. Un disparo silenciado suena bajo y
// sordo, se oye mucho más cerca y no da fogonazo (el trazador y el impacto siguen). No cambia el daño ni el alcance.

export const SUPPRESSOR_LOOT_TYPE = 'suppressor';

/**
 * Armas con rosca para silenciador: solo la pistola y el subfusil (9 mm subsónico, donde el silenciador sí apaga el
 * disparo). Los fusiles, el francotirador, el revólver, la escopeta y las pesadas no lo admiten.
 */
export const SUPPRESSIBLE_WEAPONS = Object.freeze(['pistol', 'smg']);
const SUPPRESSIBLE = new Set(SUPPRESSIBLE_WEAPONS);

/** @param {string} weaponId */
export const canSuppress = (weaponId) => SUPPRESSIBLE.has(weaponId);

/**
 * ¿Sale silenciado este disparo? Hace falta tener el silenciador, llevarlo puesto y un arma que lo admita.
 * @param {Record<string, boolean> | null | undefined} attachments accesorios del jugador
 * @param {string} weaponId
 * @param {boolean} [fitted] si lo lleva puesto (el cliente lo avisa en cada disparo)
 */
export function isShotSuppressed(attachments, weaponId, fitted = true) {
  return Boolean(fitted && attachments?.suppressor && SUPPRESSIBLE.has(weaponId));
}

/** Copias garantizadas en el mapa y parte del botín al azar que son silenciadores. */
export const SUPPRESSOR_LOOT_COPIES = 4;
export const SUPPRESSOR_LOOT_SHARE = 0.035;

/** Distancia máxima a la que se oye un disparo silenciado (m; antes 70); sin silenciador son 220 (380 el francotirador). */
export const SUPPRESSED_MAX_HEAR = 90;

/** Entrada de LOOT_TYPES (se mezcla en shared/config.js). */
export const SUPPRESSOR_LOOT = Object.freeze({
  id: SUPPRESSOR_LOOT_TYPE,
  label: 'Silenciador',
  color: '#94a3b8',
  pickupRadius: 1.7,
  autoPickup: false
});
