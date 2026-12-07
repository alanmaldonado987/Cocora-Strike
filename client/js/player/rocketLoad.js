// client/js/player/rocketLoad.js
// Cohete del RPG-7 en primera persona (lógica pura; test/rocketLoad.test.js): qué cohete se ve en cada fotograma.
//  - Sin recargar: montado en la boca si queda uno (magAmmo > 0). Al disparar, weapons.js ya restó el cohete antes del
//    update del viewmodel: el tubo queda vacío en ese mismo fotograma y el proyectil del mundo sale de donde estaba
//    (grenadeThrow.emitLocalLaunch → world/localLaunch.js).
//  - Recargando: la fase de la mano de fpArmsClips.sampleRocketReload (al progreso de la recarga del servidor,
//    WEAPONS.rocket_launcher.reloadMs) manda: vacío, en la mano o montado. Las fases están solo allí.

/** @typedef {{ mounted: boolean, hand: boolean }} RocketShown */
/** @returns {RocketShown} */
export const createRocketShown = () => ({ mounted: true, hand: false });

/**
 * @param {number | null | undefined} magAmmo cohetes en el tubo (null = sin dato: como cargado)
 * @param {'none' | 'hand' | 'mounted' | null} reloadPhase fase de sampleRocketReload (null = no se recarga)
 * @param {RocketShown} out
 */
export function rocketShown(magAmmo, reloadPhase, out) {
  const loaded = magAmmo == null || magAmmo > 0;
  if (loaded || !reloadPhase) {
    out.mounted = loaded;
    out.hand = false;
    return out;
  }
  out.mounted = reloadPhase === 'mounted';
  out.hand = reloadPhase === 'hand';
  return out;
}
