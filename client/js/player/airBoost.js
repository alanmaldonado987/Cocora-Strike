// client/js/player/airBoost.js
// Gesto del segundo salto (MOVEMENT_CONFIG.airJumpVelocity) en tercera persona: en el aire, el cuerpo se recoge de golpe
// (rodillas arriba, tronco adelante) y enseguida patea hacia abajo y se estira, como empujándose contra el aire. Dura
// medio segundo y va encima de la pose de salto de siempre (jumpPhases.js).
//
// No viaja por la red: cada avatar lo arranca al ver que su velocidad vertical sube de golpe estando en el aire (la del
// jugador local sale de la simulación; la de los demás, de su instantánea). Así lo ven todos sin un mensaje nuevo.
// Lógica pura salvo applyAirBoost (gira huesos con la función que le pasen): se prueba en Node.

/** Tiempos del gesto (s) y lo que la velocidad vertical tiene que subir de un fotograma al siguiente para arrancarlo. */
export const AIR_BOOST = Object.freeze({
  duration: 0.5,
  // Recogerse: sube en 0,07 s, aguanta hasta 0,15 y se deshace hasta 0,32
  tuckIn: 0.07,
  tuckHold: 0.15,
  tuckOut: 0.32,
  // Patada y estirón: de 0,14 a 0,30 s, se va hasta el final
  kickStart: 0.14,
  kickPeak: 0.3,
  // El salto normal nace en el suelo: en el aire, la velocidad vertical solo sube así con el segundo salto
  minRise: 4,
  minVy: 3,
  // La subida se mide contra lo más bajo de este rato (s): la velocidad de los demás jugadores llega suavizada entre
  // instantáneas (50 ms) y de un fotograma al siguiente no alcanza a subir tanto
  riseWindow: 0.15
});

const smooth = (x) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};

/** Estado del gesto (uno por avatar). t < 0: no hay gesto. */
export function createAirBoostState() {
  return { t: -1, lastVy: 0, wasInAir: false, lowVy: 0, lowAge: 0 };
}

/**
 * ¿Acaba de dar el segundo salto? En el aire antes y ahora, y la velocidad vertical subió de golpe.
 * @param {number} prevVy m/s en el fotograma anterior
 * @param {number} vy m/s ahora
 * @param {boolean} wasInAir
 * @param {boolean} inAir
 */
export function isAirBoost(prevVy, vy, wasInAir, inAir) {
  return wasInAir && inAir && vy >= AIR_BOOST.minVy && vy - prevVy >= AIR_BOOST.minRise;
}

/**
 * Avanza el gesto y lo arranca si toca. Llamar una vez por fotograma animado.
 * @param {ReturnType<typeof createAirBoostState>} s
 * @param {number} dt s
 * @param {number} vy velocidad vertical (m/s)
 * @param {boolean} inAir saltando o cayendo (no en paracaídas, ni nadando, ni saltando un obstáculo)
 * @returns {boolean} true si arrancó en este fotograma
 */
export function stepAirBoost(s, dt, vy, inAir) {
  // Lo más bajo que estuvo la velocidad en el último rato, sin salir del aire
  if (!inAir || !s.wasInAir || vy <= s.lowVy || s.lowAge >= AIR_BOOST.riseWindow) {
    s.lowVy = vy;
    s.lowAge = 0;
  } else s.lowAge += dt;
  const started = s.t < 0 && isAirBoost(Math.min(s.lastVy, s.lowVy), vy, s.wasInAir, inAir);
  if (started) {
    s.t = 0;
    s.lowVy = vy;
    s.lowAge = 0;
  }
  else if (s.t >= 0) {
    s.t += dt;
    // En el suelo se corta: aterrizar manda (applyLandingDip)
    if (s.t >= AIR_BOOST.duration || !inAir) s.t = -1;
  }
  s.lastVy = vy;
  s.wasInAir = inAir;
  return started;
}

/**
 * Cuánto de cada parte del gesto hay a los t s: `tuck` (recogido) y `kick` (patada y estirón), de 0 a 1.
 * @param {number} t
 * @param {{ tuck: number, kick: number }} out
 */
export function airBoostWeights(t, out) {
  out.tuck = 0;
  out.kick = 0;
  if (!(t >= 0) || t >= AIR_BOOST.duration) return out;
  out.tuck = smooth(t / AIR_BOOST.tuckIn) * (1 - smooth((t - AIR_BOOST.tuckHold) / (AIR_BOOST.tuckOut - AIR_BOOST.tuckHold)));
  out.kick = smooth((t - AIR_BOOST.kickStart) / (AIR_BOOST.kickPeak - AIR_BOOST.kickStart)) * (1 - smooth((t - AIR_BOOST.kickPeak) / (AIR_BOOST.duration - AIR_BOOST.kickPeak)));
  return out;
}

const _w = { tuck: 0, kick: 0 };

// Patada (rad): la pose de salto ya trae las rodillas dobladas, así que hay que deshacerla para que las piernas se
// vean estiradas hacia abajo. Medido en partida: con menos, el pie apenas baja respecto a la caída normal
const KICK = { thighL: 0.5, thighR: 0.6, kneeL: 0.85, kneeR: 0.95 };

/**
 * Aplica el gesto sobre la pose de salto. Mismos ejes y signos que tpVault.js: muslo negativo = rodilla arriba; rodilla
 * positiva = doblada; tronco positivo = hacia delante.
 * @param {Map<string, any>} bones
 * @param {(bone: any, axis: any, angle: number) => void} rotate rotateBoneWorld
 * @param {{ lateral: any, forward: any }} axes ejes del mundo del cuerpo (lateral = su izquierda)
 * @param {ReturnType<typeof createAirBoostState>} s
 * @returns {boolean} si aplicó algo
 */
export function applyAirBoost(bones, rotate, axes, s) {
  if (s.t < 0) return false;
  const { tuck, kick } = airBoostWeights(s.t, _w);
  if (tuck < 0.005 && kick < 0.005) return false;
  // Recogido: rodillas al pecho (una algo más que la otra) y tronco encogido hacia delante
  // Patada: las piernas bajan un poco más allá de rectas y el tronco se arquea atrás, el pecho arriba
  const pitch = 0.34 * tuck - 0.2 * kick;
  rotate(bones.get('Spine02'), axes.lateral, pitch * 0.45);
  rotate(bones.get('Spine01'), axes.lateral, pitch * 0.55);
  rotate(bones.get('neck'), axes.lateral, -pitch * 0.5); // la cabeza sigue mirando al frente
  rotate(bones.get('LeftUpLeg'), axes.lateral, -0.95 * tuck + KICK.thighL * kick);
  rotate(bones.get('RightUpLeg'), axes.lateral, -1.15 * tuck + KICK.thighR * kick);
  rotate(bones.get('LeftLeg'), axes.lateral, 1.45 * tuck - KICK.kneeL * kick);
  rotate(bones.get('RightLeg'), axes.lateral, 1.6 * tuck - KICK.kneeR * kick);
  return true;
}
