// client/js/player/fpPackState.js
// Máquina de estados de los packs animados de primera persona (brazos + arma, client/assets/models/fp/): traduce los
// eventos de juego a qué clip suena, en qué instante y a qué velocidad. Lógica pura (sin THREE, sin asignaciones en el
// paso): se prueba en Node (test/fpPackState.test.js) y fpPackRig.js la aplica a su AnimationMixer.
//
// - Equipar: `draw` una vez (si el pack lo trae; si no, `idle` y el sacar lo hace el código) y después `idle` en bucle.
//   El sacar se acelera para durar PACK_DRAW_MAX_S, pero nunca más de PACK_DRAW_MAX_SPEED: los largos (pistola,
//   francotirador, subfusil) suben el arma en ~0.3 s y después comprueban la recámara, que un disparo o apuntar cortan.
// - Disparar: `fire` desde 0 en cada tiro (si el pack lo trae); mientras el arma sube (el principio del sacar) no lo
//   corta (el retroceso es solo el del código). `serial` cambia en cada arranque: el rig alterna dos
//   acciones del mismo clip con un fundido muy corto, así el fuego automático no salta de golpe a la pose de reposo.
// - Apuntar durante el sacar, ya subida el arma: pasa a quieto (packAim).
// - Disparar con el cerrojo o el bombeo dentro del clip (francotirador, escopeta): se acelera para acabar antes del
//   siguiente tiro (cadencia del arma); el fuego automático reinicia el clip a velocidad 1.
// - Recargar: `reload` o `reload_empty` según el plan (shared/reloadPlan.js) con velocidad = duración del clip /
//   duración del plan (la del servidor manda); con el progreso del juego el instante queda pegado a él. Con tramos en
//   PACK_TIMING solo suena la parte del clip con movimiento (sin la espera quieta del principio o del final, sin la manija
//   en la táctica del AKM), menos acelerada. Un clip más corto que la recarga va a PACK_MIN_SPEED y espera quieto al final.
// - Recarga por fases (escopeta cartucho a cartucho y revólver, si el pack trae `reload_insert`): cada tramo del plan
//   suena con su clip (preparar, un `reload_insert` desde 0 por cartucho, final o bombeo; abrir, cargas, cerrar) en
//   lugar de estirar un solo clip por toda la recarga. Ver reloadPhases.
// - Cambiar de arma: el clip nuevo arranca en 0 sin fundido (nada de manos congeladas a medias del anterior).
// - Golpe de arma blanca (packs "melee", fpMelee.js): el clip del golpe desde 0 a la velocidad que deja el impacto en el
//   golpe del juego; corta el sacar y el golpe anterior con un fundido corto (PACK_FADE.melee) y al acabar, quieto.
// - Qué se dibuja en mano (fpViewFor, fpDrawnView): el pack, los brazos del pack con nuestra arma, nada mientras cargan
//   (como mucho FP_WAIT_FALLBACK_MS) o el viewmodel de siempre si la carga falla o tarda más.

/** Fundidos (s) de cada transición: el rig mezcla el clip anterior con el nuevo durante ese tiempo. */
export const PACK_FADE = Object.freeze({ fire: 0.04, reload: 0.12, idle: 0.15, cancel: 0.18, phase: 0.05, melee: 0.06 });
/** Duración deseada del clip de sacar (s): uno más largo se acelera (hasta PACK_DRAW_MAX_SPEED). */
export const PACK_DRAW_MAX_S = 0.75;
/** Velocidad máxima del sacar: más rápido, el arma subía de golpe (pistola y francotirador iban a x2.1-x2.3). */
export const PACK_DRAW_MAX_SPEED = 1.5;
/** Fracción del sacar antes de la cual un disparo no lo corta... */
export const PACK_DRAW_LOCK = 0.5;
/** ...y como mucho estos segundos del clip: lo que tardan en subir el arma todos los packs (medido, 0.27-0.3 s). */
export const PACK_DRAW_LOCK_S = 0.3;
/**
 * Velocidad máxima de las fases del revólver: abrir + N cargas + cerrar se reproducen a la misma velocidad en la duración
 * del servidor; se muestran tantas cargas (hasta las balas que entran) como quepan sin pasar de esta velocidad. Es también
 * el tope de cualquier recarga (test/fpPackState.test.js, auditoría con packs.json).
 */
