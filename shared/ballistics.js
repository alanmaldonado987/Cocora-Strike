// shared/ballistics.js
// Tiro parabólico de morteros, tatucos y lanzables (cliente y servidor). El servidor lanza con solveLobVelocity e
// integra la parábola exacta (ver server/room/explosives.js); el cliente dibuja con lobPointAt la misma curva, así
// la trayectoria que ve el artillero es la que sigue la granada.
// @ts-check

import { EXPLOSIVE_GRAVITY } from './config.js';

/** @typedef {{ x: number, y: number, z: number }} Vec3 */

/**
 * Velocidad inicial para llegar de `from` a `to` con un ángulo de lanzamiento fijo (tiro parabólico).
 * Si el objetivo está muy alto para ese ángulo, el ángulo sube hasta que haya solución.
 * @param {Vec3} from
 * @param {Vec3} to
 * @param {number} angleDeg
 * @param {number} [gravity]
 * @returns {Vec3}
 */
export function solveLobVelocity(from, to, angleDeg, gravity = EXPLOSIVE_GRAVITY) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.5) return { x: 0, y: Math.sqrt(2 * gravity * 3), z: 0 };
  const h = to.y - from.y;
  let theta = (angleDeg * Math.PI) / 180;
  for (let i = 0; i < 6; i++) {
    const denom = 2 * Math.cos(theta) ** 2 * (d * Math.tan(theta) - h);
    if (denom > 0.01) {
      const v = Math.sqrt((gravity * d * d) / denom);
      const vh = v * Math.cos(theta);
      return { x: (dx / d) * vh, y: v * Math.sin(theta), z: (dz / d) * vh };
    }
    theta = Math.min(1.45, theta + 0.08);
  }
  return { x: (dx / d) * 8, y: 18, z: (dz / d) * 8 };
}

/**
 * Punto de la parábola `t` segundos después del lanzamiento.
 * @param {Vec3} from
 * @param {Vec3} v velocidad inicial
 * @param {number} t
 * @param {number} [gravity]
 * @param {Vec3} [out]
 * @returns {Vec3}
 */
export function lobPointAt(from, v, t, gravity = EXPLOSIVE_GRAVITY, out = { x: 0, y: 0, z: 0 }) {
  out.x = from.x + v.x * t;
  out.y = from.y + v.y * t - 0.5 * gravity * t * t;
  out.z = from.z + v.z * t;
  return out;
}

/**
 * Lleva el objetivo al alcance del arma conservando su rumbo: distancia horizontal en [minRange, maxRange].
 * La altura del punto ajustado la pone quien llama (suelo en ese punto).
 * @param {Vec3} from
 * @param {Vec3} target
 * @param {number} minRange
 * @param {number} maxRange
 * @returns {{ x: number, z: number, dist: number, clamped: boolean }}
 */
export function clampLobTarget(from, target, minRange, maxRange) {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return { x: from.x, z: from.z + minRange, dist: minRange, clamped: true };
  const dist = Math.min(maxRange, Math.max(minRange, d));
  return { x: from.x + (dx / d) * dist, z: from.z + (dz / d) * dist, dist, clamped: dist !== d };
}
