// client/js/player/fpArmsClips.js
// Clips por código de las armas sin pack propio con los brazos del pack (fpArms.js, viewmodel.js): lógica pura (sin
// three.js, sin asignaciones por fotograma: escriben en el objeto `out`), probada en test/fpArmsClips.test.js.
// Las duraciones las manda el juego: las recargas avanzan con el progreso de la del servidor (WEAPONS[id].reloadMs), el
// lanzamiento con el gesto de siempre (~0.42 s) y la curación con HEAL_CONFIG.durationMs.
//
// Puntos de la mano izquierda en el espacio del arma (+Z hacia la boca, +Y arriba, +X a la izquierda del tirador, m) y
// con smoothstep entre fases (sin saltos).
//  - M249 (sampleBoxReload): ladear el arma, abrir la tapa, caja vieja abajo y fuera, caja nueva arriba y dentro, cinta
//    en la bandeja, cerrar la tapa de un golpe y volver al guardamanos.
//  - RPG-7 (sampleRocketReload): la izquierda deja la empuñadura delantera, baja a por el cohete, lo trae a la boca y lo
//    mete por delante; el cohete montado se ve solo desde que entra (rocket: 'none' | 'hand' | 'mounted').
//  - Javelin (sampleTubeReload): baja el lanzador, la izquierda trae el tubo nuevo por debajo y lo encaja.
//  - Lanzar (sampleThrow): por encima del hombro (granadas, molotov) o colocar por delante y abajo (C4, Claymore).
//  - Encender (sampleLight): el mechero de la izquierda sube a la mecha o al trapo, chispa y llama, y baja.

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const set3 = (o, x, y, z) => {
  o.x = x;
  o.y = y;
  o.z = z;
  return o;
};
const lerp3 = (out, a, b, t) => set3(out, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
const P = (x, y, z) => Object.freeze({ x, y, z });

/** Fases de la recarga de la M249 (fracción de la recarga del servidor). */
export const BOX_RELOAD = Object.freeze({
  toCover: 0.1, open: 0.18, toBox: 0.3, out: 0.42, pick: 0.52, in: 0.64, belt: 0.73, toClose: 0.79, close: 0.85
});
/** Puntos de la M249 (medidos en la vista lateral del modelo, armas-cc0-analisis/fp_task4/modelos/lmg.png). */
const BOX = Object.freeze({
  cover: P(0.02, 0.2, 0.2), // sobre la tapa de alimentación
  coverUp: P(0.03, 0.28, 0.15), // tapa levantada
  box: P(0.06, -0.08, 0.22), // la caja, por su lado izquierdo
  drop: P(0.16, -0.42, 0.14), // la caja vieja, abajo y fuera
  newBox: P(0.18, -0.44, 0.24), // la nueva, de la cartuchera
  belt: P(0.03, 0.17, 0.24) // la cinta en la bandeja
});

/**
 * @typedef {{ hand: { x: number, y: number, z: number }, grip: string, tiltZ: number, tiltX: number, drop: number,
 *   shiftX: number, jolt: number, prop: number, cover: number }} BoxSample
 * prop: 0 sin caja en la mano, 1 la vieja en la mano, 2 la vieja cayendo, 3 la nueva en la mano; drop < 0 sube el arma;
 * shiftX: desplazamiento lateral del arma (m, espacio de la cámara).
 */
/** @returns {BoxSample} */
export const createBoxSample = () => ({ hand: { x: 0, y: 0, z: 0 }, grip: 'handguard', tiltZ: 0, tiltX: 0, drop: 0, shiftX: 0, jolt: 0, prop: 0, cover: 0 });

/**
 * Recarga de la M249 (caja de cinta).
 * @param {number} p progreso 0..1
 * @param {{ x: number, y: number, z: number }} support apoyo de la mano izquierda (guardamanos)
 * @param {BoxSample} out
 */
export function sampleBoxReload(p, support, out) {
  const R = BOX_RELOAD;
  const h = out.hand;
  out.grip = 'open';
  out.prop = 0;
  if (p < R.toCover) {
    lerp3(h, support, BOX.cover, smooth(0, R.toCover, p));
    out.grip = p < R.toCover * 0.5 ? 'handguard' : 'open';
  } else if (p < R.open) {
    lerp3(h, BOX.cover, BOX.coverUp, smooth(R.toCover, R.open, p));
    out.grip = 'pinch';
  } else if (p < R.toBox) {
    lerp3(h, BOX.coverUp, BOX.box, smooth(R.open, R.toBox, p));
  } else if (p < R.out) {
    lerp3(h, BOX.box, BOX.drop, smooth(R.toBox, R.out, p));
    out.grip = 'mag';
    out.prop = 1;
  } else if (p < R.pick) {
    lerp3(h, BOX.drop, BOX.newBox, smooth(R.out, R.pick, p));
    out.prop = p < R.out + (R.pick - R.out) * 0.6 ? 2 : 3;
    out.grip = out.prop === 3 ? 'mag' : 'open';
  } else if (p < R.in) {
    lerp3(h, BOX.newBox, BOX.box, smooth(R.pick, R.in, p));
    out.grip = 'mag';
    out.prop = 3;
  } else if (p < R.belt) {
    lerp3(h, BOX.box, BOX.belt, smooth(R.in, R.belt, p));
    out.grip = 'pin';
  } else if (p < R.toClose) {
    lerp3(h, BOX.belt, BOX.coverUp, smooth(R.belt, R.toClose, p));
  } else if (p < R.close) {
    lerp3(h, BOX.coverUp, BOX.cover, smooth(R.toClose, R.close, p));
  } else {
    lerp3(h, BOX.cover, support, smooth(R.close, 1, p));
    out.grip = p > 0.95 ? 'handguard' : 'open';
  }
  // Tapa: abierta desde que la mano la levanta hasta que la cierra
  out.cover = smooth(R.toCover, R.open, p) * (1 - smooth(R.toClose, R.close, p));
  // El arma sube, se acerca al centro y se ladea a la derecha (se ven la tapa y el lado de la caja); golpes al meter la
  // caja y al cerrar la tapa
  const env = smooth(0, R.toCover, p) * (1 - smooth(R.close, 1, p));
  out.tiltZ = -env * 0.38;
  out.tiltX = env * 0.2;
  out.drop = -env * 0.07;
  out.shiftX = -env * 0.06;
  out.jolt = Math.sin(smooth(R.in - 0.04, R.in, p) * Math.PI) * 0.014 + Math.sin(smooth(R.close - 0.04, R.close, p) * Math.PI) * 0.018;
  return out;
}

/** Fases de la recarga del RPG-7 (fracción). */
export const ROCKET_RELOAD = Object.freeze({ leave: 0.12, down: 0.32, up: 0.58, insert: 0.74, back: 1 });

/**
 * @typedef {{ hand: { x: number, y: number, z: number }, grip: string, tiltZ: number, tiltX: number, drop: number,
 *   jolt: number, rocket: 'none' | 'hand' | 'mounted', along: number }} RocketSample
 * along: cuánto sobresale el cohete de la mano por delante de su asiento en la boca (m, 0 = asentado).
 */
/** @returns {RocketSample} */
export const createRocketSample = () => ({ hand: { x: 0, y: 0, z: 0 }, grip: 'tube', tiltZ: 0, tiltX: 0, drop: 0, jolt: 0, rocket: 'mounted', along: 0 });

const _rkDown = { x: 0, y: 0, z: 0 };
const _rkFront = { x: 0, y: 0, z: 0 };
const _rkSeat = { x: 0, y: 0, z: 0 };

/**
 * Recarga del RPG-7: el cohete entra por la boca.
 * @param {number} p progreso 0..1
 * @param {{ x: number, y: number, z: number }} support empuñadura delantera
 * @param {{ x: number, y: number, z: number }} seat dónde agarra la mano el cohete asentado (cuerpo del cohete)
 * @param {RocketSample} out
 */
export function sampleRocketReload(p, support, seat, out) {
  const R = ROCKET_RELOAD;
  const h = out.hand;
  set3(_rkDown, support.x + 0.14, support.y - 0.36, support.z - 0.08);
  set3(_rkSeat, seat.x + 0.02, seat.y - 0.035, seat.z);
  set3(_rkFront, _rkSeat.x + 0.03, _rkSeat.y - 0.02, _rkSeat.z + 0.3);
  out.grip = 'mag';
  out.rocket = 'none';
  out.along = 0;
  if (p < R.leave) {
    lerp3(h, support, support, 0);
    out.grip = 'tube';
  } else if (p < R.down) {
    lerp3(h, support, _rkDown, smooth(R.leave, R.down, p));
    out.grip = 'open';
    out.rocket = p > R.down - 0.04 ? 'hand' : 'none';
  } else if (p < R.up) {
    lerp3(h, _rkDown, _rkFront, smooth(R.down, R.up, p));
    out.rocket = 'hand';
    out.along = 0.3;
  } else if (p < R.insert) {
    const t = smooth(R.up, R.insert, p);
    lerp3(h, _rkFront, _rkSeat, t);
    out.rocket = 'hand';
    out.along = 0.3 * (1 - t);
  } else {
    lerp3(h, _rkSeat, support, smooth(R.insert + 0.04, R.back, p));
    out.rocket = 'mounted';
    out.grip = p > 0.94 ? 'tube' : 'open';
  }
  // La boca sube un poco y el lanzador se ladea a la izquierda para meter el cohete
  const env = smooth(0, R.leave, p) * (1 - smooth(R.insert, R.back, p));
  out.tiltZ = env * 0.18;
  out.tiltX = env * 0.16;
  out.drop = env * 0.06;
  out.jolt = Math.sin(smooth(R.insert - 0.04, R.insert, p) * Math.PI) * 0.016;
  return out;
}

/**
 * Javelin: baja el lanzador, la izquierda va abajo a por el tubo nuevo, lo sube y lo encaja bajo el visor, y vuelve.
 * @param {number} p
 * @param {{ x: number, y: number, z: number }} support
 * @param {RocketSample} out (rocket/along no se usan)
 */
export function sampleTubeReload(p, support, out) {
  const h = out.hand;
  set3(_rkDown, support.x + 0.12, support.y - 0.38, support.z - 0.12);
  set3(_rkSeat, support.x + 0.05, support.y - 0.02, support.z - 0.16);
  out.rocket = 'mounted';
  out.along = 0;
  out.grip = 'open';
  if (p < 0.3) lerp3(h, support, _rkDown, smooth(0.05, 0.3, p));
  else if (p < 0.62) {
    lerp3(h, _rkDown, _rkSeat, smooth(0.36, 0.62, p));
    out.grip = 'mag';
  } else if (p < 0.72) {
    lerp3(h, _rkSeat, _rkSeat, 0);
    out.grip = 'mag';
  } else lerp3(h, _rkSeat, support, smooth(0.72, 1, p));
  if (p > 0.95 || p < 0.06) out.grip = 'handguard';
  const env = smooth(0, 0.12, p) * (1 - smooth(0.8, 1, p));
  out.tiltZ = env * 0.12;
  out.tiltX = -env * 0.1;
  out.drop = env * 0.1;
  out.jolt = Math.sin(smooth(0.62, 0.68, p) * Math.PI) * 0.016;
  return out;
}

/**
 * Cómo se suelta cada explosivo: 'place' (C4, mina Claymore: se dejan por delante y abajo) u 'overhand' (granadas,
 * bombas de tubo, molotov).
 * @param {{ kind?: string, bounce?: boolean } | undefined} cfg EXPLOSIVES[skin]
 */
export function throwStyle(cfg) {
  return cfg && (cfg.kind === 'mine' || cfg.bounce === false) ? 'place' : 'overhand';
}

/** ¿Se enciende antes de lanzar? (mecha o trapo: molotov y bomba de tubo). */
export function needsLighter(skin) {
  return skin === 'v2:molotov' || skin === 'v2:bomba-tubo';
}

/**
 * @typedef {{ x: number, y: number, z: number, rx: number, ry: number, rz: number, released: boolean, down: boolean }} ThrowSample
 * Desplazamiento del pivote del arma (m, espacio de la cámara) y giro (rad) respecto a la cadera; released = el
 * explosivo ya salió de la mano; down = el brazo bajó (la siguiente sube desde abajo).
 */
/** @returns {ThrowSample} */
export const createThrowSample = () => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, released: false, down: false });

