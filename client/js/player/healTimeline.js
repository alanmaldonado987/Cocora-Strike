// client/js/player/healTimeline.js
// Curarse con animación real (tarea 20): la historia de la venda y del botiquín en el tiempo, igual en primera persona
// (fpHeal.js) y en tercera (tpHeal.js). Lógica pura (sin three ni asignaciones por fotograma), probada en
// test/healTimeline.test.js.
//
// La curación dura lo que diga el servidor (shared/config.js healDurationMs: la venda 3 s, el botiquín 4 s): las fases
// son fracciones de esa duración, así la historia se estira si se cambia. Al terminar (o cancelarse) el estado pasa
// por una salida corta (HEAL_EXIT_S) y el arma vuelve a sacarse (el sacar de siempre del arma).
//  - Venda: el arma baja (holster), la mano derecha saca el rollo del chaleco mientras el antebrazo izquierdo sube con
//    la cara interna hacia la cámara (take), la derecha da BANDAGE_TURNS vueltas alrededor del antebrazo y la venda se
//    va enrollando (wrap), se corta el rollo y se aprieta el extremo (tape) y los brazos bajan (stow). La venda queda
//    puesta en el antebrazo.
//  - Botiquín: el arma baja, sube el estuche en la palma izquierda (take), la derecha abre la tapa con su bisagra
//    (open), saca el autoinyector (grab), lo clava en el antebrazo izquierdo y aprieta (inject), lo devuelve y cierra
//    la tapa (close) y los brazos bajan (stow).
//
// Sonidos (tarea 19A): healCues() da los avisos de cada historia ({ t en s, name = sonido de sfxRegistry, event =
// momento }) con la misma forma que sfxRegistry.healEvents, y cuesBetween() los que caen en un tramo de tiempo (para
// dispararlos fotograma a fotograma desde la animación).

/** Fases de cada objeto: fracciones de la duración, contiguas de 0 a 1. */
export const HEAL_PHASES = Object.freeze({
  bandage: Object.freeze([
    Object.freeze({ name: 'holster', from: 0, to: 0.09 }),
    Object.freeze({ name: 'take', from: 0.09, to: 0.25 }),
    Object.freeze({ name: 'wrap', from: 0.25, to: 0.74 }),
    Object.freeze({ name: 'tape', from: 0.74, to: 0.88 }),
    Object.freeze({ name: 'stow', from: 0.88, to: 1 })
  ]),
  medkit: Object.freeze([
    Object.freeze({ name: 'holster', from: 0, to: 0.09 }),
    Object.freeze({ name: 'take', from: 0.09, to: 0.23 }),
    Object.freeze({ name: 'open', from: 0.23, to: 0.34 }),
    Object.freeze({ name: 'grab', from: 0.34, to: 0.48 }),
    Object.freeze({ name: 'inject', from: 0.48, to: 0.72 }),
    Object.freeze({ name: 'close', from: 0.72, to: 0.87 }),
    Object.freeze({ name: 'stow', from: 0.87, to: 1 })
  ])
});
/** Vueltas de la venda alrededor del antebrazo. */
export const BANDAGE_TURNS = 3;
/** Salida (s): al cancelar, los brazos bajan rápido antes de volver a sacar el arma. */
export const HEAL_EXIT_S = 0.16;
/** Fracción a partir de la cual una curación que se corta se da por terminada (el servidor ya curó). */
export const HEAL_COMPLETE_AT = 0.95;
/** Cuánto sigue puesta la venda tras curarse (s); la muerte la quita antes. */
export const BANDAGE_KEEP_S = 120;
/** Aceleración y frenada de las vueltas (fracción de la fase): en medio, a ritmo constante. */
const WRAP_EASE = 0.14;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** Rampa con aceleración constante al principio y al final (velocidad trapezoidal), 0..1. */
function ramp(x, a = WRAP_EASE) {
  const t = clamp01(x);
  const v = 1 / (1 - a);
  if (t < a) return (v * t * t) / (2 * a);
  if (t > 1 - a) return 1 - (v * (1 - t) * (1 - t)) / (2 * a);
  return v * (t - a / 2);
}
/** Inversa de ramp (bisección; solo al cargar el módulo). */
function rampInverse(y) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (ramp(mid) < y) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Avance (0..1) de la fase `name` en la fracción f (sin asignaciones). */
function phaseProgress(phases, name, f) {
  for (let i = 0; i < phases.length; i++) if (phases[i].name === name) return clamp01((f - phases[i].from) / (phases[i].to - phases[i].from));
  return 0;
}

/** @param {any} item @returns {'bandage' | 'medkit'} */
export const healItemOf = (item) => (item === 'bandage' ? 'bandage' : 'medkit');

