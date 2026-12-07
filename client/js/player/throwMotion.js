// client/js/player/throwMotion.js
// Lanzamiento de explosivos en primera persona, como en los shooters modernos (lógica pura: sin three.js y sin
// asignaciones por fotograma; probada en test/throwMotion.test.js). La usan el viewmodel (pose del brazo, manos y
// cuerpo) y grenadeThrow.js (cuándo se manda el lanzamiento al servidor: en el fotograma en que la mano suelta).
//
// Fases (s):
//  - mantener (clic o G): preparar (la izquierda quita la anilla, o enciende el trapo o la mecha con el mechero) y
//    después echar el brazo atrás con el explosivo arriba a la derecha y la izquierda delante apuntando;
//  - soltar el botón: lo que faltaba de preparar y de echar atrás, comprimido (un clic rápido también lanza), un poco más
//    atrás (impulso) y el latigazo hacia delante y arriba: en `releaseS` el explosivo sale de la mano (la mano se abre y
//    el proyectil del mundo arranca de ahí);
//  - seguir (el brazo sigue hacia delante y abajo cruzando, el cuerpo gira, la izquierda se recoge) y recuperar (el brazo
//    baja fuera de la vista; después sube el siguiente si queda).
//  - C4 lanzado (`underhand`, sin superficie al alcance): el servidor lo lanza suave (8 m/s, un poco hacia arriba) y se
//    pega donde choca: se sostiene delante con las dos manos, el brazo baja atrás y se balancea hacia delante soltándolo
//    por debajo, subiendo en la dirección de esa salida, y la mano abierta sigue hacia arriba.
//  - Colocar (tarea 17, PLACE_TIMING / PLACE_KEYS): `press` = C4 contra la superficie que se mira (a su alcance): la
//    mano lo lleva delante, lo aprieta plano contra ella (suelta) y vuelve; `plant` = Claymore: las dos manos la bajan
//    delante (el cuerpo baja: de rodillas), las patas se abren por el camino (pose.legs), se clava apretando (suelta),
//    las manos se quedan un instante (apuntar y armar) y vuelven.
// Las poses son desplazamientos del pivote del explosivo (m, espacio de la cámara del arma: +X derecha, +Y arriba, -Z
// delante) y giros (rad) sobre la cadera, más el giro del cuerpo (twist, guiñada de los brazos) y lo que baja (dip).
// Curvas: Hermite cúbicas con velocidad nula en los extremos de cada gesto y velocidad máxima al soltar; el giro de la
// muñeca va un poco por detrás de la mano (solape).

import { LIGHT_DUR, LIGHT_QUICK_S, needsLighter } from './fpArmsClips.js';

/** Quitar la anilla (s) mantenido; lo mismo que el gesto del viewmodel. */
export const PIN_PULL_S = 0.42;

/**
 * Tiempos (s).
 * - readyS: el explosivo sube delante al empezar a mantener.
 * - cockS: echar el brazo atrás tras preparar (mantenido).
 * - quickPinS / quickCockS: lo que faltaba de la anilla y del brazo atrás, comprimido al soltar (el encendido usa
 *   fpArmsClips.LIGHT_QUICK_S, el mismo de stepLightTime).
 * - windS: impulso (un poco más atrás); whipS: latigazo hasta soltar; followS: seguir; recoverS: bajar.
 * - underBackS: por debajo, el brazo baja atrás; underSwingS: balanceo hasta soltar (C4, Claymore); underFollowS: la
 *   mano sigue hacia arriba.
 * - rotLagS: la muñeca llega a su giro de soltar este tiempo después de la mano.
 */
export const THROW_TIMING = Object.freeze({
  readyS: 0.15,
  cockS: 0.24,
  quickPinS: 0.1,
  quickCockS: 0.08,
  windS: 0.06,
  whipS: 0.07,
  followS: 0.2,
  recoverS: 0.3,
  underBackS: 0.16,
  underSwingS: 0.12,
  underFollowS: 0.18,
  rotLagS: 0.025
});
const T = THROW_TIMING;

