// client/js/player/airPose.js
// Las posturas en el aire, del salto del avión al suelo (solo dibujo, tercera persona): medidas de piernas y manos, la
// apertura del paracaídas en sus tiempos y la preparación del aterrizaje. Sin three ni reloj propio: mismos datos, mismo
// resultado (se prueba en test/paracaidasPoses.test.js). soldierAvatar.js las lleva a los huesos.

/**
 * Piernas, en el espacio del cuerpo (+Z al frente): `thigh` es el muslo desde la vertical (+ adelante), `knee` la flexión
 * de la rodilla, `ankle` el ángulo del pie con la pantorrilla (1,57 = pie plano de estar de pie; cuanto menos, más en
 * punta), `halfX` la mitad de la separación entre tobillos (m) y `turnout` el giro de cada pierna hacia fuera (rad).
 */
export const AIR_LEGS = Object.freeze({
  /** Caída libre: muslos atrás, rodillas ~45°, pies arriba y atrás con las puntas estiradas. */
  arch: Object.freeze({ thigh: -0.36, knee: 0.82, ankle: 0.3, halfX: 0.21, turnout: 0 }),
  /** Picada (W): cuerpo recto, piernas juntas. */
  dive: Object.freeze({ thigh: -0.02, knee: 0.06, ankle: 0.3, halfX: 0.11, turnout: 0 }),
  /** Colgado de la tela, las bolsas o los globos: algo sentado en el arnés, rodillas blandas y puntas hacia abajo. */
  hang: Object.freeze({ thigh: 0.52, knee: 0.9, ankle: 0.55, halfX: 0.085, turnout: 0 }),
  /** Para aterrizar: pies juntos y por delante, casi planos. */
  land: Object.freeze({ thigh: 0.72, knee: 0.36, ankle: 1.35, halfX: 0.065, turnout: 0 }),
  /** Sombrilla: rectas y juntas, talones pegados y puntas abiertas (primera posición de ballet). */
  poppins: Object.freeze({ thigh: 0, knee: 0, ankle: 1.28, halfX: 0.058, turnout: 0.62 })
});

/**
 * Manos respecto al cuello, en ejes del cuerpo (m; x hacia fuera de su lado, y arriba, z adelante) y hacia dónde apunta
 * cada codo (`pole`, mismo marco).
 */
export const AIR_HANDS = Object.freeze({
  /** Caída libre: brazos abiertos, codos a ~90° y manos a la altura de la cabeza. */
  arch: Object.freeze({ x: 0.43, y: 0.2, z: 0.07, pole: Object.freeze([0.8, -0.1, -0.05]) }),
  /** Picada: pegados a los costados. */
  dive: Object.freeze({ x: 0.2, y: -0.44, z: -0.06, pole: Object.freeze([0.45, -0.2, -0.4]) }),
  /** Planeando: en los mandos, a la altura de las orejas o más arriba. */
  toggles: Object.freeze({ x: 0.25, y: 0.23, z: 0.12, pole: Object.freeze([0.7, -0.35, 0.05]) }),
  /** Frenando: los mandos abajo, junto a la cadera. */
  brake: Object.freeze({ x: 0.24, y: -0.46, z: 0.1, pole: Object.freeze([0.35, -0.2, -0.75]) }),
  /** Sombrilla: la izquierda abajo, con el bolso. */
  bag: Object.freeze({ x: 0.27, y: -0.5, z: 0.08, pole: Object.freeze([0.5, -0.2, -0.45]) }),
  /** Globos: la izquierda suelta, algo abierta. */
  free: Object.freeze({ x: 0.36, y: -0.43, z: 0.07, pole: Object.freeze([0.6, -0.1, -0.4]) }),
  /** Lanzar el piloto: la derecha atrás, a la base de la mochila. */
  pilotThrow: Object.freeze({ x: 0.13, y: -0.43, z: -0.24, pole: Object.freeze([0.7, -0.2, -0.3]) }),
  /** Y la izquierda por encima de la cabeza, para compensar. */
  pilotBalance: Object.freeze({ x: 0.17, y: 0.44, z: 0.08, pole: Object.freeze([0.7, 0.15, 0]) })
});

/** Tiempos de la apertura (s): el gesto de sacar el piloto y el tirón que pone el cuerpo vertical. */
export const CHUTE_OPEN = Object.freeze({ pilotSec: 0.45, plainSec: 0.08, jerkSec: 0.5 });

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => {
  const u = clamp01(v);
  return u * u * (3 - 2 * u);
};

export function createChuteOpening() {
  return { upright: 1, reach: 0, canopy: 1, legKick: 0, done: true };
}

/**
 * La apertura a los `t` s de tirar. Con `pilot` (paracaídas de arnés) va primero el gesto de la mano atrás; sin él
 * (sombrilla, globos, bicicleta) el cuerpo se endereza casi enseguida.
 * `upright` 0 (horizontal, como en caída) → 1 (colgado); `reach` peso del gesto de las manos; `canopy` tamaño de la tela
 * (0..1); `legKick` cuánto se van las piernas adelante de más (rad) con el tirón.
 * @param {ReturnType<typeof createChuteOpening>} out
 */
export function sampleChuteOpening(out, t, pilot) {
  const wait = pilot ? CHUTE_OPEN.pilotSec : CHUTE_OPEN.plainSec;
  const u = (t - wait) / CHUTE_OPEN.jerkSec;
  out.upright = smooth(u);
  out.reach = pilot ? smooth(t / 0.2) * (1 - smooth((t - wait) / 0.18)) : 0;
  out.canopy = t < wait * 0.85 ? 0 : 0.2 + 0.8 * smooth((t - wait * 0.85) / CHUTE_OPEN.jerkSec);
  out.legKick = Math.sin(Math.PI * clamp01(u)) * 0.45;
  out.done = u >= 1;
  return out;
}

/** 0..1: cuánto prepara el aterrizaje a `height` m del suelo. */
export function landingWeight(height) {
  return Number.isFinite(height) ? smooth((6.5 - height) / 4.5) : 0;
}
