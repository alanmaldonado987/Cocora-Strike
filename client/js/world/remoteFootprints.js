// @ts-check
// client/js/world/remoteFootprints.js
// Huellas en la arena de los otros jugadores y de los bots: con sus posiciones interpoladas (las del avatar, después de
// net.updateInterpolation), sin tráfico de red. El mismo paso que las del jugador local (controller.js): un pie cada
// ~0.7 m caminando y ~0.95 m corriendo; decals.addFootprint ya descarta lo que no es arena.

import { PLAYER_STATE } from '../../../shared/config.js';

/** Más lejos que esto de la cámara no se marca nada (no se vería y ahorra consultas del piso). */
const MAX_DIST = 70;
/** Un salto mayor entre fotogramas (reaparecer, teletransporte) no cuenta como caminar. */
const MAX_STEP = 3;
/** Rapidez desde la que se cuenta como corriendo (paso más largo), en m/s. */
const SPRINT_SPEED = 5.2;

/**
 * @param {{ addFootprint: (x: number, z: number, yaw: number, left: boolean) => boolean }} decals
 */
export function createRemoteFootprints(decals) {
  /** @type {Map<any, { x: number, z: number, acc: number, left: boolean }>} */
  const tracks = new Map();

  /**
   * @param {Map<any, any>} remotePlayers net.remotePlayers
   * @param {{ x: number, z: number }} cam posición de la cámara
   * @param {any} map mapa actual (getGroundHeightAt)
   */
  function update(remotePlayers, cam, map) {
    for (const [id, e] of remotePlayers) {
      const root = e.avatar?.root;
      const onFoot =
        root &&
        root.visible !== false &&
        e.alive &&
        e.state === PLAYER_STATE.GROUND &&
        !e.isSwimming &&
        !e.isSliding &&
        !e.vehicleId;
      if (!onFoot) {
        tracks.delete(id);
        continue;
      }
      const p = root.position;
      const t = tracks.get(id);
      if (!t) {
        tracks.set(id, { x: p.x, z: p.z, acc: 0, left: false });
        continue;
      }
      const dx = p.x - t.x;
      const dz = p.z - t.z;
      const step = Math.hypot(dx, dz);
      t.x = p.x;
      t.z = p.z;
      if (step > MAX_STEP || step < 0.002) continue;
      // Solo pisando (no en el aire de un salto) y cerca de la cámara
      if (Math.hypot(p.x - cam.x, p.z - cam.z) > MAX_DIST) continue;
      if (map?.getGroundHeightAt && p.y - map.getGroundHeightAt(p.x, p.z, p.y + 0.5) > 0.3) continue;
      t.acc += step;
      const stride = (e.horizSpeed || 0) >= SPRINT_SPEED ? 0.95 : 0.7;
      if (t.acc < stride) continue;
      t.acc = 0;
      t.left = !t.left;
      decals.addFootprint(p.x, p.z, Math.atan2(dx, dz), t.left);
    }
    // Los que ya se fueron de la partida
    if (tracks.size > remotePlayers.size) for (const id of tracks.keys()) if (!remotePlayers.has(id)) tracks.delete(id);
  }

  return { update, clear: () => tracks.clear() };
}
