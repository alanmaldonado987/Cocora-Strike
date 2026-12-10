// client/js/player/emoteLayers.js
// Gestos (bailes, player/emotes.js) frente a las capas procedurales del soldado en tercera persona (soldierAvatar.js):
// mientras se baila el clip del gesto manda en todo el cuerpo, así que la guardia de apuntado, el apoyo medido de la
// mano izquierda (tpSupport.js), la M2 en brazos (también corriendo), los desplazamientos del arma, la mano de la
// recarga, la curación (tpHeal.js), la pose de reanimar y el giro del cuerpo hacia el compañero, las manos del arma
// emplazada, el detonador y las manos en los mandos del vehículo se apagan con su fundido (~150 ms) y vuelven igual al
// terminar. Sin dependencias del navegador: se prueba en Node (test/emoteLayers.test.js).

/** Capas que el gesto apaga (nombres que usa soldierAvatar.js con emoteLayerTarget). */
export const EMOTE_SUPPRESSED_LAYERS = Object.freeze([
  'aim', // guardia de apuntado; de ella cuelgan la mano derecha, el apoyo de la izquierda, la M2 en brazos y la recarga
  'heal',
  'revive',
  'reviveTurn',
  'deploy',
  'detonator',
  'drive',
  'interact', // la mano izquierda hacia la puerta o el objeto al pulsar E (tpInteract.js)
  'look' // mirada libre de torso y cabeza: pesa (1 - emoteBlend)
]);
const SUPPRESSED = new Set(EMOTE_SUPPRESSED_LAYERS);

/** Ritmo (1/s) del fundido del gesto: a los 150 ms una capa ya va por ~60 % de su camino. */
export const EMOTE_LAYER_RATE = 6;

/**
 * Objetivo de una capa procedural: el que pide el juego o 0 si un gesto la reemplaza.
 * @param {string} layer
 * @param {number} wanted 0..1
 * @param {boolean} emoteActive
 */
export function emoteLayerTarget(layer, wanted, emoteActive) {
  return emoteActive && SUPPRESSED.has(layer) ? 0 : wanted;
}

/**
 * ¿Puede correr ahora una capa sin peso (un gesto de golpe, como el detonador o la curación)?
 * @param {string} layer
 * @param {boolean} emoteActive
 */
export function emoteAllowsLayer(layer, emoteActive) {
  return !(emoteActive && SUPPRESSED.has(layer));
}

/**
 * Avanza el peso del gesto (0 sin gesto, 1 bailando) con su fundido.
 * @param {number} blend
 * @param {boolean} emoteActive
 * @param {number} dt s
 */
export function stepEmoteBlend(blend, emoteActive, dt) {
  return blend + ((emoteActive ? 1 : 0) - blend) * Math.min(1, dt * EMOTE_LAYER_RATE);
}
