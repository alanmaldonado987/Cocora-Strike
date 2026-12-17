// client/js/player/respawn.js
// Volver a la partida después de morir (modo Resurgimiento): el servidor ya tiene al jugador vivo en su punto nuevo y
// aquí se deja igual. Sin `alive` no se envían entradas ni se aceptan correcciones: el jugador se quedaba mirando.

import { PLAYER_STATE, MOVE_MODE, SWIM_CONFIG } from '/shared/mapData.js';

/**
 * @param {Record<string, any>} player jugador local (client/js/player/controller.js)
 * @param {{ x: number, y: number, z: number, yaw?: number }} at punto de reaparición
 */
export function respawnOnFoot(player, at) {
  player.resetSpectator?.();
  // Los pasos de antes de morir no valen desde el punto nuevo
  player.resetPredictionBuffers?.();
  Object.assign(player, {
    alive: true,
    downed: 0,
    state: PLAYER_STATE.GROUND,
    moveMode: MOVE_MODE.IDLE,
    onGround: true,
    x: at.x,
    y: at.y,
    z: at.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: at.yaw ?? player.yaw,
    pitch: -0.05,
    isSliding: false,
    isCrouching: false,
    isProne: false,
    isVaulting: false,
    isSwimming: false,
    breath: SWIM_CONFIG.maxBreath,
    isHealing: false,
    grenadeCookStart: null,
    grenadeReturnWeapon: null,
    cameraInitializedOnFoot: false
  });
  player.resetM2Mount?.();
  player.ensureAvatarInWorldScene?.();
}
