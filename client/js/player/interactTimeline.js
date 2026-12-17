// client/js/player/interactTimeline.js
// Gestos de las manos en primera persona para lo que se hace con la tecla E y con los drones (puertas, recoger, regalos,
// caja militar, enderezar un vehículo volcado, romper una ventana al saltar por ella, lanzar el dron y su mando): la
// historia de cada gesto en el tiempo. Lógica pura (sin three ni asignaciones por fotograma), probada en
// test/interactTimeline.test.js; las manos las pone fpInteract.js.
//
// Todos siguen el mismo patrón, corto para no estorbar el juego (0.5–0.9 s):
//  - lower: el arma baja y se inclina fuera de la vista (como al curarse, fpHeal.js);
//  - in: las manos suben desde abajo hacia lo que se toca (solo la izquierda o las dos);
//  - act / act2: el gesto (empujar o tirar de la puerta, agarrar, levantar la tapa, el impulso del dron...);
//  - out: las manos bajan fuera de la vista;
//  - raise: el arma vuelve a subir desde abajo (la misma bajada al revés, sin volver a sacarla).
// Las manos solo se ven con el arma ya fuera de la vista (hide) y el arma no vuelve hasta que han bajado.
// Enderezar el vehículo se mantiene (hold): empuja a golpes mientras se pulse E y sale al soltar.
// Los drones: lanzar (Atlas) o coger el mando (Halcón, o volver a un dron en el aire) acaban con el mando en las manos
// en switchAt, cuando la vista pasa al dron (droneControl.js); al volver, el mando baja y el arma sube.

/** Bajada y subida rápida del arma al cortar un gesto (disparar, apuntar, recargar...), s. */
export const INTERACT_FAST_RAISE_S = 0.14;
/** Enderezar: periodo de cada empujón (s), mínimo con las manos en el vehículo (s) y lo más que dura (s). */
export const FLIP_SHOVE_S = 0.5;
export const FLIP_MIN_HOLD_S = 0.3;
export const FLIP_MAX_HOLD_S = 4;
/** Enderezar al soltar: bajada de las manos y subida del arma (s). */
const FLIP_OUT_S = 0.12;
const FLIP_RAISE_S = 0.2;

const W = (a, b) => Object.freeze([a, b]);
/**
 * Tramos de cada gesto (s desde que empieza). hands: 'L' (la izquierda; la derecha sigue con el arma, abajo), 'LR' o
 * '' (sin manos del gesto). prop: el mando del dron en las manos; switchAt: cuándo la vista pasa al dron. startIn: empieza
 * con las manos ya arriba (el mando al volver del dron). dip: la vista baja unos centímetros (recoger, sin estar
 * agachado). releaseAt: el Atlas sale de las manos (arriba del impulso). fling + sendAt: soltar el arma (Y) — el arma
 * se va abajo y afuera y en sendAt se avisa al servidor (el arma siguiente sube con su resorte de sacar).
 */
