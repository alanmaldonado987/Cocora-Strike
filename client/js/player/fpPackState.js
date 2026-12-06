// client/js/player/fpPackState.js
// Máquina de estados de los packs animados de primera persona (brazos + arma, client/assets/models/fp/): traduce los
// eventos de juego a qué clip suena, en qué instante y a qué velocidad. Lógica pura (sin THREE, sin asignaciones en el
// paso): se prueba en Node (test/fpPackState.test.js) y fpPackRig.js la aplica a su AnimationMixer.
//
// - Equipar: `draw` una vez (si el pack lo trae; si no, `idle` y el sacar lo hace el código) y después `idle` en bucle.
//   El sacar dura como mucho PACK_DRAW_MAX_S (el juego deja disparar a los 80 ms de cambiar de arma).
// - Disparar: `fire` desde 0 en cada tiro (si el pack lo trae); en la primera mitad del sacar no lo corta (el arma aún
//   sube: el retroceso es solo el del código). `serial` cambia en cada arranque: el rig alterna dos
//   acciones del mismo clip con un fundido muy corto, así el fuego automático no salta de golpe a la pose de reposo.
// - Recargar: `reload` o `reload_empty` según el plan (shared/reloadPlan.js) con velocidad = duración del clip /
//   duración del plan (la del servidor manda); con el progreso del juego el instante queda pegado a él.
// - Cambiar de arma: el clip nuevo arranca en 0 sin fundido (nada de manos congeladas a medias del anterior).

/** Fundidos (s) de cada transición: el rig mezcla el clip anterior con el nuevo durante ese tiempo. */
export const PACK_FADE = Object.freeze({ fire: 0.04, reload: 0.12, idle: 0.15, cancel: 0.18 });
/** Duración máxima del clip de sacar (s): uno más largo se acelera. */
export const PACK_DRAW_MAX_S = 0.75;
/** Fracción del sacar antes de la cual un disparo no lo corta. */
export const PACK_DRAW_LOCK = 0.5;

/**
 * @typedef {{ slot: string | null, clip: string | null, time: number, speed: number, loop: boolean, serial: number,
 *   fade: number, reloading: boolean, codeDraw: boolean }} PackState
 * clip: nombre del clip de juego; time: instante dentro del clip (s); serial: cambia con cada arranque de clip;
 * fade: fundido del último arranque (0 = corte); codeDraw: el pack no trae `draw` (el sacar lo hace el código).
 */

/** @returns {PackState} */
export function createPackState() {
  return { slot: null, clip: null, time: 0, speed: 1, loop: true, serial: 0, fade: 0, reloading: false, codeDraw: false };
}

/**
 * @param {PackState} s
 * @param {string} clip
 * @param {number} speed
 * @param {boolean} loop
 * @param {number} fade
 */
function play(s, clip, speed, loop, fade) {
  s.clip = clip;
  s.time = 0;
  s.speed = speed;
  s.loop = loop;
  s.fade = fade;
  s.serial++;
}

/** @param {Record<string, number>} clips @param {string} name */
const has = (clips, name) => (clips[name] || 0) > 0;

/**
 * Equipar la ranura (también al volver a ella): corta lo que estuviera sonando.
 * @param {PackState} s
 * @param {string} slot
 * @param {Record<string, number>} clips duraciones (s) por clip de juego
 */
export function packEquip(s, slot, clips) {
  s.slot = slot;
  s.reloading = false;
  s.codeDraw = !has(clips, 'draw');
  if (s.codeDraw) play(s, 'idle', 1, true, 0);
  else play(s, 'draw', Math.max(1, clips.draw / PACK_DRAW_MAX_S), false, 0);
  return s;
}

/**
 * Un disparo. Devuelve false si el pack no trae clip de disparo (el retroceso y el cerrojo los hace el código).
 * @param {PackState} s
 * @param {Record<string, number>} clips
 */
export function packFire(s, clips) {
  if (s.clip === null || !has(clips, 'fire')) return false;
  if (s.clip === 'draw' && s.time < clips.draw * PACK_DRAW_LOCK) return false;
  s.reloading = false;
  play(s, 'fire', 1, false, PACK_FADE.fire);
  return true;
}

/**
 * Clip de recarga para un plan: en vacío usa `reload_empty` si el pack lo trae; si no, `reload`.
 * @param {{ kind: string }} plan
 * @param {Record<string, number>} clips
 */
export function reloadClipFor(plan, clips) {
  return plan?.kind === 'empty' && has(clips, 'reload_empty') ? 'reload_empty' : 'reload';
}

/**
 * Empieza una recarga con la duración del plan.
 * @param {PackState} s
 * @param {Record<string, number>} clips
 * @param {{ kind: string, durationMs: number }} plan
 */
export function packReload(s, clips, plan) {
  const name = reloadClipFor(plan, clips);
  if (s.clip === null || !has(clips, name)) return false;
  const sec = Math.max(0.05, (plan?.durationMs || 0) / 1000);
  play(s, name, clips[name] / sec, false, PACK_FADE.reload);
  s.reloading = true;
  return true;
}

/**
 * La recarga terminó o se cortó: al final del clip pasa a quieto con el fundido normal; a medias, con uno más largo.
 * @param {PackState} s
 * @param {Record<string, number>} clips
 */
export function packReloadEnd(s, clips) {
  if (!s.reloading) return s;
  s.reloading = false;
  const done = s.clip !== null && s.time >= (clips[s.clip] || 0) - 1e-3;
  play(s, 'idle', 1, true, done ? PACK_FADE.idle : PACK_FADE.cancel);
  return s;
}

/**
 * Avanza el clip. Con `reloadProgress` (0..1, el de la recarga del juego) el instante de la recarga sigue ese progreso;
 * los clips de una vez, al acabar, pasan a quieto.
 * @param {PackState} s
 * @param {Record<string, number>} clips
 * @param {number} dt s
 * @param {number} [reloadProgress] -1 = sin progreso del juego
 */
export function packStep(s, clips, dt, reloadProgress = -1) {
  if (s.clip === null) return s;
  const dur = clips[s.clip] || 0;
  const step = dt > 0 ? dt : 0; // NaN y negativos no avanzan
  if (s.reloading && reloadProgress >= 0) s.time = Math.min(1, reloadProgress) * dur;
  else s.time += step * s.speed;
  if (s.loop) {
    if (dur > 0 && s.time >= dur) s.time %= dur;
  } else if (s.time >= dur && !s.reloading) {
    play(s, 'idle', 1, true, PACK_FADE.idle);
  } else if (s.time > dur) {
    s.time = dur; // recarga sin progreso del juego: queda al final hasta packReloadEnd
  }
  return s;
}
