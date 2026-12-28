// shared/emotes.js
// Gestos (bailes y demás) que cualquier personaje puede hacer en partida (también en práctica). Los clips salen de
// client/assets/models/characters/emotes.anim.glb (tools/build_emote_anims.mjs) y se adaptan a cada cuerpo.
// En red el gesto viaja como campo frío del jugador: "id#n" (n cuenta las veces, así repetir el mismo gesto se nota).
// @ts-check

/**
 * id: el que viaja en red; clip: nombre en emotes.anim.glb; loop: se repite hasta cancelarlo (si no, dura `seconds`);
 * prop: objeto en la mano mientras dura ('cigar' | null); propFrom/litFrom: segundo del clip en que aparece y en que se
 * enciende; drags: tramos en que se lo lleva a los labios (caladas); exhales: tramos [desde, hasta] (s del clip) en que sale humo de la boca.
 */
export const EMOTES = Object.freeze([
  Object.freeze({ id: 'salsa', label: 'Salsa caleña', icon: '💃', clip: 'emote_salsa', loop: true, seconds: 7.9, prop: null }),
  Object.freeze({ id: 'vallenato', label: 'Vallenato', icon: '🪗', clip: 'emote_vallenato', loop: true, seconds: 7.9, prop: null }),
  Object.freeze({ id: 'caballito', label: 'El caballito', icon: '🐴', clip: 'emote_caballito', loop: true, seconds: 10.1, prop: null }),
  // Saca el porro (0,8 s), se lo lleva a la boca y lo prende (2,6 s), calada, cabeza atrás botando el humo, segunda
  // calada y otra bocanada al final (se queda en el último fotograma mientras sale)
  Object.freeze({
    id: 'porro', label: 'Echarse un porro', icon: '🌿', clip: 'emote_fumar', loop: false, seconds: 11.2, prop: 'cigar',
    propFrom: 0.8, litFrom: 2.6, drags: Object.freeze([Object.freeze([2.5, 4.3]), Object.freeze([8, 9.1])]), exhales: Object.freeze([Object.freeze([4.8, 6.7]), Object.freeze([9.6, 11.2])])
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
 * Pedir un gesto y que cliente y servidor estén de acuerdo, sin ventanas de tiempo (con Wi-Fi, una cola de pasos
 * atrasada o un fotograma largo, una ventana fija cortaba bailes válidos): el cliente manda con el gesto el número de su
 * último paso de entrada (`seq`, PLAYER_EMOTE). El servidor lo deja en espera hasta haber simulado ese paso
 * (`p.lastProcessedSeq >= seq`: su estado ya es el que tenía el cliente al pedirlo) y entonces mira una sola vez si algo
 * lo impide (emoteBlocker). EMOTE_PENDING_MAX_MS es solo un tope de seguridad por si ese paso no llega nunca.
 */
export const EMOTE_PENDING_MAX_MS = 1500;

/**
 * Clientes sin `seq` (anteriores): el servidor espera este tiempo (ms) a que deje de impedirlo algo, como antes.
 */
export const EMOTE_START_GRACE_MS = 200;

/**
 * Tope de seguridad del cliente (ms): si el servidor nunca llega a contestar (no avanza `lastSeq`), el gesto se corta.
 * Normalmente decide el número de paso (emoteServerVerdict).
 */
export const EMOTE_CONFIRM_SAFETY_MS = 3000;

/**
 * Qué hacer con el gesto local al llegar un snapshot (player/emotes.js syncEmoteFromServer). `local`: confirmed, base (el
 * gesto que tenía el servidor al pedirlo: el de antes puede seguir llegando en snapshots que ya iban de camino), seq (el
 * paso mandado con la petición, o null), seen (snapshots vistos con lastSeq > seq; esta función lo cuenta) y sentAt.
 * - 'confirm': el servidor ya lo tiene (un valor "id#n" distinto de base);
 * - 'reject': sin confirmar y el servidor ya pasó de `seq` en dos snapshots (en el primero ya había recibido la petición,
 *   que va antes que los pasos siguientes por el mismo socket, y la había decidido; el segundo deja pasar un tick), o el
 *   tope de seguridad;
 * - 'cut': confirmado y el servidor ya no lo tiene (lo cortó: un golpe, empujado...);
 * - null: nada que hacer.
 * @param {{ confirmed: boolean, base: string, seq: number | null, seen: number, sentAt: number }} local
 * @param {string} value gesto del jugador local en el snapshot ('' si ninguno)
 * @param {number | null | undefined} lastSeq último paso simulado por el servidor (snapshot)
 * @param {number} now ms, en el mismo reloj que sentAt
 * @returns {'confirm' | 'reject' | 'cut' | null}
 */
export function emoteServerVerdict(local, value, lastSeq, now) {
  if (local.confirmed) return value ? null : 'cut';
  if (value && value !== local.base) return 'confirm';
  if (Number.isFinite(local.seq) && Number.isFinite(lastSeq) && /** @type {number} */ (lastSeq) > /** @type {number} */ (local.seq)) {
    local.seen += 1;
    if (local.seen >= 2) return 'reject';
  }
  return now - local.sentAt >= EMOTE_CONFIRM_SAFETY_MS ? 'reject' : null;
}

/**
 * Lo que impide empezar un gesto o lo corta si ya está en curso, con la misma regla en el cliente (player/emotes.js) y
 * en el servidor (rust/cocora-sala/src/acciones.rs): como moverse o disparar, curarse, reanimar, recargar, el arma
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