export const INTERACT_SPECS = Object.freeze({
  door: Object.freeze({ dur: 0.66, hands: 'L', lower: W(0, 0.1), in: W(0.1, 0.24), act: W(0.22, 0.38), act2: null, out: W(0.38, 0.5), raise: W(0.48, 0.66) }),
  loot: Object.freeze({ dur: 0.7, hands: 'L', lower: W(0, 0.12), in: W(0.12, 0.31), act: W(0.28, 0.37), act2: W(0.36, 0.48), out: W(0.44, 0.54), raise: W(0.52, 0.7), dip: Object.freeze([0.08, 0.3, 0.38, 0.58]) }),
  gift: Object.freeze({ dur: 0.84, hands: 'LR', lower: W(0, 0.12), in: W(0.12, 0.32), act: W(0.29, 0.38), act2: W(0.37, 0.56), out: W(0.56, 0.66), raise: W(0.64, 0.84) }),
  crate: Object.freeze({ dur: 0.84, hands: 'LR', lower: W(0, 0.12), in: W(0.12, 0.32), act: W(0.29, 0.38), act2: W(0.37, 0.56), out: W(0.56, 0.66), raise: W(0.64, 0.84) }),
  flip: Object.freeze({ hold: true, hands: 'LR', lower: W(0, 0.12), in: W(0.12, 0.3), act: W(0.12, 0.3), act2: null, out: null, raise: null }),
  window: Object.freeze({ dur: 0.53, hands: 'L', lower: W(0, 0.09), in: W(0.09, 0.18), act: W(0.16, 0.26), act2: null, out: W(0.3, 0.39), raise: W(0.37, 0.53) }),
  drone_launch: Object.freeze({ dur: 0.95, hands: 'LR', lower: W(0, 0.12), in: W(0.12, 0.26), act: W(0.26, 0.44), act2: W(0.46, 0.66), prop: W(0.48, 0.66), switchAt: 0.82, releaseAt: 0.4, out: null, raise: null }),
  drone_link: Object.freeze({ dur: 0.62, hands: 'LR', lower: W(0, 0.12), in: W(0.12, 0.38), act: null, act2: null, prop: W(0.12, 0.38), switchAt: 0.5, out: null, raise: null }),
  drone_return: Object.freeze({ dur: 0.56, hands: 'LR', startIn: true, lower: null, in: null, act: null, act2: null, prop: null, out: W(0.04, 0.3), raise: W(0.28, 0.56) }),
  drop: Object.freeze({ dur: 0.62, hands: '', lower: W(0, 0.2), in: null, act: null, act2: null, fling: W(0, 0.2), sendAt: 0.16, out: null, raise: W(0.44, 0.62) }),
  // Salto de obstáculos (shared/physics/vault.js, mismos nombres que su moveMode): las manos bajan a apoyarse en el borde
  // de la baranda (la izquierda), se agarran arriba de la reja y empujan al pasar (las dos), o sobre el capó (las dos)
  vault: Object.freeze({ dur: 0.62, hands: 'L', lower: W(0, 0.1), in: W(0.1, 0.2), act: W(0.18, 0.36), act2: null, out: W(0.36, 0.46), raise: W(0.44, 0.62) }),
  vault_climb: Object.freeze({ dur: 1, hands: 'LR', lower: W(0, 0.1), in: W(0.1, 0.22), act: W(0.2, 0.5), act2: W(0.5, 0.72), out: W(0.72, 0.84), raise: W(0.82, 1) }),
  vault_hood: Object.freeze({ dur: 0.74, hands: 'LR', lower: W(0, 0.1), in: W(0.1, 0.2), act: W(0.18, 0.46), act2: null, out: W(0.46, 0.56), raise: W(0.54, 0.74) })
});

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** 0 antes del tramo, 1 después, suave en medio (sin tramo: `none`). */
const win = (w, t, none = 0) => (w ? smooth((t - w[0]) / (w[1] - w[0])) : none);

/** Muestra reutilizable de un gesto. */
export function createInteractSample() {
  return { lower: 0, present: 0, inL: 0, inR: 0, act: 0, act2: 0, prop: 0, shove: 0, fling: 0, dip: 0, held: false, hide: false, phase: 'none' };
}

/** Estado reutilizable del gesto en curso (mode: 'idle' | 'active' | 'raise'). */
export function createInteractState() {
  return { kind: null, mode: 'idle', t: 0, releaseT: Infinity, raiseT: 0, raiseFrom: 0 };
}

/**
 * Momento (s) en que un gesto que se mantiene (enderezar) deja de empujar: al soltar, pero con un mínimo de empujón
 * visible y un tope.
 */
export function holdEnd(spec, releaseT) {
  const min = spec.in[1] + FLIP_MIN_HOLD_S;
  return Math.min(FLIP_MAX_HOLD_S, Math.max(min, releaseT));
}

