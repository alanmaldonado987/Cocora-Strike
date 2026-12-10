// shared/shield.js
// Escudo antidisturbios (botín): se recoge del suelo y aguanta SHIELD_MAX de daño antes de romperse.
//   - Con pistola, revólver o el machete en la mano va LEVANTADO al frente: para las balas y los machetazos que llegan
//     de delante (cabeza incluida, tiene visor). Con él levantado solo se usan esas armas.
//   - Con un arma de dos manos (o las bombas) va colgado A LA ESPALDA: cubre lo que llega por detrás.
//   - Las explosiones, el fuego, los atropellos, los animales, la tormenta y las caídas no pasan por él.
// Lo usan el servidor (daño, recolección) y el cliente (modelo en el brazo o la espalda y barra del HUD).
// @ts-check
import { isBulletSource } from './armor.js';
import { ONE_HAND_WEAPON_IDS } from './weaponGroups.js';

/** Aguante del escudo nuevo. */
export const SHIELD_MAX = 250;
/** Medio ángulo (rad) que cubre levantado al frente (unos 70° a cada lado). */
export const SHIELD_FRONT_HALF_ANGLE = (70 * Math.PI) / 180;
/** Medio ángulo (rad) que cubre colgado a la espalda. */
export const SHIELD_BACK_HALF_ANGLE = (55 * Math.PI) / 180;

/** ¿Con esta arma en la mano el escudo va levantado al frente? (pistola, revólver o machete) */
export function shieldRaisedWith(equipped) {
  return equipped === 'fists' || equipped === 'melee' || ONE_HAND_WEAPON_IDS.includes(/** @type {any} */ (equipped));
}

/** ¿El escudo para este tipo de daño? (balas y armas blancas) */
export function shieldStopsSource(source) {
  return source === 'fists' || source === 'melee' || isBulletSource(source);
}

/**
 * ¿El escudo de `p` queda entre él y un golpe que viene desde (fromX, fromZ)? Adelante es (sin yaw, cos yaw).
 * @param {{ x: number, z: number, yaw?: number, equipped?: string }} p
 * @param {number} fromX
 * @param {number} fromZ
 */
export function shieldCovers(p, fromX, fromZ) {
  const dx = fromX - p.x;
  const dz = fromZ - p.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) return false;
  const yaw = p.yaw || 0;
  const cosToFront = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / len;
  if (shieldRaisedWith(p.equipped)) return cosToFront >= Math.cos(SHIELD_FRONT_HALF_ANGLE);
  return -cosToFront >= Math.cos(SHIELD_BACK_HALF_ANGLE);
}

/**
 * Reparte un golpe entre el escudo y lo demás (blindaje y salud). Si el escudo se rompe, lo que sobra pasa.
 * @param {number} shield aguante actual
 * @param {number} amount daño del golpe
 * @param {boolean} covered si el golpe llega por el lado del escudo (shieldCovers) y es de un tipo que para
 * @returns {{ shield: number, damage: number, absorbed: number, broke: boolean }}
 */
export function absorbWithShield(shield, amount, covered) {
  const current = Math.max(0, Number(shield) || 0);
  if (!covered || current <= 0 || amount <= 0) return { shield: current, damage: amount, absorbed: 0, broke: false };
  const absorbed = Math.min(current, amount);
  const left = current - absorbed;
  return { shield: left, damage: amount - absorbed, absorbed, broke: left <= 0 };
}
