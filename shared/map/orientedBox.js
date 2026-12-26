// shared/map/orientedBox.js
// Colisión de una caja ORIENTADA (yaw libre) usando solo cajas alineadas a los ejes (AABB), que es lo que entiende
// SpatialCollisionIndex. Una sola AABB de un rectángulo girado es mucho más grande que el rectángulo (una cerca de
// 3.5 m a 45° ocupaba un cuadrado de ~2.7 m de lado: muro invisible). Aquí el rectángulo se corta en tramos a lo
// largo de su eje largo, y cada tramo lleva su propia AABB, que se pega al modelo con un sobrante de ~10 cm.
// @ts-check

import { dcos, dsin } from '../detMath.js';

/** Sobrante máximo (m) permitido de cada AABB respecto del rectángulo real. */
const MAX_OVERHANG = 0.1;
const MAX_SEGMENTS = 10;

/**
 * Añade al índice las AABB que cubren un rectángulo orientado en XZ.
 * Convención de Three.js: con rotación Y = yaw, el eje local X apunta a (cos yaw, -sin yaw) y el Z a (sin yaw, cos yaw).
 * @param {import('../spatial.js').SpatialCollisionIndex} colliders
 * @param {number} cx centro X
 * @param {number} cz centro Z
 * @param {number} halfX semilargo en el eje local X (antes de girar)
 * @param {number} halfZ semilargo en el eje local Z (antes de girar)
 * @param {number} yaw giro en Y (rad)
 * @param {number} minY
 * @param {number} maxY
 * @param {boolean} walkableTop
 * @param {string} tag
 * @returns {Array<object>} colisionadores creados
 */
export function addOrientedBox(colliders, cx, cz, halfX, halfZ, yaw, minY, maxY, walkableTop, tag) {
  const c = dcos(yaw);
  const s = dsin(yaw);
  // Eje largo (dirección unitaria en el mundo) y semilongitudes
  const longIsX = halfX >= halfZ;
  const longHalf = longIsX ? halfX : halfZ;
  const shortHalf = longIsX ? halfZ : halfX;
  const ldx = longIsX ? c : s;
  const ldz = longIsX ? -s : c;
  const out = [];
  // Cuánto se desvía el eje largo de los ejes del mundo: define el sobrante de una sola AABB
  const tilt = Math.min(Math.abs(ldx), Math.abs(ldz));
  const n = Math.max(1, Math.min(MAX_SEGMENTS, Math.ceil((longHalf * tilt) / MAX_OVERHANG)));
  const seg = longHalf / n;
  const ex = Math.abs(ldx) * seg + Math.abs(ldz) * shortHalf;
  const ez = Math.abs(ldz) * seg + Math.abs(ldx) * shortHalf;
  for (let i = 0; i < n; i++) {
    const off = -longHalf + seg * (2 * i + 1);
    const px = cx + ldx * off;
    const pz = cz + ldz * off;
    out.push(colliders.addBox(px - ex, px + ex, minY, maxY, pz - ez, pz + ez, walkableTop, tag));
  }
  return out;
}
