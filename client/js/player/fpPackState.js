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
// - Disparar con el cerrojo o el bombeo dentro del clip (francotirador, escopeta): se acelera para acabar antes del
//   siguiente tiro (cadencia del arma); el fuego automático reinicia el clip a velocidad 1.
// - Recargar: `reload` o `reload_empty` según el plan (shared/reloadPlan.js) con velocidad = duración del clip /
//   duración del plan (la del servidor manda); con el progreso del juego el instante queda pegado a él.
// - Recarga por fases (escopeta cartucho a cartucho y revólver, si el pack trae `reload_insert`): cada tramo del plan
//   suena con su clip (preparar, un `reload_insert` desde 0 por cartucho, final o bombeo; abrir, cargas, cerrar) en
//   lugar de estirar un solo clip por toda la recarga. Ver reloadPhases.
// - Cambiar de arma: el clip nuevo arranca en 0 sin fundido (nada de manos congeladas a medias del anterior).
// - Golpe de arma blanca (packs "melee", fpMelee.js): el clip del golpe desde 0 a la velocidad que deja el impacto en el
//   golpe del juego; corta el sacar y el golpe anterior con un fundido corto (PACK_FADE.melee) y al acabar, quieto.
// - Qué se dibuja en mano (fpViewFor, fpDrawnView): el pack, los brazos del pack con nuestra arma, nada mientras cargan
//   o el viewmodel de siempre solo si la carga falla.

/** Fundidos (s) de cada transición: el rig mezcla el clip anterior con el nuevo durante ese tiempo. */
export const PACK_FADE = Object.freeze({ fire: 0.04, reload: 0.12, idle: 0.15, cancel: 0.18, phase: 0.05, melee: 0.06 });
/** Duración máxima del clip de sacar (s): uno más largo se acelera. */
export const PACK_DRAW_MAX_S = 0.75;
/** Fracción del sacar antes de la cual un disparo no lo corta. */
export const PACK_DRAW_LOCK = 0.5;
/**
 * Velocidad máxima de las fases del revólver: abrir + N cargas + cerrar se reproducen a la misma velocidad en la duración
 * del servidor; se muestran tantas cargas (hasta las balas que entran) como quepan sin pasar de esta velocidad.
 */
export const PACK_PHASE_MAX_SPEED = 3;

/**
 * @typedef {{ clip: string, from: number, to: number }} PackPhase tramo [from, to) de la recarga (fracción del plan)
 * @typedef {{ slot: string | null, clip: string | null, time: number, speed: number, loop: boolean, serial: number,
 *   fade: number, reloading: boolean, codeDraw: boolean, phases: PackPhase[] | null, phase: number, progress: number,
 *   planSec: number }} PackState
 * clip: nombre del clip de juego; time: instante dentro del clip (s); serial: cambia con cada arranque de clip;
 * fade: fundido del último arranque (0 = corte); codeDraw: el pack no trae `draw` (el sacar lo hace el código);
 * phases/phase: recarga por fases en curso y la fase que suena; progress: progreso 0..1 de la recarga; planSec: su
 * duración (s).
 */

/** @returns {PackState} */
export function createPackState() {
  return { slot: null, clip: null, time: 0, speed: 1, loop: true, serial: 0, fade: 0, reloading: false, codeDraw: false,
    phases: null, phase: -1, progress: 0, planSec: 1 };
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
  s.phases = null;
  s.codeDraw = !has(clips, 'draw');
  if (s.codeDraw) play(s, 'idle', 1, true, 0);
  else play(s, 'draw', Math.max(1, clips.draw / PACK_DRAW_MAX_S), false, 0);
  return s;
}

/**
 * Velocidad del clip `fire`: 1, o acelerado para acabar en `cycleSec` si trae el cerrojo o el bombeo.
 * @param {Record<string, number>} clips
 * @param {number} [cycleSec]
 */
export function packFireSpeed(clips, cycleSec = 0) {
  return cycleSec > 0 ? Math.max(1, (clips.fire || 0) / cycleSec) : 1;
}

/**
 * Un disparo. Devuelve false si el pack no trae clip de disparo (el retroceso y el cerrojo los hace el código).
 * @param {PackState} s
 * @param {Record<string, number>} clips
 * @param {number} [cycleSec] el clip trae el cerrojo o el bombeo: debe acabar en este tiempo (la cadencia del arma)
 */
export function packFire(s, clips, cycleSec = 0) {
  if (s.clip === null || !has(clips, 'fire')) return false;
  if (s.clip === 'draw' && s.time < clips.draw * PACK_DRAW_LOCK) return false;
  s.reloading = false;
  s.phases = null;
  play(s, 'fire', packFireSpeed(clips, cycleSec), false, PACK_FADE.fire);
  return true;
}

