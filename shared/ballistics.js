// shared/ballistics.js
// Balística compartida (cliente y servidor).
// 1) Tiro parabólico de morteros, tatucos y lanzables: el servidor lanza con solveLobVelocity e integra la parábola
//    exacta (ver rust/cocora-sala/src/explosivos.rs); el cliente dibuja con lobPointAt la misma curva.
// 2) Trayectoria de las balas: parábola con la velocidad de salida de cada arma (bulletLaunchVelocity). El servidor
//    las hace volar tick a tick con shared/bulletSim.js; computeBulletPath da la misma curva en tramos (trazadoras del
//    cliente y pruebas).
// @ts-check

import { EXPLOSIVE_GRAVITY, BALLISTICS_CONFIG } from './config.js';
import { dcos, dsin, dtan } from './detMath.js';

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
    const cosT = dcos(theta);
    const denom = 2 * (cosT * cosT) * (d * dtan(theta) - h);
    if (denom > 0.01) {
      const v = Math.sqrt((gravity * d * d) / denom);
      const vh = v * dcos(theta);
      return { x: (dx / d) * vh, y: v * dsin(theta), z: (dz / d) * vh };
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

// ==================== TRAYECTORIA DE BALAS ====================

/**
 * Trayectoria de una bala como polilínea: `count` tramos entre `count + 1` puntos (x, y, z intercalados en `pts`).
 * Se reutiliza entre disparos (sin asignar memoria por disparo).
 * @typedef {{ count: number, pts: Float64Array, totalLen: number, flightTime: number }} BulletPath
 */

/** @returns {BulletPath} */
export function createBulletPath() {
  return { count: 0, pts: new Float64Array((BALLISTICS_CONFIG.maxSegments + 1) * 3), totalLen: 0, flightTime: 0 };
}

/**
 * Parábola de una bala. La bala sale con velocidad `muzzleVelocity` hacia (dx, dy, dz) (normalizada) corregida para
 * cruzar la línea de mira a `zeroRange` m (la mira "pone a cero" el arma); desde ahí la gravedad la hace caer.
 * Las armas sin `muzzleVelocity` (cuerpo a cuerpo) dan un único tramo recto.
 * @param {number} ox
 * @param {number} oy
 * @param {number} oz
 * @param {number} dx
 * @param {number} dy
 * @param {number} dz
 * @param {{ range: number, muzzleVelocity?: number, bulletGravity?: number, zeroRange?: number }} spec
 * @param {BulletPath} out
 * @param {number} [range] alcance máximo (por defecto el del arma)
 * @returns {BulletPath}
 */
export function computeBulletPath(ox, oy, oz, dx, dy, dz, spec, out, range = spec.range) {
  const pts = out.pts;
  const v = spec.muzzleVelocity || 0;
  pts[0] = ox;
  pts[1] = oy;
  pts[2] = oz;
  if (!(v > 0)) {
    pts[3] = ox + dx * range;
    pts[4] = oy + dy * range;
    pts[5] = oz + dz * range;
    out.count = 1;
    out.totalLen = range;
    out.flightTime = 0;
    return out;
  }
  const g = bulletGravityOf(spec);
  bulletLaunchVelocity(spec, dx, dy, dz, _launch);
  const vx = _launch.x;
  const vy = _launch.y;
  const vz = _launch.z;
  const flightTime = range / Math.hypot(vx, vy, vz);
  let n = Math.ceil(range / BALLISTICS_CONFIG.segmentLengthM);
  if (n < BALLISTICS_CONFIG.minSegments) n = BALLISTICS_CONFIG.minSegments;
  else if (n > BALLISTICS_CONFIG.maxSegments) n = BALLISTICS_CONFIG.maxSegments;
  let total = 0;
  let px = ox;
  let py = oy;
  let pz = oz;
  for (let i = 1; i <= n; i++) {
    const t = (flightTime * i) / n;
    const x = ox + vx * t;
    const y = oy + vy * t - 0.5 * g * t * t;
    const z = oz + vz * t;
    const k = i * 3;
    pts[k] = x;
    pts[k + 1] = y;
    pts[k + 2] = z;
    total += Math.hypot(x - px, y - py, z - pz);
    px = x;
    py = y;
    pz = z;
  }
  out.count = n;
  out.totalLen = total;
  out.flightTime = flightTime;
  return out;
}

/** Gravedad efectiva de la bala de un arma (m/s²). @param {{ bulletGravity?: number }} spec */
export function bulletGravityOf(spec) {
  return (spec.bulletGravity ?? 9.81) * BALLISTICS_CONFIG.gravityScale;
}

const _launch = { x: 0, y: 0, z: 0 };

/**
 * Velocidad de salida (m/s) hacia (dx, dy, dz) normalizada, con la corrección de la puesta a cero: velocidad vertical
 * extra para anular la caída hasta zeroRange (la mira "cruza" la trayectoria ahí).
 * @param {{ muzzleVelocity?: number, bulletGravity?: number, zeroRange?: number }} spec
 * @param {number} dx
 * @param {number} dy
 * @param {number} dz
 * @param {Vec3} out
 * @returns {Vec3}
 */
export function bulletLaunchVelocity(spec, dx, dy, dz, out) {
  const v = spec.muzzleVelocity || 0;
  const lift = v > 0 ? 0.5 * bulletGravityOf(spec) * ((spec.zeroRange ?? 0) / v) : 0;
  out.x = dx * v;
  out.y = dy * v + lift;
  out.z = dz * v;
  return out;
}

/**
 * Segundos que tarda la bala en recorrer `dist` metros (para retardo visual de trazadoras e impactos).
 * @param {{ muzzleVelocity?: number }} spec
 * @param {number} dist
 */
export function bulletTimeOfFlight(spec, dist) {
  return spec.muzzleVelocity ? dist / spec.muzzleVelocity : 0;
}

/**
 * Multiplicador de daño por distancia: 1 hasta falloffStart, baja linealmente hasta minDamageMult en falloffEnd.
 * @param {{ falloffStart?: number, falloffEnd?: number, minDamageMult?: number }} spec
 * @param {number} dist metros recorridos por la bala
 */
export function damageFalloffMult(spec, dist) {
  const start = spec.falloffStart;
  const end = spec.falloffEnd;
  const min = spec.minDamageMult ?? 1;
  if (start === undefined || end === undefined || min >= 1 || dist <= start) return 1;
  if (dist >= end) return min;
  return 1 + ((min - 1) * (dist - start)) / (end - start);
}

/**
 * Cuánto cae la bala (m) respecto a la línea de mira a `dist` metros: negativo = por debajo de la mira.
 * Útil para pruebas y para mostrar la corrección de puntería.
 * @param {{ range: number, muzzleVelocity?: number, bulletGravity?: number, zeroRange?: number }} spec
 * @param {number} dist
 */
export function bulletDropAt(spec, dist) {
  const v = spec.muzzleVelocity || 0;
  if (!(v > 0)) return 0;
  const g = bulletGravityOf(spec);
  const t = dist / v;
  return 0.5 * g * (spec.zeroRange ?? 0) * t / v - 0.5 * g * t * t;
}
