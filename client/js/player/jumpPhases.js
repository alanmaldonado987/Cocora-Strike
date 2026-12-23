// client/js/player/jumpPhases.js
// Salto en tres fases, como en los juegos de acción (módulo puro: se prueba en Node).
//  1. Despegue: el comienzo del salto de Meshy (empuje y pies dejando el suelo), unas décimas al pulsar.
//  2. Aire: tres poses del mismo clip mezcladas por la velocidad vertical de la simulación (subiendo con las piernas
//     recogiéndose, arriba recogidas, cayendo estiradas buscando el suelo). Así la pose sigue al arco real del salto,
//     dure lo que dure: un salto a un techo bajo, uno desde un balcón o una caída larga.
//  3. Aterrizaje según la velocidad de caída: un hundimiento corto de cadera con las rodillas (IK de piernas en el
//     avatar) en los saltos normales y corriendo; el clip de amortiguar solo tras una caída fuerte y casi quieto.
// Medidas del clip (anim_salto_inicio_aire_caida, s del original): preparación 0-0,45, empuje hasta 0,55, arriba
// 0,80-0,85 con las rodillas a ~130°, piernas estiradas a 1,0-1,05, primer apoyo 1,10. El clip del juego ya viene
// recortado a 0,45-1,10 (parkourClips.js, PARKOUR_TRIM): los tiempos de aquí son de ese tramo.

/** Despegue (s): del tramo recortado, empuje y pies dejando el suelo; luego manda el aire. */
export const JUMP_TAKEOFF_S = 0.2;
/** Instantes del salto recortado que hacen de pose en el aire (s). */
export const JUMP_AIR_POSES = Object.freeze({ rise: 0.23, apex: 0.37, fall: 0.55 });
/** Nombres de los clips de pose (uno por instante; se hacen al armar el grafo). */
export const JUMP_AIR_CLIPS = Object.freeze({ rise: 'salto_aire_sube', apex: 'salto_aire_arriba', fall: 'salto_aire_cae' });
/**
 * Anclas del árbol del aire (velocidad vertical, m/s). El salto sale a 7,6 m/s (MOVEMENT_CONFIG.jumpVelocity): al acabar
 * el despegue va a ~3 m/s, casi en la pose de subida.
 */
export const AIR_ANCHORS = Object.freeze({ fall: -6, apex: 0, rise: 4 });
/** Al bajar un bordillo o un escalón, el modo FALL dura un instante: antes de esto (s) sigue la marcha. */
export const FALL_GRACE_S = 0.12;
/** En el aire menos que esto (s), al tocar el suelo no hay aterrizaje (tropiezos con escalones). */
export const LAND_MIN_AIR_S = 0.12;

/** Velocidad de caída (m/s) desde la que se amortigua con el clip (caer de unos 2 m: v² = 2·g·h con g = 22). */
export const LAND_CLIP_MIN_IMPACT = 9.5;
/** Por encima de esto (m/s) ya no se amortigua con el clip: se sigue corriendo y solo baja la cadera. */
export const LAND_CLIP_MAX_SPEED = 3;
/** Lo que dura el clip de amortiguar (s): más cuanto más fuerte la caída. */
const LAND_CLIP_S_MIN = 0.34;
const LAND_CLIP_S_MAX = 0.55;
const LAND_CLIP_FULL_IMPACT = 18;

/** Hundimiento de cadera al aterrizar: desde qué caída (m/s), con cuál es el máximo y cuánto (m). */
const LAND_DIP_MIN_IMPACT = 3;
const LAND_DIP_FULL_IMPACT = 13;
export const LAND_DIP_MAX_M = 0.11;
/** Lo que tarda en llegar abajo (s): más en las caídas fuertes. */
const LAND_DIP_TAU_S = 0.07;
const LAND_DIP_TAU_EXTRA_S = 0.035;
/** Pasado esto (s) el hundimiento ya volvió (queda menos del 5 %). */
export const LAND_DIP_SPAN_S = 0.65;
/** Inclinación del tronco hacia delante por metro de hundimiento (rad/m). */
export const LAND_DIP_LEAN = 1.6;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Valor de mezcla del árbol del aire para una velocidad vertical (m/s). */
export function airBlend(vy) {
  const v = Number.isFinite(vy) ? vy : 0;
  return Math.max(AIR_ANCHORS.fall, Math.min(AIR_ANCHORS.rise, v));
}

/** ¿Despegando? Solo al saltar (no al caer de un borde) y en las primeras décimas. */
export function isTakeoff(moveMode, airT, jumpMode) {
  return moveMode === jumpMode && airT < JUMP_TAKEOFF_S;
}

/** Velocidad de caída al tocar el suelo (m/s, positiva) o 0 si fue un tropiezo. */
export function landingImpact(lastAirVy, airT) {
  if (!(airT >= LAND_MIN_AIR_S) || !Number.isFinite(lastAirVy)) return 0;
  return Math.max(0, -lastAirVy);
}

/** Lo que dura el clip de amortiguar (s) o 0 si la caída no lo pide. */
export function landingClipSeconds(impact) {
  if (!(impact >= LAND_CLIP_MIN_IMPACT)) return 0;
  const k = clamp01((impact - LAND_CLIP_MIN_IMPACT) / (LAND_CLIP_FULL_IMPACT - LAND_CLIP_MIN_IMPACT));
  return LAND_CLIP_S_MIN + (LAND_CLIP_S_MAX - LAND_CLIP_S_MIN) * k;
}

/**
 * Hundimiento de la cadera (m, positivo hacia abajo) `t` s después de tocar el suelo: baja rápido y vuelve sin rebote
 * (A · (t/τ) · e^(1 − t/τ), máximo A en t = τ).
 */
export function landingDipAt(t, impact) {
  if (!(t > 0) || t > LAND_DIP_SPAN_S) return 0;
  const k = clamp01((impact - LAND_DIP_MIN_IMPACT) / (LAND_DIP_FULL_IMPACT - LAND_DIP_MIN_IMPACT));
  if (k <= 0) return 0;
  const tau = LAND_DIP_TAU_S + LAND_DIP_TAU_EXTRA_S * k;
  const u = t / tau;
  return LAND_DIP_MAX_M * k * u * Math.exp(1 - u);
}
