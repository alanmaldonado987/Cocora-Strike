// client/js/player/chuteSwing.js
// Vaivén del cuerpo colgado del paracaídas (solo dibujo, tercera persona). La postura «vertical estricta» de
// animation.js dejaba el cuerpo como una estatua bajo la tela; aquí se le suma lo que hace un cuerpo que cuelga:
//  - un péndulo con rebote: al acelerar, frenar o virar el cuerpo se atrasa, se pasa y vuelve en un par de vaivenes;
//  - el tirón de la apertura: las piernas se van adelante y regresan;
//  - piernas sueltas: se atrasan respecto al tronco (segundo péndulo) y se mecen un poco, cada una a su ritmo;
//  - un mecido lento de fondo (el aire), para que quieto tampoco quede congelado;
//  - los mandos: al frenar (S) las dos manos bajan; la cabeza mira hacia donde se vira.
// Sin azar ni reloj propio: mismos datos de entrada, mismo resultado (se prueba en test/paracaidasVaiven.test.js).
// soldierAvatar.js lo avanza junto al estado aerodinámico y lo aplica sobre `flight`, las piernas, el cuello y las manos.

const TAU = Math.PI * 2;

export const CHUTE_SWING = Object.freeze({
  /** Vaivenes por segundo del cuerpo bajo la tela y amortiguación (0 = no para nunca, 1 = sin rebote). */
  bodyHz: 0.55,
  bodyDamping: 0.26,
  /** Las piernas: más rápidas y más sueltas que el tronco. */
  legHz: 0.9,
  legDamping: 0.22,
  /** Cuánto arrastra a las piernas la aceleración del tronco (se van al lado contrario). */
  legDrag: 0.85,
  /** Impulso (rad/s) por cada unidad que cambia el avance o el viraje (-1..1). */
  fwdKick: 0.55,
  steerKick: 0.5,
  /** Tirón de la apertura (rad/s): el tronco se va atrás y las piernas adelante. */
  openKick: 0.95,
  openLegKick: 1.5,
  /** Mecido de fondo (rad) en cabeceo y balanceo. */
  ambientPitch: 0.026,
  ambientRoll: 0.036,
  /** Topes (rad) del vaivén del tronco y del de las piernas. */
  maxBody: 0.3,
  maxLeg: 0.42,
  /** Paso de integración (s): avatares lejanos se actualizan a saltos y el resorte no debe dispararse. */
  step: 1 / 60
});

/**
 * @param {number} [seed] desfase del mecido de fondo (cada jugador se mece a su ritmo)
 */
