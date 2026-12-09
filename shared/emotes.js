// shared/emotes.js
// Gestos (bailes y demás) que cualquier personaje puede hacer en partida (también en práctica). Los clips salen de
// client/assets/models/characters/emotes.anim.glb (tools/build_emote_anims.mjs) y se adaptan a cada cuerpo.
// En red el gesto viaja como campo frío del jugador: "id#n" (n cuenta las veces, así repetir el mismo gesto se nota).
// @ts-check

/**
 * id: el que viaja en red; clip: nombre en emotes.anim.glb; loop: se repite hasta cancelarlo (si no, dura `seconds`);
 * prop: objeto en la mano mientras dura ('cigar' | null); propFrom/litFrom: segundo del clip en que aparece y en que se
 * enciende; exhales: tramos [desde, hasta] (s del clip) en que sale humo de la boca.
 */
export const EMOTES = Object.freeze([
  Object.freeze({ id: 'salsa', label: 'Salsa caleña', icon: '💃', clip: 'emote_salsa', loop: true, seconds: 7.9, prop: null }),
  Object.freeze({ id: 'vallenato', label: 'Vallenato', icon: '🪗', clip: 'emote_vallenato', loop: true, seconds: 7.9, prop: null }),
  Object.freeze({ id: 'caballito', label: 'El caballito', icon: '🐴', clip: 'emote_caballito', loop: true, seconds: 10.1, prop: null }),
  // Saca el porro (0,8 s), se lo lleva a la boca y lo prende (2,6 s), calada, cabeza atrás botando el humo, segunda
  // calada y otra bocanada al final (se queda en el último fotograma mientras sale)
  Object.freeze({
    id: 'porro', label: 'Echarse un porro', icon: '🌿', clip: 'emote_fumar', loop: false, seconds: 11.2, prop: 'cigar',
    propFrom: 0.8, litFrom: 2.6, exhales: Object.freeze([Object.freeze([4.6, 6.7]), Object.freeze([9.4, 11.2])])
  }),
  Object.freeze({ id: 'raya', label: 'Meterse una raya', icon: '❄️', clip: 'emote_raya', loop: false, seconds: 5.9, prop: null })
]);

/** @type {Map<string, (typeof EMOTES)[number]>} */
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

/**
 * Lo que impide empezar un gesto o lo corta si ya está en curso, con la misma regla en el cliente (player/emotes.js) y
 * en el servidor (server/room/playerActions.js): como moverse o disparar, curarse, reanimar, recargar, el arma
 * emplazada (mortero, tatuco, M2), lanzar o poner un explosivo y manejar un dron cortan el baile y no dejan empezarlo.
 * Devuelve el motivo o null si se puede bailar.
 * @param {{ alive?: boolean, ground?: boolean, swimming?: boolean, sliding?: boolean, crouching?: boolean,
 *   prone?: boolean, healing?: boolean, reloading?: boolean, reviving?: boolean, deployed?: boolean,
 *   mounted?: boolean, throwing?: boolean, drone?: boolean }} s
 * @returns {string | null}
 */
export function emoteBlocker(s) {
  if (!s.alive) return 'dead';
  if (!s.ground) return 'air';
  if (s.swimming) return 'swim';
  if (s.sliding) return 'slide';
  if (s.crouching) return 'crouch';
  if (s.prone) return 'prone';
  if (s.healing) return 'heal';
  if (s.reviving) return 'revive';
  if (s.reloading) return 'reload';
  if (s.deployed) return 'deployed';
  if (s.mounted) return 'mount';
  if (s.throwing) return 'throw';
  if (s.drone) return 'drone';
  return null;
}