/**
 * Fase en la fracción f (0..1; fuera, la primera o la última).
 * @param {string} item
 * @param {number} f
 */
export function phaseAt(item, f) {
  const phases = HEAL_PHASES[healItemOf(item)];
  for (let i = 0; i < phases.length; i++) if (f < phases[i].to) return phases[i];
  return phases[phases.length - 1];
}

/**
 * @typedef {{ phase: string, phaseT: number, f: number, lower: number, armsIn: number, twist: number, roll: number,
 *   wound: number, angle: number, tear: number, press: number, kit: number, lid: number, grab: number, injector: number,
 *   inject: number, plunger: number, back: number }} HealSample
 * phase / phaseT: fase y avance dentro de ella; f: avance total. lower: arma guardada (0 arriba, 1 fuera de la vista);
 * armsIn: brazos de curarse en su sitio (0 abajo, fuera de la vista); twist: antebrazo izquierdo girado con la cara
 * interna hacia la cámara. Venda: roll (rollo en la mano, 0/1), wound (parte de la venda ya enrollada), angle (rad que
 * lleva el rollo alrededor del antebrazo desde arriba), tear (la mano se aparta y corta), press (aprieta el extremo).
 * Botiquín: kit (estuche en la mano, 0/1), lid (tapa abierta), grab (la derecha mete la mano y saca el inyector),
 * injector (inyector en la mano, 0/1), inject (inyector en el antebrazo), plunger (émbolo apretado), back (lo devuelve).
 */

/** @returns {HealSample} */
export const createHealSample = () => ({
  phase: 'holster', phaseT: 0, f: 0, lower: 0, armsIn: 0, twist: 0, roll: 0, wound: 0, angle: 0, tear: 0, press: 0,
  kit: 0, lid: 0, grab: 0, injector: 0, inject: 0, plunger: 0, back: 0
});

/**
 * Muestra de la curación en t segundos de durS. Sin asignaciones (escribe en out).
 * @param {string} item 'bandage' | 'medkit'
 * @param {number} t
 * @param {number} durS
 * @param {HealSample} out
 */
export function sampleHeal(item, t, durS, out) {
  const it = healItemOf(item);
  const f = clamp01(t / Math.max(1e-3, durS));
  const ph = phaseAt(it, f);
  const phaseT = clamp01((f - ph.from) / (ph.to - ph.from));
  const phases = HEAL_PHASES[it];
  out.phase = ph.name;
  out.phaseT = phaseT;
  out.f = f;
  // Comunes: el arma baja en holster; los brazos suben en take y bajan en stow
  out.lower = smooth(f / phases[0].to);
  const take = phases[1];
  const stow = phases[phases.length - 1];
  out.armsIn = smooth((f - take.from) / (take.to - take.from)) * (1 - smooth((f - stow.from) / (stow.to - stow.from)));
  out.twist = smooth((f - take.from) / (take.to - take.from));
  out.roll = 0;
  out.wound = 0;
  out.angle = 0;
  out.tear = 0;
  out.press = 0;
  out.kit = 0;
  out.lid = 0;
  out.grab = 0;
  out.injector = 0;
  out.inject = 0;
  out.plunger = 0;
  out.back = 0;
  if (it === 'bandage') {
    const tape = phaseProgress(phases, 'tape', f);
    out.wound = ramp(phaseProgress(phases, 'wrap', f));
    out.angle = out.wound * BANDAGE_TURNS * Math.PI * 2;
    out.roll = f >= take.from && tape < 0.4 ? 1 : 0;
    out.tear = smooth(tape / 0.5);
    out.press = tape > 0.5 ? Math.sin(Math.PI * clamp01((tape - 0.5) / 0.5)) ** 2 : 0;
    return out;
  }
  const close = phaseProgress(phases, 'close', f);
  const inject = phaseProgress(phases, 'inject', f);
  out.kit = f >= take.from ? 1 : 0;
  // (la mano llega primero a la lengüeta: la tapa empieza a abrirse pasado un 30 % de la fase)
  out.lid = smooth((phaseProgress(phases, 'open', f) - 0.3) / 0.7) * (1 - smooth((close - 0.45) / 0.55));
  out.grab = smooth(phaseProgress(phases, 'grab', f));
  const grab = phaseProgress(phases, 'grab', f);
  out.injector = grab >= 0.45 && close < 0.5 ? 1 : 0;
  out.inject = smooth(inject / 0.3) * (1 - smooth((inject - 0.72) / 0.28));
  out.plunger = smooth((inject - 0.38) / 0.22);
  out.back = smooth(close / 0.55);
  return out;
}