export const PACK_PHASE_MAX_SPEED = 2.4;
/** Velocidad mínima de un clip de recarga: más lenta se veía a cámara lenta (francotirador táctica a x0.67). */
export const PACK_MIN_SPEED = 0.8;

/**
 * Tramos de los clips por ranura (s del clip, medidos con el movimiento de muñecas y arma respecto a la pose quieta en
 * tools/fp_harness.html; informe de la tarea 14a):
 *  - reload.<tactical|empty>: [clip, desde, hasta, ancla?] que suenan uno tras otro en la recarga de cargador, en vez del
 *    clip entero. M4: quieto hasta 0.25 s y desde 2.75 / 3.2 s. AKM: un solo clip para las dos; la táctica salta de
 *    2.35 s (cargador metido) a 3.37 s (la misma pose, a 3 cm) sin tirar de la manija (2.4-3.35 s), y acaba en 3.8 s.
 *    Pistola: desde 1.7 / 2.5 s solo se asienta (<4 cm). Ancla 'magIn': el tramo acaba con el cargador metido y se
 *    alinea con el instante en que el servidor suma las balas (plan.inserts[0].at): los tramos de antes y los de después
 *    van cada uno a su velocidad (sin ancla, todos a la misma), así el contador no cambia antes de verse el cargador.
 *  - insert (escopeta): tramo de `reload_insert` por cartucho; desde 0.8 s la mano solo espera lejos (0.27 s quieta).
 *  - inserts (revólver): la carga k es [at + k·step, at + (k+1)·step] de `clip` (el clip entero), la bala k en su
 *    recámara: `reload_insert` solo trae la primera (repetida, siempre en la misma recámara). `skip`: esperas quietas
 *    dentro de cada carga (s desde su inicio: la bala apoyada en la recámara y la mano parada antes de volver, < 0.5 cm
 *    por fotograma) que no suenan. open / close: tramos de `reload_open` / `reload_close` sin sus esperas quietas (abrir:
 *    0.3-0.37 s y el último fotograma; cerrar: el primero). Con eso la recarga completa (6 balas, 1680 ms) muestra dos
 *    cargas a x1.98 (antes x2.30, tarea 14b); `maxSpeed`: tope de las cargas que se muestran (más cargas = más rápido).
 */
export const PACK_TIMING = Object.freeze({
  assault_rifle: Object.freeze({ reload: Object.freeze({ tactical: Object.freeze([Object.freeze(['reload', 0.25, 2.75])]), empty: Object.freeze([Object.freeze(['reload_empty', 0.25, 3.2])]) }) }),
  rifle: Object.freeze({
    reload: Object.freeze({
      tactical: Object.freeze([Object.freeze(['reload', 0.05, 2.35, 'magIn']), Object.freeze(['reload', 3.37, 3.8])]),
      empty: Object.freeze([Object.freeze(['reload', 0.05, 2.35, 'magIn']), Object.freeze(['reload', 2.35, 3.8])])
    })
  }),
  pistol: Object.freeze({ reload: Object.freeze({ tactical: Object.freeze([Object.freeze(['reload', 0, 1.7])]), empty: Object.freeze([Object.freeze(['reload_empty', 0, 2.5])]) }) }),
  shotgun: Object.freeze({ insert: Object.freeze([0, 0.8]) }),
  revolver: Object.freeze({
    open: Object.freeze([Object.freeze([0, 0.3]), Object.freeze([0.3667, 1.1667])]),
    close: Object.freeze([Object.freeze([0.0333, 1.133])]),
    inserts: Object.freeze({ clip: 'reload', at: 1.2, step: 0.7667, count: 6, maxSpeed: 2.0, skip: Object.freeze([Object.freeze([0.2333, 0.3333]), Object.freeze([0.4667, 0.5667])]) })
  })
});