/** Duración total del gesto (s); para enderezar, desde que se suelta (Infinity mientras se mantiene). */
export function interactDuration(kind, releaseT = Infinity) {
  const spec = INTERACT_SPECS[kind];
  if (!spec) return 0;
  if (!spec.hold) return spec.dur;
  const r = holdEnd(spec, releaseT);
  return r + FLIP_OUT_S * 0.8 + FLIP_RAISE_S;
}

/** Cuándo se avisa al servidor (s) en los gestos que lo esperan (soltar el arma), o 0. */
export function interactSendAt(kind) {
  return INTERACT_SPECS[kind]?.sendAt ?? 0;
}

const C = (t, name) => Object.freeze({ t, name });
const NO_CUES = Object.freeze([]);
/**
 * Sonidos de cada gesto (s desde que empieza; nombre de sfxRegistry.INTERACT_SOUNDS), en su momento: la palma contra la
 * hoja o el pestillo de la manija, la tela al coger algo, el papel del regalo, la tapa de madera de la caja, el impulso
 * del Atlas y el clic y el pitido del mando al encenderlo o apagarlo. Enderezar suena en cada empujón (forEachInteractCue).
 */
export const INTERACT_CUES = Object.freeze({
  door: Object.freeze([C(0.27, 'door_push')]),
  door_pull: Object.freeze([C(0.24, 'door_latch')]),
  loot: Object.freeze([C(0.33, 'cloth')]),
  gift: Object.freeze([C(0.31, 'cloth'), C(0.4, 'paper')]),
  crate: Object.freeze([C(0.33, 'crate_lid')]),
  drone_launch: Object.freeze([C(0.4, 'whoosh'), C(0.64, 'ctrl_on')]),
  drone_link: Object.freeze([C(0.36, 'ctrl_on')]),
  drone_return: Object.freeze([C(0.04, 'ctrl_off')]),
  drop: Object.freeze([C(0.16, 'cloth')])
});

/** Los sonidos de un gesto (en las puertas, empujar o tirar). */
export function interactCues(kind, push = true) {
  return INTERACT_CUES[kind === 'door' && !push ? 'door_pull' : kind] || NO_CUES;
}

/**
 * Llama fn(nombre, t) con cada sonido del gesto en (t0, t1]. Enderezar: un golpe en lo más hondo de cada empujón
 * mientras se mantiene.
 * @param {string} kind
 * @param {boolean} push
 * @param {number} t0
 * @param {number} t1
 * @param {number} releaseT
 * @param {(name: string, t: number) => void} fn
 */
export function forEachInteractCue(kind, push, t0, t1, releaseT, fn) {
  if (kind === 'flip') {
    const sp = INTERACT_SPECS.flip;
    const end = holdEnd(sp, releaseT);
    for (let k = 0; k < 64; k++) {
      const t = sp.in[1] + (k + 0.5) * FLIP_SHOVE_S;
      if (t > t1 || t > end) break;
      if (t > t0) fn('shove', t);
    }
    return;
  }
  const list = interactCues(kind, push);
  for (let i = 0; i < list.length; i++) if (list[i].t > t0 && list[i].t <= t1) fn(list[i].name, list[i].t);
}

/** Cuándo pasa la vista al dron (s), o 0 si el gesto no acaba en el dron. */
export function interactSwitchAt(kind) {
  return INTERACT_SPECS[kind]?.switchAt ?? 0;
}

/**
 * La muestra del gesto `kind` en el instante t (s). releaseT: cuándo se soltó (gestos que se mantienen).
 * @param {string} kind
 * @param {number} t
 * @param {number} releaseT
 * @param {ReturnType<typeof createInteractSample>} out
 */