/** Avisos de cada historia en fracciones: momento, sonido (sfxRegistry, tarea 19A) y dónde cae. */
const CUE_FRACTIONS = (() => {
  const P = (item, name) => HEAL_PHASES[item].find((p) => p.name === name);
  const span = (p, x) => p.from + (p.to - p.from) * x;
  const band = [{ event: 'holster', name: 'heal_cloth', f: 0 }, { event: 'take', name: 'heal_cloth', f: P('bandage', 'take').from }];
  for (let k = 0; k < BANDAGE_TURNS; k++) band.push({ event: 'wrap', name: 'heal_cloth', f: span(P('bandage', 'wrap'), k === 0 ? 0 : rampInverse(k / BANDAGE_TURNS)) });
  band.push(
    { event: 'tear', name: 'heal_tape', f: P('bandage', 'tape').from },
    { event: 'press', name: 'heal_tape', f: span(P('bandage', 'tape'), 0.5) },
    { event: 'stow', name: 'heal_cloth', f: P('bandage', 'stow').from }
  );
  const kit = [
    { event: 'holster', name: 'heal_cloth', f: 0 },
    { event: 'take', name: 'heal_cloth', f: P('medkit', 'take').from },
    { event: 'open', name: 'heal_zip', f: P('medkit', 'open').from },
    { event: 'grab', name: 'heal_cloth', f: P('medkit', 'grab').from },
    { event: 'inject', name: 'heal_inject', f: span(P('medkit', 'inject'), 0.38) },
    { event: 'close', name: 'heal_zip', f: span(P('medkit', 'close'), 0.45) },
    { event: 'stow', name: 'heal_cloth', f: P('medkit', 'stow').from }
  ];
  const freeze = (list) => Object.freeze(list.sort((a, b) => a.f - b.f).map((c) => Object.freeze(c)));
  return Object.freeze({ bandage: freeze(band), medkit: freeze(kit) });
})();

/**
 * Avisos de la historia para los sonidos, en segundos: [{ t, name (sonido), event (momento) }], ordenados.
 * @param {string} item
 * @param {number} durationMs
 */
export function healCues(item, durationMs = 2000) {
  const d = Math.max(0.001, (durationMs || 2000) / 1000);
  return CUE_FRACTIONS[healItemOf(item)].map((c) => ({ t: c.f * d, name: c.name, event: c.event }));
}

/**
 * Avisos que caen en [t0, t1) (s) de una curación de durS: los añade a out (los mismos objetos congelados, con f en
 * fracción) y devuelve cuántos. Para dispararlos fotograma a fotograma sin repetir ninguno.
 * @param {string} item
 * @param {number} t0
 * @param {number} t1
 * @param {number} durS
 * @param {Array<{ f: number, name: string, event: string }>} out
 */
export function cuesBetween(item, t0, t1, durS, out) {
  const list = CUE_FRACTIONS[healItemOf(item)];
  const d = Math.max(1e-3, durS);
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const t = list[i].f * d;
    if (t >= t0 && t < t1) {
      out.push(list[i]);
      n++;
    }
  }
  return n;
}

/**
 * @typedef {{ mode: 'idle' | 'active' | 'exit', item: 'bandage' | 'medkit', t: number, dur: number, lastF: number,
 *   exitT: number, exitS: number, completed: boolean }} HealState
 * exitS: lo que dura la salida (HEAL_EXIT_S; la primera persona la alarga si el servidor curó antes de guardar).
 */
/** @returns {HealState} */
export const createHealState = () => ({ mode: 'idle', item: 'medkit', t: 0, dur: 2, lastF: 0, exitT: 0, exitS: HEAL_EXIT_S, completed: false });

/**
 * Avanza el estado de la curación. healing: si se está curando ahora; progress: 0..1 del controlador (−1 = no se sabe:
 * el reloj avanza con dt desde 0, como en los avatares de los demás). Devuelve 'start', 'complete' (se cortó al final:
 * curada), 'cancel', 'end' (acabó la salida) o null.
 * @param {HealState} s
 * @param {boolean} healing
 * @param {any} item
 * @param {number} progress
 * @param {number} durS
 * @param {number} dt
 * @param {boolean | null} [done] lo que dice el servidor al cortarse: true = curó (terminada aunque el reloj de aquí vaya
 *   atrasado o el último fotograma llegue tarde), false = la cortó sin gastar el objeto (cancelada aunque fuera al final),
 *   null = no se sabe (terminada solo si el último fotograma visto curándose pasó HEAL_COMPLETE_AT). Si el «curó» llega
 *   durante la salida, la cancelación pasa a terminada (devuelve 'complete').
 */
