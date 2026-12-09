// shared/emotes.js
// Gestos (bailes y demás) que cualquier personaje puede hacer en partida (también en práctica). Los clips salen de
// client/assets/models/characters/emotes.anim.glb (tools/build_emote_anims.mjs) y se adaptan a cada cuerpo.
// En red el gesto viaja como campo frío del jugador: "id#n" (n cuenta las veces, así repetir el mismo gesto se nota).
// @ts-check

/**
 * id: el que viaja en red; clip: nombre en emotes.anim.glb; loop: se repite hasta cancelarlo (si no, dura `seconds`);
 * prop: objeto en la mano mientras dura ('cigar' | null).
 */
export const EMOTES = Object.freeze([
  Object.freeze({ id: 'salsa', label: 'Salsa caleña', icon: '💃', clip: 'emote_salsa', loop: true, seconds: 7.9, prop: null }),
  Object.freeze({ id: 'vallenato', label: 'Vallenato', icon: '🪗', clip: 'emote_vallenato', loop: true, seconds: 7.9, prop: null }),
  Object.freeze({ id: 'caballito', label: 'El caballito', icon: '🐴', clip: 'emote_caballito', loop: true, seconds: 10.1, prop: null }),
  Object.freeze({ id: 'porro', label: 'Echarse un porro', icon: '🌿', clip: 'emote_fumar', loop: false, seconds: 6.9, prop: 'cigar' }),
  Object.freeze({ id: 'raya', label: 'Meterse una raya', icon: '❄️', clip: 'emote_raya', loop: false, seconds: 5.9, prop: null })
]);

const BY_ID = new Map(EMOTES.map((e) => [e.id, e]));

/** @param {unknown} id */
export function getEmote(id) {
  return typeof id === 'string' ? BY_ID.get(id) || null : null;
}

/** Valor de red "id#n" -> definición del gesto (o null). */
export function parseEmoteField(value) {
  if (typeof value !== 'string' || !value) return null;
  const hash = value.indexOf('#');
  return getEmote(hash >= 0 ? value.slice(0, hash) : value);
}

/** Velocidad horizontal (m/s) a partir de la cual el gesto se corta (moverse lo cancela). */
export const EMOTE_CANCEL_SPEED = 1.2;
