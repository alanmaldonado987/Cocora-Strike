// shared/armor.js
// Blindaje (chaleco antibalas): se recoge del suelo y deja el blindaje al 100 %. Solo cubre las balas que pegan en el
// pecho o el abdomen: la cabeza, los brazos, las piernas, las explosiones, el fuego, el machete, la tormenta o las caídas
// no pasan por él. De cada bala, la parte `armorPen` del arma atraviesa el chaleco y va directa a la salud; el resto lo
// para el chaleco (y lo que no alcance a parar, también va a la salud).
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
 * @param {string|null} [zone] dónde dio (shared/hitbox.js); sin zona conocida cuenta como el pecho
 * @returns {{ armor: number, damage: number, absorbed: number }} blindaje que queda, daño que llega a la salud y lo absorbido
 */
export function absorbWithArmor(armor, amount, source, isHeadshot, zone = null) {
  const current = Math.max(0, Number(armor) || 0);
  const covered = !zone || zone === 'chest' || zone === 'stomach';
  if (current <= 0 || isHeadshot || !covered || amount <= 0 || !isBulletSource(source)) {
    return { armor: current, damage: amount, absorbed: 0 };
  }
  // Perforación del calibre: hpDirect = daño · armorPen va a la salud; toArmor = daño · (1 − armorPen), al chaleco
  const pen = Math.max(0, Math.min(1, /** @type {Record<string, any>} */ (WEAPONS)[/** @type {string} */ (source)]?.armorPen ?? 0));
  const absorbed = Math.min(current, Math.round(amount * (1 - pen)));
  return { armor: current - absorbed, damage: amount - absorbed, absorbed };
}