export function createChuteSwing(seed = 0) {
  return {
    seed,
    t: 0,
    active: false,
    lastFwd: 0,
    lastSteer: 0,
    // Tronco: ángulo y velocidad del péndulo (cabeceo: + cabeza adelante; balanceo: + inclinado a su derecha)
    bodyPitch: 0,
    bodyPitchVel: 0,
    bodyRoll: 0,
    bodyRollVel: 0,
    // Piernas respecto al tronco
    legP: 0,
    legPVel: 0,
    legR: 0,
    legRVel: 0,
    flareS: 0,
    headS: 0,
    // Salida (lo que aplica el avatar)
    pitch: 0,
    roll: 0,
    legPitch: 0,
    legRoll: 0,
    /** Desfase de cada pierna (rad): la izquierda suma, la derecha resta. */
    legAlt: 0,
    /** Flexión de más de las rodillas (rad, >= 0). */
    knee: 0,
    /** Frenada (0..1): las manos bajan los mandos. */
    flare: 0,
    /** Giro de la cabeza hacia el viraje (-1..1, + a la derecha). */
    headTurn: 0
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Un paso del resorte amortiguado hacia 0 con una aceleración de fuera; devuelve la aceleración total. */
function spring(s, pos, vel, w, damping, push, dt) {
  const acc = -w * w * s[pos] - 2 * damping * w * s[vel] + push;
  s[vel] += acc * dt;
  s[pos] += s[vel] * dt;
  return acc;
}

/**
 * Avanza el vaivén. Con `active` en false todo vuelve a cero con suavidad (caída libre, suelo).
 * @param {ReturnType<typeof createChuteSwing>} s
 * @param {{ active: boolean, fwd?: number, steer?: number }} input avance (-1 frena .. 1 avanza) y viraje (-1 izquierda .. 1 derecha)
 * @param {number} dt
 */
export function stepChuteSwing(s, input, dt) {
  const K = CHUTE_SWING;
  const total = clamp(dt || 0, 0, 0.25);
  const fwd = clamp(input.fwd || 0, -1, 1);
  const steer = clamp(input.steer || 0, -1, 1);

  if (input.active && !s.active) {
    // Se abre la tela: frena de golpe y el cuerpo pasa de ir tendido a colgar; las piernas se van adelante
    s.bodyPitchVel -= K.openKick;
    s.legPVel -= K.openLegKick;
    s.bodyRollVel += (Math.sin(s.seed * 7.3) >= 0 ? 1 : -1) * 0.22;
    s.lastFwd = fwd;
    s.lastSteer = steer;
  }
  if (input.active) {
    // El cuerpo se atrasa respecto a la tela: al avanzar se queda atrás (cabeza adelante), al virar se va afuera
    // (las piernas, sueltas, reciben el empujón al revés: tardan en seguir al tronco)
    const kickP = (fwd - s.lastFwd) * K.fwdKick;
    const kickR = (steer - s.lastSteer) * K.steerKick;
    s.bodyPitchVel += kickP;
    s.bodyRollVel += kickR;
    s.legPVel -= kickP * K.legDrag;
    s.legRVel -= kickR * K.legDrag;
    s.lastFwd = fwd;
    s.lastSteer = steer;
  }
  s.active = Boolean(input.active);

  const wB = TAU * K.bodyHz;
  const wL = TAU * K.legHz;
  // Fuera del paracaídas se apaga rápido (sin rebote), para no dejar al personaje inclinado al tocar el suelo
  const dB = s.active ? K.bodyDamping : 1;
  const dL = s.active ? K.legDamping : 1;
  let left = total;
  while (left > 1e-6) {
    const h = Math.min(K.step, left);
    left -= h;
    const accP = spring(s, 'bodyPitch', 'bodyPitchVel', wB, dB, 0, h);
    const accR = spring(s, 'bodyRoll', 'bodyRollVel', wB, dB, 0, h);
    spring(s, 'legP', 'legPVel', wL, dL, -accP * K.legDrag, h);
    spring(s, 'legR', 'legRVel', wL, dL, -accR * K.legDrag, h);
  }
  s.bodyPitch = clamp(s.bodyPitch, -K.maxBody, K.maxBody);
  s.bodyRoll = clamp(s.bodyRoll, -K.maxBody, K.maxBody);
  s.legP = clamp(s.legP, -K.maxLeg, K.maxLeg);
  s.legR = clamp(s.legR, -K.maxLeg, K.maxLeg);

  s.t += total;
  const on = s.active ? 1 : 0;
  const k = 1 - Math.exp(-6 * total);
  s.flareS += ((s.active ? Math.max(0, -fwd) : 0) - s.flareS) * k;
  s.headS += (steer * on - s.headS) * (1 - Math.exp(-5 * total));

  // Mecido de fondo: dos ondas lentas que no casan entre sí (no se nota el ciclo)
  const t = s.t;
  const p = s.seed;
  const ambP = (Math.sin(TAU * 0.21 * t + p) + 0.4 * Math.sin(TAU * 0.53 * t + p * 1.7 + 0.9)) * K.ambientPitch * on;
  const ambR = (Math.sin(TAU * 0.17 * t + p + 2.1) + 0.36 * Math.sin(TAU * 0.43 * t + p * 0.6)) * K.ambientRoll * on;

  s.pitch = s.bodyPitch + ambP;
  s.roll = s.bodyRoll + ambR;
  // Las piernas: su atraso, el arrastre del aire al avanzar (se quedan atrás) y recogidas hacia delante al frenar
  s.legPitch = s.legP + (Math.max(0, fwd) * 0.07 - s.flareS * 0.12) * on - ambP * 0.6;
  s.legRoll = s.legR - ambR * 0.5;
  s.legAlt = Math.sin(TAU * 0.29 * t + p + 1.1) * 0.045 * on;
  s.knee = (Math.abs(s.legP) * 0.55 + s.flareS * 0.2 + (0.5 + 0.5 * Math.sin(TAU * 0.24 * t + p * 1.3)) * 0.05) * on;
  s.flare = s.flareS;
  s.headTurn = s.headS;
  return s;
}