/**
 * @typedef {{ clip: string, from: number, to: number, t0: number, t1: number }} PackPhase tramo [from, to) de la
 *   recarga (fracción del plan) que reproduce [t0, t1] (s) de su clip
 * @typedef {{ slot: string | null, clip: string | null, time: number, speed: number, loop: boolean, serial: number,
 *   fade: number, reloading: boolean, codeDraw: boolean, phases: PackPhase[] | null, phase: number, progress: number,
 *   planSec: number, speedAt: number, speed2: number }} PackState
 * clip: nombre del clip de juego; time: instante dentro del clip (s); serial: cambia con cada arranque de clip;
 * fade: fundido del último arranque (0 = corte); codeDraw: el pack no trae `draw` (el sacar lo hace el código);
 * phases/phase: recarga por fases en curso y la fase que suena; progress: progreso 0..1 de la recarga; planSec: su
 * duración (s); speedAt/speed2: desde ese instante del clip suena a speed2 (vuelta a la guardia de un golpe, packAttack).
 */

/** @returns {PackState} */
export function createPackState() {
  return { slot: null, clip: null, time: 0, speed: 1, loop: true, serial: 0, fade: 0, reloading: false, codeDraw: false,
    phases: null, phase: -1, progress: 0, planSec: 1, speedAt: Infinity, speed2: 1 };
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
  s.speedAt = Infinity;
  s.speed2 = speed;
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
  else play(s, 'draw', Math.min(PACK_DRAW_MAX_SPEED, Math.max(1, clips.draw / PACK_DRAW_MAX_S)), false, 0);
  return s;
}

/** ¿El sacar está aún subiendo el arma (un disparo o apuntar no lo cortan)? @param {PackState} s @param {Record<string, number>} clips */
const drawLocked = (s, clips) => s.time < Math.min(clips.draw * PACK_DRAW_LOCK, PACK_DRAW_LOCK_S);

/**
 * Apuntar: con el sacar ya subido, corta lo que quede (la comprobación de la recámara, que al apuntar movería el arma
 * delante de la mira) y pasa a quieto. Devuelve true si lo cortó.
 * @param {PackState} s
 * @param {Record<string, number>} clips
 */
export function packAim(s, clips) {
  if (s.clip !== 'draw' || drawLocked(s, clips)) return false;
  play(s, 'idle', 1, true, PACK_FADE.idle);
  return true;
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
  if (s.clip === 'draw' && drawLocked(s, clips)) return false;
  s.reloading = false;
  s.phases = null;
  play(s, 'fire', packFireSpeed(clips, cycleSec), false, PACK_FADE.fire);
  return true;
}

/**
 * Un golpe de arma blanca: el clip `clip` desde 0 a `speed` y, desde el instante `from` del clip, a `speed2`
 * (fpMelee.attackTiming: la vuelta a la guardia acaba antes del siguiente golpe). Corta lo que suene (también el sacar:
 * el juego deja golpear a los 80 ms de cambiar de arma) con un fundido corto. Devuelve false si el pack no lo trae.
 * @param {PackState} s
 * @param {Record<string, number>} clips
 * @param {string} clip
 * @param {number} [speed]
 * @param {number} [from] s del clip desde los que suena a speed2 (Infinity = todo a speed)
 * @param {number} [speed2]
 */
