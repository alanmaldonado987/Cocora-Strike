// shared/revive.js
// Reanimar desde lejos (modo Equipos): el cuerpo de rodillas de quien reanima se acerca al pecho del caído para que la
// mano llegue. El cliente lo dibuja así (client/js/player/soldierAvatar.js stepReviveShift) y el servidor mueve igual la
// caja de impacto (rust/cocora-sala/src/abatidos.rs updateReviveShift, combat.js intersectRayPlayer, con el historial de la
// compensación de latencia): lo que se ve es donde se le puede dar.
// @ts-check

import { dcos, dsin } from './detMath.js';

/**
 * Con el pecho del caído a más de REVIVE_SHIFT_FROM m de la raíz de quien reanima (hasta ahí la mano llega inclinándose;
 * medido en el arnés, reviveTpSeq: llega a ~1.0 m y no a 1.37 m), el cuerpo se acerca lo que falte, como mucho
 * REVIVE_SHIFT_MAX m, a REVIVE_SHIFT_RATE por segundo (al acabar vuelve igual).
 */
export const REVIVE_SHIFT_FROM = 0.8;
export const REVIVE_SHIFT_MAX = 0.9;
export const REVIVE_SHIFT_RATE = 5;

/**
 * Pecho de un caído en el marco de su raíz (m; +Z su frente): el del avatar tendido (getReviveChest, medido en el
 * arnés: x 0.019, z 0.23). El servidor no tiene esqueleto: lo estima con la raíz y el giro del caído.
 */
export const REVIVE_CHEST_LOCAL = Object.freeze({ x: 0.019, z: 0.23 });

/**
 * Cuánto (m) se acerca el cuerpo con el pecho a `dist` m de la raíz: nada hasta `from`, después lo que falte, como mucho
 * `max`.
 * @param {number} dist
 * @param {number} [from]
 * @param {number} [max]
 */
export function reviveShiftFor(dist, from = REVIVE_SHIFT_FROM, max = REVIVE_SHIFT_MAX) {
  if (!(dist > from)) return 0;
  return Math.min(max, dist - from);
}

/**
 * Pecho estimado (x, z del mundo) de un caído con la raíz en `pos` y girado `yaw` (el giro del avatar: +Z local va a
 * (sin yaw, cos yaw)).
 * @param {{ x: number, z: number }} pos
 * @param {number} yaw
 * @param {{ x: number, z: number }} out
 */
export function reviveChestXZ(pos, yaw, out) {
  const s = dsin(yaw || 0);
  const c = dcos(yaw || 0);
  out.x = pos.x + REVIVE_CHEST_LOCAL.x * c + REVIVE_CHEST_LOCAL.z * s;
  out.z = pos.z - REVIVE_CHEST_LOCAL.x * s + REVIVE_CHEST_LOCAL.z * c;
  return out;
}

/**
 * Desplazamiento (x, z) que busca el cuerpo de quien reanima desde (fromX, fromZ) hacia el pecho (chestX, chestZ).
 * @param {number} fromX
 * @param {number} fromZ
 * @param {number} chestX
 * @param {number} chestZ
 * @param {{ x: number, z: number }} out
 */
export function reviveShiftGoal(fromX, fromZ, chestX, chestZ, out) {
  const dx = chestX - fromX;
  const dz = chestZ - fromZ;
  const d = Math.hypot(dx, dz);
  const s = reviveShiftFor(d);
  out.x = s > 0 ? (dx / d) * s : 0;
  out.z = s > 0 ? (dz / d) * s : 0;
  return out;
}

/**
 * Un paso del acercamiento hacia `goal` (el mismo en cliente y servidor), en `cur` ({ x, z }). Sin `grounded` (muerto,
 * en un vehículo, en el aire) vuelve a 0 de golpe: un cuerpo tendido no se desliza a su sitio.
 * @param {{ x: number, z: number }} cur
 * @param {{ x: number, z: number }} goal
 * @param {number} dt
 * @param {boolean} [grounded]
 */
export function stepReviveShiftToward(cur, goal, dt, grounded = true) {
  if (!grounded) {
    cur.x = cur.z = 0;
    return cur;
  }
  const k = Math.min(1, Math.max(0, dt) * REVIVE_SHIFT_RATE);
  cur.x += (goal.x - cur.x) * k;
  cur.z += (goal.z - cur.z) * k;
  if (Math.abs(cur.x) < 1e-4 && Math.abs(cur.z) < 1e-4 && goal.x === 0 && goal.z === 0) cur.x = cur.z = 0;
  return cur;
}

/**
 * Dónde está el cuerpo de un jugador para todo lo que le alcanza en el servidor: su raíz, más lo que se acerca al reanimar
 * desde lejos (p.reviveShiftX/Z: teams.updateReviveShift). Lo usan los disparos (combat.intersectRayPlayer, también
 * rebobinado), la onda de las explosiones y el fuego (explosives.js) y el choque de un dron (drones.js).
 * @param {{ x: number, z: number, reviveShiftX?: number, reviveShiftZ?: number }} p
 * @param {{ x: number, z: number }} out
 */
export function bodyXZ(p, out) {
  out.x = p.x + (p.reviveShiftX || 0);
  out.z = p.z + (p.reviveShiftZ || 0);
  return out;
}
