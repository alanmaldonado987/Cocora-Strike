// client/js/player/detonatorGesture.js
// Gesto del detonador en tercera persona (tarea 17): al llegar EXPLOSIVE_DETONATOR (o al pulsarlo uno mismo), el avatar
// sube la mano derecha delante del pecho con el detonador (el mismo modelo de primera persona, world/explosiveModels.js),
// el pulgar quita el seguro, aprieta la palanca y la baja. Lógica pura (tiempos y pesos), probada en
// test/detonatorGesture.test.js; soldierAvatar.js la aplica con IK de dos huesos sobre la pose del clip.

/** Tiempos (s) desde que empieza: subir, quitar el seguro, apretar, sostener, soltar y bajar. */
export const DETONATOR_GESTURE = Object.freeze({
  raiseS: 0.25,
  safetyS: 0.15,
  pressAtS: 0.48,
  pressDownS: 0.07,
  holdS: 0.18,
  releaseS: 0.12,
  lowerFromS: 0.95,
  durationS: 1.25
});
const G = DETONATOR_GESTURE;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/**
 * @typedef {{ blend: number, safety: number, press: number, done: boolean }} DetonatorGestureSample
 * blend: cuánto manda el gesto sobre el brazo (0..1); safety: seguro quitado (0..1); press: palanca apretada (0..1).
 */

/** @returns {DetonatorGestureSample} */
export const createDetonatorGestureSample = () => ({ blend: 0, safety: 0, press: 0, done: true });

/**
 * Muestra del gesto en t segundos (t < 0: sin gesto). Sin asignaciones (escribe en out).
 * @param {number} t
 * @param {DetonatorGestureSample} out
 */
export function sampleDetonatorGesture(t, out) {
  if (!(t >= 0) || t >= G.durationS) {
    out.blend = 0;
    out.safety = 0;
    out.press = 0;
    out.done = true;
    return out;
  }
  out.done = false;
  out.blend = smooth(t / G.raiseS) * (1 - smooth((t - G.lowerFromS) / (G.durationS - G.lowerFromS)));
  out.safety = smooth((t - G.raiseS) / G.safetyS);
  const p = t - G.pressAtS;
  if (p < 0) out.press = 0;
  else if (p < G.pressDownS) out.press = p / G.pressDownS;
  else if (p < G.pressDownS + G.holdS) out.press = 1;
  else out.press = 1 - clamp01((p - G.pressDownS - G.holdS) / G.releaseS);
  return out;
}