export function sampleInteract(kind, t, releaseT, out) {
  const spec = INTERACT_SPECS[kind];
  out.act = 0;
  out.act2 = 0;
  out.prop = 0;
  out.shove = 0;
  out.fling = 0;
  out.dip = 0;
  out.held = false;
  if (!spec) {
    out.lower = 0;
    out.present = 0;
    out.inL = 0;
    out.inR = 0;
    out.hide = false;
    out.phase = 'none';
    return out;
  }
  let lower;
  let inK;
  let outK;
  if (spec.hold) {
    const r = holdEnd(spec, releaseT);
    const outW0 = r;
    const outW1 = r + FLIP_OUT_S;
    const rw0 = r + FLIP_OUT_S * 0.8;
    lower = win(spec.lower, t) * (1 - smooth((t - rw0) / FLIP_RAISE_S));
    inK = win(spec.in, t);
    outK = smooth((t - outW0) / (outW1 - outW0));
    out.act = win(spec.act, t);
    // Empujones mientras se mantiene (de 0 a 1 y vuelta, sin saltos al empezar), y se apagan al soltar
    const h = t - spec.in[1];
    if (h > 0) out.shove = (0.5 - 0.5 * Math.cos((2 * Math.PI * Math.min(h, r - spec.in[1])) / FLIP_SHOVE_S)) * (1 - outK);
  } else {
    lower = spec.startIn ? 1 : win(spec.lower, t);
    if (spec.raise) lower *= 1 - win(spec.raise, t);
    inK = spec.startIn ? 1 : win(spec.in, t);
    outK = win(spec.out, t);
    out.act = win(spec.act, t);
    out.act2 = win(spec.act2, t);
    out.prop = spec.startIn ? 1 - outK : win(spec.prop, t);
    if (spec.fling) out.fling = win(spec.fling, t) * (spec.raise ? 1 - win(spec.raise, t) : 1);
    if (spec.dip) out.dip = smooth((t - spec.dip[0]) / (spec.dip[1] - spec.dip[0])) * (1 - smooth((t - spec.dip[2]) / (spec.dip[3] - spec.dip[2])));
    // Atlas en las manos hasta lo alto del impulso
    if (spec.releaseAt) out.held = t < spec.releaseAt;
  }
  out.lower = lower;
  out.inL = spec.hands ? inK : 0;
  out.inR = spec.hands === 'LR' ? inK : 0;
  out.present = inK * (1 - outK);
  out.hide = out.present > 1e-3 || lower >= 0.999;
  out.phase = phaseName(spec, t, inK, outK, lower);
  return out;
}

function phaseName(spec, t, inK, outK, lower) {
  if (outK >= 1) return lower > 1e-3 ? 'raise' : 'done';
  if (outK > 0) return 'out';
  if (inK <= 0) return 'lower';
  if (inK < 1) return 'reach';
  if (spec.switchAt && t >= spec.switchAt) return 'switch';
  return 'act';
}

/** Empieza (o vuelve a empezar) un gesto. */
export function startInteract(s, kind) {
  s.kind = kind;
  s.mode = 'active';
  s.t = 0;
  s.releaseT = Infinity;
  s.raiseT = 0;
  s.raiseFrom = 0;
}

/** Se soltó la tecla de un gesto que se mantiene (enderezar). */
export function releaseInteract(s) {
  if (s.mode === 'active' && INTERACT_SPECS[s.kind]?.hold && s.releaseT === Infinity) s.releaseT = s.t;
}

/**
 * Corta el gesto. fast: las manos se quitan y el arma sube rápido desde donde esté (disparar, apuntar, recargar,
 * curarse); si no, todo fuera en el acto (morir, subir a un vehículo, cambiar de arma, sin vista).
 * @param {ReturnType<typeof createInteractState>} s
 * @param {boolean} fast
 * @param {number} lower bajada del arma en este momento (0..1)
 */
export function cancelInteract(s, fast, lower = 1) {
  if (s.mode === 'idle') return;
  if (fast && lower > 1e-3) {
    s.mode = 'raise';
    s.raiseT = 0;
    s.raiseFrom = Math.min(1, lower);
  } else {
    s.mode = 'idle';
    s.kind = null;
  }
}