/**
 * Un golpe de arma blanca: el clip `clip` desde 0 a `speed` (fpMelee.attackSpeed). Corta lo que suene (también el sacar:
 * el juego deja golpear a los 80 ms de cambiar de arma) con un fundido corto. Devuelve false si el pack no lo trae.
 * @param {PackState} s
 * @param {Record<string, number>} clips
 * @param {string} clip
 * @param {number} [speed]
 */
export function packAttack(s, clips, clip, speed = 1) {
  if (s.clip === null || !has(clips, clip)) return false;
  s.reloading = false;
  s.phases = null;
  play(s, clip, speed > 0 ? speed : 1, false, PACK_FADE.melee);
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
 * Fases de una recarga cartucho a cartucho (plan 'shells') o de revólver (plan 'revolver') si el pack trae
 * `reload_insert`; null si no (se usa el clip de recarga entero). Se calcula una vez al empezar la recarga.
 * - Escopeta: los tramos del plan del servidor (preparación, un ciclo por cartucho, final): `reload_start`, un
 *   `reload_insert` por cartucho y `reload_pump` si estaba vacía (si no, `reload_end`). Cada fase a su velocidad.
 * - Revólver: `reload_open` (abrir y expulsar), N `reload_insert` y `reload_close` a una sola velocidad, repartidas
 *   según la duración de sus clips; N = las balas que entran, como mucho las que caben sin pasar de
 *   PACK_PHASE_MAX_SPEED (mínimo 1).
 * Las fases sin clip en el pack suenan con `idle`.
 * @param {{ kind: string, durationMs: number, shells?: number, pump?: boolean, startFrac?: number, endFrac?: number,
 *   inserts?: { at: number, rounds: number }[] } | null} plan
 * @param {Record<string, number>} clips
 * @returns {PackPhase[] | null}
 */
export function reloadPhases(plan, clips) {
  if (!plan || !has(clips, 'reload_insert')) return null;
  const or = (name) => (has(clips, name) ? name : 'idle');
  if (plan.kind === 'shells') {
    const n = Math.max(1, plan.shells || 1);
    const a = plan.startFrac || 0;
    const b = plan.endFrac ?? 1;
    const out = [{ clip: or('reload_start'), from: 0, to: a }];
    for (let i = 0; i < n; i++) out.push({ clip: 'reload_insert', from: a + ((b - a) * i) / n, to: i === n - 1 ? b : a + ((b - a) * (i + 1)) / n });
    out.push({ clip: plan.pump && has(clips, 'reload_pump') ? 'reload_pump' : or('reload_end'), from: b, to: 1 });
    return out.filter((p) => p.to > p.from);
  }
  if (plan.kind === 'revolver') {
    const rounds = (plan.inserts || []).reduce((sum, x) => sum + (x.rounds || 0), 0);
    const sec = Math.max(0.05, (plan.durationMs || 0) / 1000);
    const open = clips.reload_open || 0;
    const close = clips.reload_close || 0;
    const ins = clips.reload_insert;
    const fit = Math.floor((PACK_PHASE_MAX_SPEED * sec - open - close) / ins + 1e-9);
    const n = Math.max(1, Math.min(Math.max(1, rounds), fit));
    const total = open + close + n * ins;
    const out = [];
    let t = 0;
    const add = (clip, dur) => {
      if (!(dur > 0)) return;
      out.push({ clip, from: t / total, to: (t + dur) / total });
      t += dur;
    };
    add('reload_open', open);
    for (let i = 0; i < n; i++) add('reload_insert', ins);
    add('reload_close', close);
    out[out.length - 1].to = 1;
    return out;
  }
  return null;
}

/**
 * Empieza una recarga con la duración del plan.
 * @param {PackState} s
 * @param {Record<string, number>} clips
 * @param {{ kind: string, durationMs: number }} plan
 */
export function packReload(s, clips, plan) {
  if (s.clip === null) return false;
  const sec = Math.max(0.05, (plan?.durationMs || 0) / 1000);
  const phases = reloadPhases(plan, clips);
  if (phases) {
    s.phases = phases;
    s.phase = 0;
    s.progress = 0;
    s.planSec = sec;
    const p = phases[0];
    play(s, p.clip, (clips[p.clip] || 0) / Math.max(1e-3, (p.to - p.from) * sec), false, PACK_FADE.reload);
    s.reloading = true;
    return true;
  }
  const name = reloadClipFor(plan, clips);
  if (!has(clips, name)) return false;
  s.phases = null;
  s.progress = 0;
  s.planSec = sec;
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
  const done = s.phases ? s.progress >= 1 - 1e-3 : s.clip !== null && s.time >= (clips[s.clip] || 0) - 1e-3;
  s.phases = null;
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
  const step = dt > 0 ? dt : 0; // NaN y negativos no avanzan
  if (s.reloading && s.phases) return phaseStep(s, clips, reloadProgress >= 0 ? reloadProgress : s.progress + step / s.planSec);
  const dur = clips[s.clip] || 0;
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

/**
 * Recarga por fases: la fase que toca al progreso `p` y el instante dentro de su clip. Al pasar a otra fase (también
 * de un cartucho al siguiente, el mismo clip) arranca con un fundido corto.
 * @param {PackState} s
 * @param {Record<string, number>} clips
 * @param {number} p progreso 0..1 de la recarga
 */
function phaseStep(s, clips, p) {
  const phases = /** @type {PackPhase[]} */ (s.phases);
  s.progress = Math.min(1, Math.max(s.progress, p > 0 ? p : 0));
  let i = s.phase;
  while (i < phases.length - 1 && s.progress >= phases[i].to) i++;
  const ph = phases[i];
  const len = Math.max(1e-6, ph.to - ph.from);
  if (i !== s.phase) {
    s.phase = i;
    play(s, ph.clip, (clips[ph.clip] || 0) / Math.max(1e-3, len * s.planSec), false, PACK_FADE.phase);
  }
  s.time = Math.min(1, Math.max(0, (s.progress - ph.from) / len)) * (clips[ph.clip] || 0);
  return s;
}

/**
 * Espera máxima (s) del pack o de los brazos del pack de la ranura en mano antes de mostrar el viewmodel de siempre: una
 * carga que no llega (sin red) no deja la mano vacía para siempre. Con la precarga del lobby nunca se llega aquí.
 */
export const FP_WAIT_MAX_S = 4;

/**
 * Qué toca dibujar en primera persona con la ranura en mano (viewmodel.js, cada fotograma; sin asignaciones):
 *  - 'pack': el rig del pack (brazos + arma del pack, fpPackRig.js);
 *  - 'arms': los brazos del pack con nuestra arma (fpArms.js: pesadas, explosivos; también al curarse);
 *  - 'wait': nada, el pack o los brazos aún cargan (el de siempre nunca asoma antes);
 *  - 'legacy': el viewmodel de siempre (brazos del soldado + arma), solo si la carga falló (o no llega en
 *    FP_WAIT_MAX_S) o la ranura no tiene ni pack ni brazos del pack.
 * @param {boolean} hasPack la ranura (o el arma blanca elegida) tiene pack propio
 * @param {'ready' | 'loading' | 'failed'} pack estado de la carga de ese pack
 * @param {boolean} usesArms la ranura se sostiene con los brazos del pack (o se está curando)
 * @param {'ready' | 'loading' | 'failed'} arms estado de la carga de los brazos del pack
 * @param {number} [waitedS] tiempo que lleva esperando esa carga con la ranura en mano (s)
 * @returns {'pack' | 'arms' | 'wait' | 'legacy'}
 */
export function fpViewFor(hasPack, pack, usesArms, arms, waitedS = 0) {
  const st = hasPack ? pack : usesArms ? arms : null;
  if (st === 'ready') return hasPack ? 'pack' : 'arms';
  if (st === 'loading' && waitedS <= FP_WAIT_MAX_S) return 'wait';
  return 'legacy';
}

/**
 * Lo que se dibuja este fotograma: lo que toca (fpViewFor) salvo el cambio al pack con el viewmodel de siempre en
 * pantalla (cargó al reintentar tras un fallo o pasado FP_WAIT_MAX_S): el de siempre baja ('swap', resorte de sacar a
 * 0) y, ya abajo, sale el pack; apuntando o recargando no se cambia ('legacy'). Desde nada o desde otra arma, ya.
 * @param {'pack' | 'arms' | 'wait' | 'legacy'} want
 * @param {'pack' | 'arms' | 'wait' | 'legacy' | 'swap'} prev lo dibujado el fotograma anterior
 * @param {boolean} lowered el arma de siempre ya está abajo (fuera de cuadro)
 * @param {boolean} busy apuntando o recargando
 * @returns {'pack' | 'arms' | 'wait' | 'legacy' | 'swap'}
 */
export function fpDrawnView(want, prev, lowered, busy) {
  if (want !== 'pack' || (prev !== 'legacy' && prev !== 'swap')) return want;
  if (busy) return 'legacy';
  return lowered && prev === 'swap' ? 'pack' : 'swap';
}
