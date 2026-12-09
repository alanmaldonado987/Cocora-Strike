// shared/armor.js
// Blindaje (chaleco antibalas): se recoge del suelo y deja el blindaje al 100 %. Solo cubre balas que pegan en el
// cuerpo: el tiro a la cabeza, las explosiones, el fuego, el machete, la tormenta o las caídas no pasan por él.
// El daño de una bala va primero al blindaje y lo que sobra, a la salud.
// Lo usan el servidor (daño y recolección) y el cliente (barra gris del HUD).
// @ts-check
import { WEAPONS, THROWABLE_WEAPON_ID } from './config.js';

/** Blindaje máximo (el chaleco del suelo lo deja aquí). */
export const ARMOR_MAX = 100;

/**
 * ¿El daño viene de una bala? (armas de fuego y ametralladoras; no el machete, los explosivos ni los lanzadores).
 * @param {string|null|undefined} source arma o causa del daño
 */
export function isBulletSource(source) {
  if (!source || source === 'fists' || source === THROWABLE_WEAPON_ID) return false;
  const spec = /** @type {Record<string, any>} */ (WEAPONS)[source];
  return Boolean(spec) && !spec.projectile;
}

/**
 * Reparte un golpe entre blindaje y salud.
 * @param {number} armor blindaje actual
 * @param {number} amount daño del golpe
 * @param {string|null|undefined} source arma o causa
 * @param {boolean} isHeadshot
 * @returns {{ armor: number, damage: number, absorbed: number }} blindaje que queda, daño que llega a la salud y lo absorbido
 */
export function absorbWithArmor(armor, amount, source, isHeadshot) {
  const current = Math.max(0, Number(armor) || 0);
  if (current <= 0 || isHeadshot || amount <= 0 || !isBulletSource(source)) {
    return { armor: current, damage: amount, absorbed: 0 };
  }
  const absorbed = Math.min(current, amount);
  return { armor: current - absorbed, damage: amount - absorbed, absorbed };
}