/** Granadas con anilla y cuchara (llevan el pasador como pieza aparte: weaponVariants.js). */
const PIN_SKINS = new Set(['v2:granada-fragmentacion', 'v2:granada-aturdidora', 'v2:granada-humo']);

/**
 * Colocar (s): reachS llevar delante y abajo (las patas de la Claymore se abren entre legsFrom y legsTo); pressS apretar
 * contra el suelo o la pared hasta soltar; settleS las manos quietas sobre él; backS volver; recoverS bajar.
 */
export const PLACE_TIMING = Object.freeze({
  plant: Object.freeze({ reachS: 0.42, pressS: 0.2, settleS: 0.14, backS: 0.3, recoverS: 0.28, legsFrom: 0.05, legsTo: 0.36 }),
  press: Object.freeze({ reachS: 0.24, pressS: 0.13, settleS: 0.08, backS: 0.24, recoverS: 0.28, legsFrom: 0, legsTo: 0 })
});
const isPlace = (style) => style === 'plant' || style === 'press';

/**
 * @typedef {{ style: 'overhand' | 'underhand' | 'plant' | 'press', prep: 'pin' | 'light' | 'none', spoon: boolean, toss: number }} ThrowTraits
 * style: por encima del hombro o por debajo; prep: qué hace la izquierda antes (anilla, mechero o nada); spoon: la
 * cuchara sale volando al soltar; toss: velocidad de salida del servidor (m/s, EXPLOSIVES.throwSpeed).
 */

/**
 * @param {string} skin variante del explosivo en mano
 * @param {{ kind?: string, bounce?: boolean } | undefined} cfg EXPLOSIVES[skin]
 * @returns {ThrowTraits}
 */