/**
 * Avanza el gesto dt (s) y deja su muestra en `out`. Devuelve 'end' el fotograma en que acaba (el arma ya arriba).
 * @param {ReturnType<typeof createInteractState>} s
 * @param {number} dt
 * @param {ReturnType<typeof createInteractSample>} out
 */
export function stepInteractState(s, dt, out) {
  if (s.mode === 'idle') {
    sampleInteract(null, 0, Infinity, out);
    return null;
  }
  if (s.mode === 'raise') {
    s.raiseT += dt;
    const k = clamp01(s.raiseT / (INTERACT_FAST_RAISE_S * Math.max(0.3, s.raiseFrom)));
    sampleInteract(null, 0, Infinity, out);
    out.lower = s.raiseFrom * (1 - smooth(k));
    out.phase = 'raise';
    if (k >= 1) {
      s.mode = 'idle';
      s.kind = null;
      out.lower = 0;
      return 'end';
    }
    return null;
  }
  s.t += dt;
  const spec = INTERACT_SPECS[s.kind];
  if (spec?.hold && s.t >= FLIP_MAX_HOLD_S) releaseInteract(s);
  const end = interactDuration(s.kind, s.releaseT);
  sampleInteract(s.kind, Math.min(s.t, end), s.releaseT, out);
  if (s.t >= end) {
    // Los gestos que acaban en el dron no traen bajada propia (la vista ya está en el dron): si siguen a la vista, el
    // mando baja y el arma sube como al volver
    if (spec?.switchAt) {
      startInteract(s, 'drone_return');
      sampleInteract('drone_return', 0, Infinity, out);
      return null;
    }
    s.mode = 'idle';
    s.kind = null;
    return 'end';
  }
  return null;
}

/**
 * Manija de una puerta (world/structures.js doorVisuals: la hoja gira `curAngle` en su bisagra) y si el gesto es empujar
 * (la manija se aleja del jugador al moverse la hoja) o tirar. Escribe { x, y, z, push } en out. Una vez por gesto.
 * @param {{ x: number, y: number, z: number, width: number, height: number, axis: string, hingeMax?: boolean,
 *   swingSign?: number, isOpen?: boolean }} d
 * @param {number} curAngle giro actual de la hoja (rad, sobre +Y)
 * @param {number} px posición del jugador
 * @param {number} pz
 * @param {{ x: number, y: number, z: number, push: boolean }} out
 */
export function doorGrip(d, curAngle, px, pz, out) {
  const sg = d.hingeMax ? -1 : 1;
  const halfW = d.width * 0.5 * sg;
  const along = (d.width - 0.2) * sg;
  const hy = Math.min(1.05, d.height * 0.5);
  // Pivote en la bisagra y manija en su espacio (doorBatch.doorPartLayout)
  let pvx = d.x;
  let pvz = d.z;
  let lx;
  let lz;
  if (d.axis === 'z') {
    pvx -= halfW;
    lx = along;
    lz = 0.08;
  } else {
    pvz -= halfW;
    lx = 0.08;
    lz = along;
  }
  const at = (a, o) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    o.x = pvx + lx * c + lz * s;
    o.z = pvz - lx * s + lz * c;
    return o;
  };
  at(curAngle, out);
  out.y = d.y + hy;
  // Hacia dónde se mueve la hoja: abrir hacia su lado de giro; cerrar, de vuelta a 0
  const opening = !d.isOpen;
  const sw = d.swingSign || 1;
  const step = opening ? sw * 0.35 : curAngle > 0 ? -0.35 : 0.35;
  const hx0 = out.x;
  const hz0 = out.z;
  const nx = pvx + lx * Math.cos(curAngle + step) + lz * Math.sin(curAngle + step);
  const nz = pvz - lx * Math.sin(curAngle + step) + lz * Math.cos(curAngle + step);
  out.push = Math.hypot(nx - px, nz - pz) >= Math.hypot(hx0 - px, hz0 - pz);
  return out;
}