export function stepHealState(s, healing, item, progress, durS, dt, done = null) {
  let ev = null;
  if (healing) {
    if (s.mode !== 'active') {
      s.mode = 'active';
      s.item = healItemOf(item);
      s.t = 0;
      s.exitT = 0;
      s.exitS = HEAL_EXIT_S;
      s.completed = false;
      ev = 'start';
    } else if (!(progress >= 0)) {
      s.t += dt;
    }
    if (progress >= 0) s.t = progress * durS;
    // El objeto puede llegar algo después (campo frío del snapshot): se acepta mientras el arma aún baja
    if (s.t < HEAL_PHASES.medkit[0].to * durS) s.item = healItemOf(item);
    s.dur = durS;
    s.lastF = s.t / Math.max(1e-3, durS);
    return ev;
  }
  if (s.mode === 'active') {
    s.mode = 'exit';
    s.exitT = 0;
    // Sin aviso del servidor solo cuenta lo visto (una cancelación real al 94 % no es una curación, aunque el fotograma
    // del corte sea lento); con aviso, manda el servidor
    s.completed = done === true || (done !== false && s.lastF >= HEAL_COMPLETE_AT);
    return s.completed ? 'complete' : 'cancel';
  }
  if (s.mode === 'exit') {
    if (done === true && !s.completed) {
      s.completed = true;
      return 'complete';
    }
    s.exitT += dt;
    if (s.exitT >= s.exitS) {
      s.mode = 'idle';
      return 'end';
    }
  }
  return null;
}

/**
 * Resultado de la última curación según el campo frío `healEnd` del servidor ("done#n" curó, "cancel#n" la cortó sin
 * gastar el objeto; n cambia en cada una) comparado con el que había antes (`base`): true / false si llegó uno nuevo,
 * null si no (sigue el de antes, vacío o de un servidor anterior).
 * @param {unknown} value
 * @param {unknown} base
 * @returns {boolean | null}
 */
export function healEndVerdict(value, base) {
  if (typeof value !== 'string' || !value || value === base) return null;
  if (value.startsWith('done#')) return true;
  if (value.startsWith('cancel#')) return false;
  return null;
}

/**
 * Un avatar de otro deja de curarse: ¿curó? Sí si, en lo último recibido del servidor, la vida subió o lleva una cura
 * menos que en el último instante visto curándose (healHp, healItems); si no, la cortó sin gastar el objeto (como el
 * HEAL_CANCELLED del jugador local). En práctica las curas no se gastan, pero la vida sube.
 * healEnd (lo último recibido) y healEndBase (el que había en el último instante visto curándose): el resultado de la
 * última curación que manda el servidor; si cambió, decide (healEndVerdict).
 * @param {{ hp?: number, medkits?: number, bandages?: number, healHp?: number, healItems?: number, healEnd?: unknown,
 *   healEndBase?: unknown }} e
 */
export function remoteHealDone(e) {
  // Lo dice el servidor (campo frío healEnd, "done#n" | "cancel#n"): si ya llegó uno nuevo respecto al que había
  // mientras se curaba, manda él. Sin él (servidores anteriores, o aún no llegó) se deduce de la vida y las curas, que
  // fallaba si el objeto bajaba por otra causa al cortarla, o si isHealing caía antes de que llegara el cambio
  const verdict = healEndVerdict(e.healEnd, e.healEndBase);
  if (verdict !== null) return verdict;
  const items = (e.medkits ?? 0) + (e.bandages ?? 0);
  return (e.hp ?? 0) > (e.healHp ?? Infinity) || items < (e.healItems ?? -Infinity);
}

/**
 * Pista de poses: claves [f, x, y, z] ordenadas por f; entre dos claves, suavizado (llega y sale parada de cada una, sin
 * saltos de posición). Escribe en out.x/y/z (vale un THREE.Vector3).
 * @param {ReadonlyArray<ReadonlyArray<number>>} keys
 * @param {number} f
 * @param {{ x: number, y: number, z: number }} out
 */
export function sampleKeys(keys, f, out) {
  const n = keys.length;
  let a = keys[0];
  let b = keys[0];
  if (f <= keys[0][0]) b = a;
  else if (f >= keys[n - 1][0]) a = b = keys[n - 1];
  else {
    for (let i = 1; i < n; i++) {
      if (f <= keys[i][0]) {
        a = keys[i - 1];
        b = keys[i];
        break;
      }
    }
  }
  const u = b === a ? 0 : smooth((f - a[0]) / (b[0] - a[0]));
  out.x = a[1] + (b[1] - a[1]) * u;
  out.y = a[2] + (b[2] - a[2]) * u;
  out.z = a[3] + (b[3] - a[3]) * u;
  return out;
}