export function packAttack(s, clips, clip, speed = 1, from = Infinity, speed2 = speed) {
  if (s.clip === null || !has(clips, clip)) return false;
  s.reloading = false;
  s.phases = null;
  play(s, clip, speed > 0 ? speed : 1, false, PACK_FADE.melee);
  if (from >= 0 && speed2 > 0) {
    s.speedAt = from;
    s.speed2 = speed2;
  }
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
 * Fases de una recarga; null si no las hay (se usa el clip de recarga entero). Se calcula una vez al empezar la recarga.
 * - Escopeta (plan 'shells', el pack trae `reload_insert`): los tramos del plan del servidor (preparación, un ciclo por
 *   cartucho, final): `reload_start`, un `reload_insert` por cartucho (su tramo PACK_TIMING.insert) y `reload_pump` si
 *   estaba vacía (si no, `reload_end`). Cada fase a su velocidad.
 * - Revólver (plan 'revolver', el pack trae `reload_insert`): `reload_open` (abrir y expulsar), N cargas y
 *   `reload_close` a una sola velocidad, repartidas según la duración de sus tramos; N = las balas que entran, como
 *   mucho las que caben sin pasar de PACK_PHASE_MAX_SPEED (mínimo 1). Cada carga, la bala siguiente
 *   (PACK_TIMING.inserts); sin ese dato, `reload_insert` repetido.
 * - Cargador con tramos en PACK_TIMING (plan 'tactical' | 'empty'): un tramo por fase, a la misma velocidad.
 * Las fases sin clip en el pack suenan con `idle`.
 * @param {{ kind: string, durationMs: number, shells?: number, pump?: boolean, startFrac?: number, endFrac?: number,
 *   inserts?: { at: number, rounds: number }[] } | null} plan
 * @param {Record<string, number>} clips
 * @param {string | null} [slot] ranura del pack (sus tramos de PACK_TIMING)
 * @returns {PackPhase[] | null}
 */
export function reloadPhases(plan, clips, slot = null) {
  if (!plan) return null;
  const timing = slot ? /** @type {any} */ (PACK_TIMING)[slot] : null;
  const dur = (name) => clips[name] || 0;
  if (!has(clips, 'reload_insert')) {
    const wins = timing?.reload?.[plan.kind];
    if (!wins || !wins.every((/** @type {any[]} */ w) => has(clips, w[0]))) return null;
    const seat = wins.findIndex((/** @type {any[]} */ w) => w[3] === 'magIn');
    return spread(wins.map((/** @type {any[]} */ w) => ({ clip: w[0], from: 0, to: 0, t0: w[1], t1: w[2] })), seat, plan.inserts?.[0]?.at);
  }
  const or = (name) => (has(clips, name) ? name : 'idle');
  if (plan.kind === 'shells') {
    const n = Math.max(1, plan.shells || 1);
    const a = plan.startFrac || 0;
    const b = plan.endFrac ?? 1;
    const ins = timing?.insert || [0, dur('reload_insert')];
    const start = or('reload_start');
    const out = [{ clip: start, from: 0, to: a, t0: 0, t1: dur(start) }];
    for (let i = 0; i < n; i++) out.push({ clip: 'reload_insert', from: a + ((b - a) * i) / n, to: i === n - 1 ? b : a + ((b - a) * (i + 1)) / n, t0: ins[0], t1: ins[1] });
    const end = plan.pump && has(clips, 'reload_pump') ? 'reload_pump' : or('reload_end');
    out.push({ clip: end, from: b, to: 1, t0: 0, t1: dur(end) });
    return out.filter((p) => p.to > p.from);
  }
  if (plan.kind === 'revolver') {
    const rounds = (plan.inserts || []).reduce((sum, x) => sum + (x.rounds || 0), 0);
    const sec = Math.max(0.05, (plan.durationMs || 0) / 1000);
    const openWins = has(clips, 'reload_open') ? timing?.open || [[0, dur('reload_open')]] : [];
    const closeWins = has(clips, 'reload_close') ? timing?.close || [[0, dur('reload_close')]] : [];
    const win = timing?.inserts && has(clips, timing.inserts.clip) ? timing.inserts : null;
    // Tramos de una carga (desde su inicio): la carga entera sin sus esperas quietas
    const insWins = win ? keepWindows(win.step, win.skip) : [[0, dur('reload_insert')]];
    const span = (/** @type {number[][]} */ ws) => ws.reduce((sum, w) => sum + w[1] - w[0], 0);
    const maxSpeed = Math.min(PACK_PHASE_MAX_SPEED, win?.maxSpeed ?? PACK_PHASE_MAX_SPEED);
    const fit = Math.floor((maxSpeed * sec - span(openWins) - span(closeWins)) / span(insWins) + 1e-9);
    const n = Math.max(1, Math.min(Math.max(1, rounds), fit, win ? win.count : Infinity));
    /** @type {PackPhase[]} */
    const out = [];
    for (const w of openWins) out.push({ clip: 'reload_open', from: 0, to: 0, t0: w[0], t1: w[1] });
    for (let i = 0; i < n; i++) {
      for (const w of insWins) {
        out.push(win ? { clip: win.clip, from: 0, to: 0, t0: win.at + i * win.step + w[0], t1: win.at + i * win.step + w[1] } : { clip: 'reload_insert', from: 0, to: 0, t0: w[0], t1: w[1] });
      }
    }
    for (const w of closeWins) out.push({ clip: 'reload_close', from: 0, to: 0, t0: w[0], t1: w[1] });
    spread(out);
    // La munición del servidor entra con el tambor abierto: si la última carga acabaría antes (una sola bala, sin las
    // esperas quietas), se alarga hasta ese instante y cerrar va algo más rápido
    const at = plan.inserts?.[0]?.at;
    const last = out.length - 1 - closeWins.length;
    if (closeWins.length && last >= 0 && at > 0 && out[last].to < at) spread(out, last, at);
    return out;
  }
  return null;
}

/**
 * Tramos [desde, hasta] de [0, len] sin los huecos `skip` (ordenados y dentro de [0, len]).
 * @param {number} len
 * @param {readonly (readonly number[])[] | undefined} skip
 * @returns {number[][]}
 */
function keepWindows(len, skip) {
  const out = [];
  let a = 0;
  for (const [x, y] of skip || []) {
    if (x > a) out.push([a, x]);
    a = Math.max(a, y);
  }
  if (len > a) out.push([a, len]);
  return out;
}

/**
 * Reparte las fases por la recarga según la duración de sus tramos (todas a la misma velocidad): from/to en fracción.
 * Con ancla (`anchor` = índice de una fase que no es la última, `at` en (0, 1)): esa fase acaba en `at`; las fases
 * hasta ella se reparten en [0, at] y las siguientes en [at, 1], cada parte a su velocidad.
 * @param {PackPhase[]} out
 * @param {number} [anchor]
 * @param {number} [at]
 */
function spread(out, anchor = -1, at = NaN) {
  if (anchor >= 0 && anchor < out.length - 1 && at > 0 && at < 1) {
    place(out, 0, anchor + 1, 0, at);
    place(out, anchor + 1, out.length, at, 1);
  } else {
    place(out, 0, out.length, 0, 1);
  }
  return out;
}

/** Fases [i0, i1) repartidas por su duración en [a, b] de la recarga. */
function place(/** @type {PackPhase[]} */ out, /** @type {number} */ i0, /** @type {number} */ i1, /** @type {number} */ a, /** @type {number} */ b) {
  let total = 0;
  for (let i = i0; i < i1; i++) total += out[i].t1 - out[i].t0;
  let t = 0;
  for (let i = i0; i < i1; i++) {
    const p = out[i];
    p.from = a + ((b - a) * t) / (total || 1);
    t += p.t1 - p.t0;
    p.to = a + ((b - a) * t) / (total || 1);
  }
  out[i1 - 1].to = b;
}

/**
 * Velocidad de una fase: su tramo en su parte de la recarga, nunca por debajo de PACK_MIN_SPEED (acaba antes y espera
 * quieta en su última pose).
 * @param {PackPhase} p
 * @param {number} sec duración de la recarga (s)
 */
const phaseSpeed = (p, sec) => Math.max(PACK_MIN_SPEED, (p.t1 - p.t0) / Math.max(1e-3, (p.to - p.from) * sec));

/**
 * Empieza una recarga con la duración del plan.
 * @param {PackState} s
 * @param {Record<string, number>} clips
 * @param {{ kind: string, durationMs: number }} plan
 */
export function packReload(s, clips, plan) {
  if (s.clip === null) return false;
  const sec = Math.max(0.05, (plan?.durationMs || 0) / 1000);
  const phases = reloadPhases(plan, clips, s.slot);
  if (phases) {
    s.phases = phases;
    s.phase = 0;
    s.progress = 0;
    s.planSec = sec;
    const p = phases[0];
    play(s, p.clip, phaseSpeed(p, sec), false, PACK_FADE.reload);
    s.time = p.t0;
    s.reloading = true;
    return true;
  }
  const name = reloadClipFor(plan, clips);
  if (!has(clips, name)) return false;
  s.phases = null;
  s.progress = 0;
  s.planSec = sec;
  play(s, name, Math.max(PACK_MIN_SPEED, clips[name] / sec), false, PACK_FADE.reload);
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
  if (s.reloading && reloadProgress >= 0) s.time = Math.min(dur, Math.min(1, reloadProgress) * s.planSec * s.speed);
  else if (s.time >= s.speedAt) s.time += step * s.speed2;
  else {
    // Golpe de arma blanca: a speed hasta speedAt y el resto del paso a speed2 (vuelta a la guardia, packAttack)
    const t = s.time + step * s.speed;
    s.time = t > s.speedAt ? s.speedAt + ((t - s.speedAt) / s.speed) * s.speed2 : t;
  }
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
  if (i !== s.phase) {
    s.phase = i;
    play(s, ph.clip, phaseSpeed(ph, s.planSec), false, PACK_FADE.phase);
  }
  s.time = ph.t0 + Math.min(ph.t1 - ph.t0, Math.max(0, s.progress - ph.from) * s.planSec * s.speed);
  return s;
}

/**
 * Qué toca dibujar en primera persona con la ranura en mano (viewmodel.js, cada fotograma; sin asignaciones):
 *  - 'pack': el rig del pack (brazos + arma del pack, fpPackRig.js);
 *  - 'arms': los brazos del pack con nuestra arma (fpArms.js: pesadas, explosivos; también al curarse);
 *  - 'wait': nada, el pack o los brazos aún cargan (el de siempre no asoma en una carga normal);
 *  - 'legacy': el viewmodel de siempre (brazos del soldado + arma) si la carga falló de verdad (error, la red atascada
 *    o una construcción atascada: tiempos límite en fpFetch.js y fpPackQueue.buildStuck), si la ranura no tiene ni pack
 *    ni brazos del pack, o si la mano lleva ya FP_WAIT_FALLBACK_MS vacía (`slow`: una descarga lenta pero viva, Wi-Fi
 *    mala): el de siempre mientras tanto y, al llegar el pack, el cambio de siempre (fpDrawnView: baja y sale el pack).
 *    El reloj lo lleva viewmodel.js: aquí solo el booleano.
 * @param {boolean} hasPack la ranura (o el arma blanca elegida) tiene pack propio
 * @param {'ready' | 'loading' | 'failed'} pack estado de la carga de ese pack
 * @param {boolean} usesArms la ranura se sostiene con los brazos del pack (o se está curando)
 * @param {'ready' | 'loading' | 'failed'} arms estado de la carga de los brazos del pack
 * @param {boolean} [slow] la mano lleva FP_WAIT_FALLBACK_MS vacía esperando esta carga
 * @returns {'pack' | 'arms' | 'wait' | 'legacy'}
 */
export function fpViewFor(hasPack, pack, usesArms, arms, slow = false) {
  const st = hasPack ? pack : usesArms ? arms : null;
  if (st === 'ready') return hasPack ? 'pack' : 'arms';
  return st === 'loading' && slow !== true ? 'wait' : 'legacy';
}

/** Mano vacía (ms) esperando un pack o los brazos del pack tras la que se ve el arma de siempre hasta que lleguen. */
export const FP_WAIT_FALLBACK_MS = 3000;

/**
 * Lo que se dibuja este fotograma: lo que toca (fpViewFor) salvo el cambio al pack con el viewmodel de siempre en
 * pantalla (cargó al reintentar tras un fallo): el de siempre baja ('swap', resorte de sacar a 0) y, ya abajo, sale el
 * pack; apuntando o recargando no empieza el cambio ('legacy'), pero uno empezado sigue (no rebota arriba). Desde nada
 * o desde otra arma, ya.
 * @param {'pack' | 'arms' | 'wait' | 'legacy'} want
 * @param {'pack' | 'arms' | 'wait' | 'legacy' | 'swap'} prev lo dibujado el fotograma anterior
 * @param {boolean} lowered el arma de siempre ya está abajo (fuera de cuadro)
 * @param {boolean} busy apuntando o recargando
 * @returns {'pack' | 'arms' | 'wait' | 'legacy' | 'swap'}
 */
export function fpDrawnView(want, prev, lowered, busy) {
  if (want !== 'pack' || (prev !== 'legacy' && prev !== 'swap')) return want;
  if (prev === 'swap') return lowered ? 'pack' : 'swap';
  return busy ? 'legacy' : 'swap';
}