/**
 * Gesto de lanzar en el instante t (0..1 del gesto).
 * - overhand: brazo atrás y abajo, por encima del hombro HACIA LA DERECHA y arriba (nunca por el centro), suelta y baja.
 * - place: la mano baja por delante, deja el explosivo en el suelo (se abre) y vuelve.
 * @param {number} t
 * @param {'overhand' | 'place'} style
 * @param {ThrowSample} out
 */
export function sampleThrow(t, style, out) {
  if (style === 'place') {
    const reach = smooth(0, 0.45, t);
    const back = smooth(0.62, 1, t);
    const k = reach * (1 - back);
    out.x = -0.04 * k;
    out.y = -0.2 * k - 0.25 * back;
    out.z = -0.16 * k;
    out.rx = -0.75 * k;
    out.ry = 0.1 * k;
    out.rz = 0.15 * k;
    out.released = t > 0.5;
    out.down = back > 0.5;
    return out;
  }
  const wind = smooth(0, 0.3, t); // brazo atrás y abajo
  const fling = smooth(0.3, 0.55, t); // lanzamiento
  const drop = smooth(0.55, 0.9, t); // el brazo baja fuera de la vista
  out.x = wind * 0.05 + fling * 0.04;
  out.y = wind * -0.04 + fling * 0.1 - drop * 0.3;
  out.z = wind * 0.09 - fling * 0.22;
  out.rx = wind * 0.5 - fling * 1.1;
  out.ry = wind * 0.1 + fling * 0.15;
  out.rz = 0;
  out.released = t > 0.5;
  out.down = drop > 0.5;
  return out;
}

