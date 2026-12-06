// client/js/player/rocketLoad.js
// Cohete del RPG-7 en primera persona (lógica pura; test/rocketLoad.test.js): qué cohete se ve en cada fotograma.
//  - Sin recargar: montado en la boca si queda uno (magAmmo > 0). Al disparar, weapons.js ya restó el cohete antes del
//    update del viewmodel: el tubo queda vacío en ese mismo fotograma y el proyectil del mundo sale de donde estaba
//    (grenadeThrow.emitLocalLaunch → world/localLaunch.js).
//  - Recargando (progreso de la recarga del servidor, WEAPONS.rocket_launcher.reloadMs): vacío mientras la izquierda
//    baja, en la mano desde que lo coge hasta que entra por la boca y montado desde entonces (mismas fases que
//    fpArmsClips.sampleRocketReload, que mueve la mano).

import { ROCKET_RELOAD } from './fpArmsClips.js';

/** @typedef {{ mounted: boolean, hand: boolean }} RocketShown */
/** @returns {RocketShown} */
export const createRocketShown = () => ({ mounted: true, hand: false });

/**
 * @param {number | null | undefined} magAmmo cohetes en el tubo (null = sin dato: como cargado)
 * @param {number} reloadP progreso de la recarga 0..1 (< 0 = no se recarga)
 * @param {RocketShown} out
 */
export function rocketShown(magAmmo, reloadP, out) {
  const loaded = magAmmo == null || magAmmo > 0;
  if (loaded || !(reloadP >= 0)) {
    out.mounted = loaded;
    out.hand = false;
    return out;
  }
  const R = ROCKET_RELOAD;
  out.mounted = reloadP >= R.insert;
  out.hand = !out.mounted && reloadP > R.down - 0.04;
  return out;
}

/** Progreso 0..1 de la recarga a los elapsedMs de reloadMs (la del servidor manda). */
export function rocketReloadProgress(elapsedMs, reloadMs) {
  const p = elapsedMs / Math.max(1, reloadMs);
  return p < 0 ? 0 : p > 1 ? 1 : p;
}