export function throwTraits(skin, cfg) {
  const toss = cfg?.throwSpeed || 0;
  // Claymore: se planta (tarea 17); el C4 se lanza por debajo o se aprieta contra la superficie (pressTraits)
  if (cfg && (cfg.place === 'claymore' || cfg.kind === 'mine')) return { style: 'plant', prep: 'none', spoon: false, toss: 0 };
  if (cfg && (cfg.place === 'c4' || cfg.bounce === false)) return { style: 'underhand', prep: 'none', spoon: false, toss };
  if (needsLighter(skin)) return { style: 'overhand', prep: 'light', spoon: false, toss };
  if (PIN_SKINS.has(skin)) return { style: 'overhand', prep: 'pin', spoon: true, toss };
  return { style: 'overhand', prep: 'none', spoon: false, toss };
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => {
  const t = b > a ? clamp01((x - a) / (b - a)) : x >= b ? 1 : 0;
  return t * t * (3 - 2 * t);
};
const prepFull = (tr) => (tr.prep === 'pin' ? PIN_PULL_S : tr.prep === 'light' ? LIGHT_DUR : 0);
const prepQuick = (tr) => (tr.prep === 'pin' ? T.quickPinS : tr.prep === 'light' ? LIGHT_QUICK_S : 0);

/**
 * Cuánto se preparó y cuánto se echó el brazo atrás tras mantener heldS segundos (0..1 cada uno).
 * @param {ThrowTraits} tr
 * @param {number} heldS
 */
export function holdProgress(tr, heldS) {
  if (tr.style === 'underhand' || isPlace(tr.style)) return { prep: 1, cock: 1 };
  const full = prepFull(tr);
  const h = heldS > 0 ? heldS : 0;
  return { prep: full > 0 ? clamp01(h / full) : 1, cock: clamp01((h - full) / T.cockS) };
}

/**
 * Segundos desde que se suelta el botón hasta que el explosivo sale de la mano (el lanzamiento se manda al servidor en
 * ese fotograma). burnt: la mecha se agotó mantenida (sale en el acto y explota en la mano).
 * @param {ThrowTraits} tr
 * @param {number} heldS
 * @param {boolean} [burnt]
 */
export function throwReleaseDelayS(tr, heldS, burnt = false) {
  if (burnt) return 0;
  if (isPlace(tr.style)) return PLACE_TIMING[tr.style].reachS + PLACE_TIMING[tr.style].pressS;
  if (tr.style === 'underhand') return T.underBackS + T.underSwingS;
  const { prep, cock } = holdProgress(tr, heldS);
  return (1 - prep) * prepQuick(tr) + (1 - cock) * T.quickCockS + T.windS + T.whipS;
}

/**
 * @typedef {{ style: 'overhand' | 'underhand' | 'plant' | 'press', toss: number, heldS: number, readyFrom: number, prepFrom: number,
 *   cockFrom: number, prepEndS: number, cockEndS: number, windEndS: number, releaseS: number, followEndS: number,
 *   endS: number, returnS: number, burnt: boolean }} ThrowPlan
 * Instantes (s desde que se suelta el botón): prepEndS fin de preparar, cockEndS brazo atrás, windEndS impulso,
 * (por debajo: brazo abajo atrás), releaseS soltar, followEndS fin de seguir, endS fin (sube el siguiente); returnS: con G se
 * vuelve al arma de antes.
 */

/**
 * Plan del lanzamiento al soltar el botón (una vez por lanzamiento).
 * @param {ThrowTraits} tr
 * @param {number} heldS segundos mantenido
 * @param {boolean} [burnt] mecha agotada
 * @returns {ThrowPlan}
 */
export function planThrow(tr, heldS, burnt = false) {
  const h = heldS > 0 ? heldS : 0;
  const readyFrom = tr.style === 'plant' ? 1 : clamp01(h / T.readyS);
  const { prep, cock } = holdProgress(tr, h);
  /** @type {ThrowPlan} */
  const p = {
    style: tr.style, toss: tr.toss || 0, heldS: h, readyFrom, prepFrom: prep, cockFrom: cock, prepEndS: 0, cockEndS: 0, windEndS: 0,
    releaseS: 0, followEndS: 0, endS: 0, returnS: 0, burnt: Boolean(burnt)
  };
  if (isPlace(tr.style)) {
    // Colocar: windEndS = llegó delante y abajo; releaseS = apretado (suelta); followEndS = de vuelta
    const P = PLACE_TIMING[tr.style];
    p.windEndS = P.reachS;
    p.releaseS = P.reachS + P.pressS;
    p.followEndS = p.releaseS + P.settleS + P.backS;
    p.endS = p.followEndS + P.recoverS;
    p.returnS = p.followEndS;
    return p;
  }
  if (tr.style === 'underhand') {
    p.windEndS = burnt ? 0 : T.underBackS;
    p.releaseS = burnt ? 0 : T.underBackS + T.underSwingS;
    p.followEndS = p.releaseS + T.underFollowS;
    p.endS = p.followEndS + T.recoverS;
    p.returnS = p.followEndS;
    return p;
  }
  if (!burnt) {
    p.prepEndS = (1 - prep) * prepQuick(tr);
    p.cockEndS = p.prepEndS + (1 - cock) * T.quickCockS;
    p.windEndS = p.cockEndS + T.windS;
    p.releaseS = p.windEndS + T.whipS;
  }
  p.followEndS = p.releaseS + T.followS;
  p.endS = p.followEndS + T.recoverS;
  p.returnS = p.followEndS;
  return p;
}

/**
 * @typedef {{ x: number, y: number, z: number, rx: number, ry: number, rz: number, twist: number, dip: number,
 *   aim: number, tuck: number, support: number, legs: number, released: boolean, open: boolean, hidden: boolean,
 *   done: boolean }} ThrowPose
 * aim: la izquierda delante apuntando (0..1); tuck: la izquierda recogida al pecho al lanzar; support: la izquierda
 * sostiene el explosivo (colocar); legs: patas de la Claymore abiertas (0..1); released: ya salió de la mano; open: la derecha abierta; hidden: el explosivo no se
 * dibuja en la mano; done: acabó (sube el siguiente).
 */
/** @returns {ThrowPose} */
export const createThrowPose = () => ({
  x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, twist: 0, dip: 0, aim: 0, tuck: 0, support: 0, legs: 0,
  released: false, open: false, hidden: false, done: false
});

const K = (p, r, v = null, w = null) => Object.freeze({ p: Object.freeze(p), r: Object.freeze(r), v: v && Object.freeze(v), w: w && Object.freeze(w) });
/**
 * Poses por encima del hombro (desplazamiento sobre la cadera; giros). release lleva la velocidad de la mano (v, m/s) y
 * de la muñeca (w, rad/s) al soltar.
 */
export const OVERHAND_KEYS = Object.freeze({
  ready: K([-0.03, 0.06, 0.04], [0.05, 0, 0.12]),
  // Arriba a la derecha, a la vista (el hombro derecho del pack queda detrás de la cámara: la mano no puede ir más atrás
  // sin salir de la pantalla) y más atrás en el impulso
  cocked: K([-0.04, 0.15, 0.03], [0.45, -0.25, -0.3]),
  wind: K([-0.01, 0.18, 0.08], [0.7, -0.3, -0.35]),
  // Suelta delante y arriba, al alcance del brazo (sin estirar el hombro), y sigue cruzando hacia abajo a la izquierda
  release: K([-0.06, 0.15, -0.07], [-0.35, 0.1, 0.05], [-1.1, -1.4, -1.9], [-11, 2.5, 3]),
  follow: K([-0.15, -0.21, 0.01], [-1.1, 0.3, 0.6]),
  down: K([-0.08, -0.4, 0.1], [-0.8, 0.2, 0.3])
});
/**
 * Por debajo (C4, Claymore): delante abajo con las dos manos, el brazo baja atrás, se balancea hacia delante y suelta
 * subiendo (release.v: dirección de la salida del servidor, +0.16 sobre la mira; se escala con underTossK) y la mano
 * abierta sigue arriba.
 */
export const UNDERHAND_KEYS = Object.freeze({
  ready: K([-0.1, 0.03, -0.02], [-0.3, 0.2, 0.1]),
  back: K([-0.03, -0.2, 0.08], [0.35, 0.15, 0.1]),
  release: K([-0.1, -0.07, -0.2], [-0.35, 0.1, 0.05], [0, 1, -2.6], [-5, 0, 0]),
  follow: K([-0.1, 0.03, -0.24], [-0.9, 0.1, 0.05]),
  down: K([-0.04, -0.42, 0.06], [-0.6, 0.1, 0.1])
});
/**
 * Colocar (pivote del explosivo, como las demás): plant = Claymore con las dos manos al centro, abajo delante y clavada;
 * press = C4 en la derecha, delante, girado con la base hacia la superficie que se mira y apretado contra ella.
 */
export const PLACE_KEYS = Object.freeze({
  plant: Object.freeze({
    ready: K([-0.09, 0.0, -0.06], [0, 0, 0]),
    reach: K([-0.1, -0.15, -0.24], [-0.45, 0, 0]),
    press: K([-0.1, -0.2, -0.26], [-0.5, 0, 0]),
    back: K([-0.05, -0.2, -0.02], [-0.25, 0, 0]),
    down: K([-0.04, -0.45, 0.06], [-0.6, 0.1, 0.1])
  }),
  press: Object.freeze({
    ready: K([-0.1, 0.03, -0.02], [-0.3, 0.2, 0.1]),
    reach: K([-0.12, 0.03, -0.17], [1.05, 0.15, 0.0]),
    press: K([-0.12, 0.03, -0.23], [1.15, 0.15, 0.0]),
    back: K([-0.06, -0.12, -0.02], [0.4, 0.1, 0.05]),
    down: K([-0.04, -0.42, 0.06], [-0.6, 0.1, 0.1])
  })
});

/** Fuerza del balanceo por debajo según la salida del servidor (C4 10 m/s → 1.05; Claymore 5 m/s → 0.75). */
export const underTossK = (toss) => Math.min(1.2, Math.max(0.5, 0.45 + 0.06 * (toss || 10)));
const _vRel = [0, 0, 0];
const ZERO3 = Object.freeze([0, 0, 0]);
/**
 * Botella y tubo (con mechero) son más altos que una granada: con el brazo atrás se bajan esto (m, x e y) para que el
 * trapo o la mecha encendidos sigan a la vista; se deshace en el latigazo.
 */
const TALL_COCK = Object.freeze([-0.025, -0.065]);

const _a = [0, 0, 0];
const _b = [0, 0, 0];
const _hold = [0, 0, 0, 0, 0, 0];

/** Hermite cúbica de 3 canales entre (t0, p0, v0) y (t1, p1, v1) en t; escribe en out[o..o+2]. */
function hermite3(t0, p0, v0, t1, p1, v1, t, out, o) {
  const h = t1 - t0;
  if (!(h > 0)) {
    for (let i = 0; i < 3; i++) out[o + i] = p1[i];
    return;
  }
  const s = clamp01((t - t0) / h);
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  for (let i = 0; i < 3; i++) out[o + i] = h00 * p0[i] + h10 * h * (v0 ? v0[i] : 0) + h01 * p1[i] + h11 * h * (v1 ? v1[i] : 0);
}

/** Pose de mantener (desplazamiento y giro, 6 canales) con el avance de subir (ready), preparar y echar atrás. */
function holdPose(style, readyU, cock, out) {
  const keys = style === 'plant' ? PLACE_KEYS.plant : style === 'underhand' || style === 'press' ? UNDERHAND_KEYS : OVERHAND_KEYS;
  const r = smooth(0, 1, readyU);
  const c = style === 'overhand' ? smooth(0, 1, cock) : 0;
  for (let i = 0; i < 3; i++) {
    out[i] = keys.ready.p[i] * r * (1 - c) + OVERHAND_KEYS.cocked.p[i] * c;
    out[i + 3] = keys.ready.r[i] * r * (1 - c) + OVERHAND_KEYS.cocked.r[i] * c;
  }
  return out;
}

/** Escribe los 6 canales del array en la pose. */
function put(out, a) {
  out.x = a[0];
  out.y = a[1];
  out.z = a[2];
  out.rx = a[3];
  out.ry = a[4];
  out.rz = a[5];
}

/**
 * Pose del brazo, el cuerpo y las manos.
 * @param {ThrowTraits} tr
 * @param {number} heldS segundos mantenido (al lanzar: los que se mantuvo antes de soltar)
 * @param {number} clock segundos desde que se soltó el botón (< 0 = aún se mantiene, o en reposo con heldS = 0)
 * @param {ThrowPlan | null} plan planThrow(tr, heldS) (solo si clock >= 0)
 * @param {ThrowPose} out
 */
export function sampleThrowMotion(tr, heldS, clock, plan, out) {
  // El C4 se sostiene como para lanzarlo y el plan dice si al final se aprieta contra la superficie (press)
  const style = plan && clock >= 0 ? plan.style : tr.style;
  out.released = false;
  out.open = false;
  out.hidden = false;
  out.done = false;
  out.dip = 0;
  out.tuck = 0;
  out.support = 0;
  out.legs = 0;
  if (!(clock >= 0) || !plan) {
    // Mantener (o en reposo)
    const h = heldS > 0 ? heldS : 0;
    // La Claymore va siempre delante con las dos manos (no sube al mantener)
    const readyU = style === 'plant' ? 1 : clamp01(h / T.readyS);
    const { cock } = holdProgress(tr, h);
    put(out, holdPose(style, readyU, cock, _hold));
    const c = smooth(0, 1, cock);
    if (tr.prep === 'light') {
      out.x += TALL_COCK[0] * c;
      out.y += TALL_COCK[1] * c;
    }
    out.twist = style === 'overhand' ? -0.1 * c : 0;
    out.aim = style === 'overhand' ? c : 0;
    out.support = style === 'overhand' ? 0 : smooth(0, 1, readyU);
    return out;
  }
  const c = clock;
  out.released = c >= plan.releaseS;
  out.open = out.released;
  out.done = c >= plan.endS;
  out.hidden = out.released && !out.done;
  if (isPlace(style)) return samplePlace(style, plan, c, out);
  if (style === 'underhand') {
    const K0 = holdPose('underhand', plan.readyFrom, 1, _hold);
    const U = UNDERHAND_KEYS;
    const k = underTossK(plan.toss);
    for (let i = 0; i < 3; i++) _vRel[i] = U.release.v[i] * k;
    if (c < plan.windEndS) {
      for (let i = 0; i < 3; i++) {
        _a[i] = K0[i];
        _b[i] = K0[i + 3];
      }
      hermite3(0, _a, ZERO3, plan.windEndS, U.back.p, ZERO3, c, _hold, 0);
      hermite3(0, _b, ZERO3, plan.windEndS, U.back.r, ZERO3, c, _hold, 3);
    } else if (c < plan.releaseS) {
      hermite3(plan.windEndS, U.back.p, ZERO3, plan.releaseS, U.release.p, _vRel, c, _hold, 0);
      hermite3(plan.windEndS, U.back.r, ZERO3, plan.releaseS, U.release.r, U.release.w, c, _hold, 3);
    } else if (c < plan.followEndS) {
      hermite3(plan.releaseS, U.release.p, _vRel, plan.followEndS, U.follow.p, ZERO3, c, _hold, 0);
      hermite3(plan.releaseS, U.release.r, U.release.w, plan.followEndS, U.follow.r, ZERO3, c, _hold, 3);
    } else {
      hermite3(plan.followEndS, U.follow.p, ZERO3, plan.endS, U.down.p, ZERO3, c, _hold, 0);
      hermite3(plan.followEndS, U.follow.r, ZERO3, plan.endS, U.down.r, ZERO3, c, _hold, 3);
    }
    put(out, _hold);
    out.twist = 0;
    out.aim = 0;
    out.dip = -0.05 * smooth(0, plan.windEndS, c) * (1 - smooth(plan.followEndS, plan.endS, c));
    out.support = smooth(0, 1, plan.readyFrom) * (1 - smooth(0, Math.max(1e-3, plan.windEndS) * 0.8, c));
    return out;
  }
  const O = OVERHAND_KEYS;
  let cockNow;
  if (c < plan.cockEndS) {
    // Lo que faltaba de subir, preparar y echar atrás, comprimido
    const u = plan.cockEndS > 0 ? clamp01(c / plan.cockEndS) : 1;
    const readyU = plan.readyFrom + (1 - plan.readyFrom) * u;
    const v = plan.cockEndS > plan.prepEndS ? clamp01((c - plan.prepEndS) / (plan.cockEndS - plan.prepEndS)) : 1;
    cockNow = plan.cockFrom + (1 - plan.cockFrom) * v;
    put(out, holdPose('overhand', readyU, cockNow, _hold));
  } else {
    cockNow = 1;
    // Posición: atrás → impulso → latigazo (soltar con velocidad) → seguir → abajo
    if (c < plan.windEndS) hermite3(plan.cockEndS, O.cocked.p, ZERO3, plan.windEndS, O.wind.p, ZERO3, c, _hold, 0);
    else if (c < plan.releaseS) hermite3(plan.windEndS, O.wind.p, ZERO3, plan.releaseS, O.release.p, O.release.v, c, _hold, 0);
    else if (c < plan.followEndS) hermite3(plan.releaseS, O.release.p, O.release.v, plan.followEndS, O.follow.p, ZERO3, c, _hold, 0);
    else hermite3(plan.followEndS, O.follow.p, ZERO3, plan.endS, O.down.p, ZERO3, c, _hold, 0);
    // Giro: la muñeca llega al de soltar un poco después (solape)
    const rel = Math.min(plan.releaseS + T.rotLagS, plan.followEndS - 0.05);
    if (c < plan.windEndS) hermite3(plan.cockEndS, O.cocked.r, ZERO3, plan.windEndS, O.wind.r, ZERO3, c, _hold, 3);
    else if (c < rel) hermite3(plan.windEndS, O.wind.r, ZERO3, rel, O.release.r, O.release.w, c, _hold, 3);
    else if (c < plan.followEndS) hermite3(rel, O.release.r, O.release.w, plan.followEndS, O.follow.r, ZERO3, c, _hold, 3);
    else hermite3(plan.followEndS, O.follow.r, ZERO3, plan.endS, O.down.r, ZERO3, c, _hold, 3);
    put(out, _hold);
  }
  const ck = smooth(0, 1, cockNow);
  if (tr.prep === 'light') {
    const tall = ck * (1 - smooth(plan.windEndS, plan.releaseS, c));
    out.x += TALL_COCK[0] * tall;
    out.y += TALL_COCK[1] * tall;
  }
  // Cuerpo: gira a la derecha con el brazo atrás y a la izquierda con el latigazo; baja un poco al seguir
  const swing = smooth(plan.windEndS, plan.followEndS - 0.05, c);
  const back = -0.1 * ck - 0.04 * smooth(plan.cockEndS, plan.windEndS, c);
  out.twist = back * (1 - swing) + 0.12 * swing * (1 - smooth(plan.followEndS, plan.endS, c));
  out.dip = -0.03 * smooth(plan.releaseS, plan.followEndS, c) * (1 - smooth(plan.followEndS, plan.endS, c));
  // Izquierda: delante apuntando con el brazo atrás; al lanzar se recoge al pecho y baja
  out.aim = ck * (1 - smooth(plan.windEndS, plan.releaseS + 0.05, c));
  out.tuck = smooth(plan.windEndS, plan.releaseS, c) * (1 - smooth(plan.followEndS, plan.endS, c));
  return out;
}

/** Colocar (press: C4 contra la superficie; plant: Claymore clavada). Curvas con velocidad nula en cada pose. */
function samplePlace(style, plan, c, out) {
  const P = PLACE_TIMING[style];
  const KP = PLACE_KEYS[style];
  // Desde donde estaba al soltar el botón (sostenido: subido readyFrom)
  const K0 = holdPose(style === 'plant' ? 'plant' : 'underhand', plan.readyFrom, 1, _hold);
  for (let i = 0; i < 3; i++) {
    _a[i] = K0[i];
    _b[i] = K0[i + 3];
  }
  const settleEnd = plan.releaseS + P.settleS;
  if (c < plan.windEndS) {
    hermite3(0, _a, ZERO3, plan.windEndS, KP.reach.p, ZERO3, c, _hold, 0);
    hermite3(0, _b, ZERO3, plan.windEndS, KP.reach.r, ZERO3, c, _hold, 3);
  } else if (c < plan.releaseS) {
    hermite3(plan.windEndS, KP.reach.p, ZERO3, plan.releaseS, KP.press.p, ZERO3, c, _hold, 0);
    hermite3(plan.windEndS, KP.reach.r, ZERO3, plan.releaseS, KP.press.r, ZERO3, c, _hold, 3);
  } else if (c < settleEnd) {
    for (let i = 0; i < 3; i++) {
      _hold[i] = KP.press.p[i];
      _hold[i + 3] = KP.press.r[i];
    }
  } else if (c < plan.followEndS) {
    hermite3(settleEnd, KP.press.p, ZERO3, plan.followEndS, KP.back.p, ZERO3, c, _hold, 0);
    hermite3(settleEnd, KP.press.r, ZERO3, plan.followEndS, KP.back.r, ZERO3, c, _hold, 3);
  } else {
    hermite3(plan.followEndS, KP.back.p, ZERO3, plan.endS, KP.down.p, ZERO3, c, _hold, 0);
    hermite3(plan.followEndS, KP.back.r, ZERO3, plan.endS, KP.down.r, ZERO3, c, _hold, 3);
  }
  put(out, _hold);
  out.twist = 0;
  out.aim = 0;
  const kneel = style === 'plant' ? -0.05 : -0.02;
  out.dip = kneel * smooth(0, plan.windEndS, c) * (1 - smooth(settleEnd, plan.followEndS, c));
  // Claymore: las dos manos hasta clavarla; C4: la izquierda lo suelta a medio camino y aprieta la derecha
  const from = smooth(0, 1, plan.readyFrom);
  out.support = style === 'plant' ? from * (1 - smooth(plan.releaseS, settleEnd, c)) : from * (1 - smooth(0, plan.windEndS * 0.6, c));
  out.legs = style === 'plant' ? smooth(P.legsFrom, P.legsTo, c) : 0;
  return out;
}

/**
 * C4 contra una superficie a su alcance (lo decide el controlador al soltar: grenadeThrow.js): los mismos rasgos con el
 * gesto de apretar.
 * @param {ThrowTraits} tr
 * @returns {ThrowTraits}
 */
export function pressTraits(tr) {
  return { style: 'press', prep: tr.prep, spoon: false, toss: 0 };
}