/** Duración del gesto de encender (s). */
export const LIGHT_DUR = 0.7;
/**
 * Encender comprimido al lanzar sin haberlo encendido antes (clic y soltar rápido): el gesto entero en este tiempo (s),
 * dentro del arranque del lanzamiento (antes de soltar, a la mitad de ~0.42 s).
 */
export const LIGHT_QUICK_S = 0.16;

/**
 * Tiempo del gesto de encender (s, -1 = apagado) en el fotograma siguiente. Encendido = enganchado: sigue hasta que
 * el explosivo sale de la mano y el lanzamiento acaba (entonces se apaga para el siguiente).
 * - preparando (cocinar: mantener G o el clic): avanza a velocidad 1;
 * - lanzando sin haber acabado de encender: avanza comprimido (LIGHT_QUICK_S) para que la llama prenda antes de soltar;
 * - lanzado: se queda (la llama la oculta el viewmodel porque ya no está en la mano);
 * - sin preparar ni lanzar (cancelado, otra arma, terminó el lanzamiento): -1.
 * @param {number} t tiempo actual (-1 = apagado)
 * @param {number} dt
 * @param {{ needs: boolean, preparing: boolean, throwing: boolean, released: boolean }} s
 */
export function stepLightTime(t, dt, s) {
  if (!s.needs || (!s.preparing && !s.throwing)) return -1;
  const step = dt > 0 ? dt : 0;
  const cur = t >= 0 ? t : 0;
  if (s.throwing && !s.released && cur < LIGHT_DUR) return Math.min(LIGHT_DUR, cur + (step * LIGHT_DUR) / LIGHT_QUICK_S);
  if (s.throwing) return cur;
  return t >= 0 ? t + step : 0;
}

/**
 * @typedef {{ reach: number, spark: boolean, flame: number }} LightSample
 * reach: 0 = mechero abajo (fuera de la vista), 1 = junto a la mecha o el trapo; spark: chispa del mechero (el
 * pulgar baja); flame: tamaño de la llama del trapo o la mecha (0..1, se queda encendida hasta lanzar).
 */
/** @returns {LightSample} */
export const createLightSample = () => ({ reach: 0, spark: false, flame: 0 });

/**
 * Encender (t en s desde que empieza a cocinar; < 0 = aún no).
 * @param {number} t
 * @param {LightSample} out
 */
export function sampleLight(t, out) {
  if (!(t >= 0)) {
    out.reach = 0;
    out.spark = false;
    out.flame = 0;
    return out;
  }
  const u = t / LIGHT_DUR;
  out.reach = smooth(0, 0.35, u) * (1 - smooth(0.7, 1, u));
  out.spark = u > 0.38 && u < 0.5;
  out.flame = smooth(0.45, 0.65, u);
  return out;
}
