// client/js/player/tpAim.js
// Tercera persona: ¿la bala llega adonde marca la cruz? La cámara ve desde detrás del hombro, pero la bala sale del
// cañón (weapons.js corrige el paralaje apuntando desde la boca al punto bajo la cruz). Si entre la boca y ese punto
// hay algo que la cámara no ve (la esquina pegada al personaje, una baranda), la bala choca ahí: se avisa en la
// retícula (hud.js) con el punto donde chocaría. Lógica pura con la geometría del mapa; no cambia el disparo.
// @ts-check
import { raycastVoxels, hasLineOfSight } from '/shared/mapData.js';

/** Margen (m) antes del punto apuntado: un choque más cerca que esto cuenta como bloqueo. */
export const TP_AIM_BLOCK_MARGIN = 0.35;
/** Cada cuánto se mide (s): el aviso no necesita ir a 144 Hz. */
export const TP_AIM_PROBE_SEC = 0.1;

/**
 * Origen real de la bala en tercera persona, como lo elige weapons.js: la boca del arma, salvo que el punto apuntado
 * quede detrás de ella o que la boca esté dentro de una pared (entonces, los ojos).
 * @param {any} mapData
 * @param {{x:number,y:number,z:number}} eye
 * @param {{x:number,y:number,z:number}} muzzle
 * @param {{x:number,y:number,z:number}} aimPoint
 * @param {{x:number,y:number,z:number}} camDir dirección de la cámara (normalizada)
 * @returns {'muzzle' | 'eye'}
 */
export function shotOriginKind(mapData, eye, muzzle, aimPoint, camDir) {
  const ahead = (aimPoint.x - muzzle.x) * camDir.x + (aimPoint.y - muzzle.y) * camDir.y + (aimPoint.z - muzzle.z) * camDir.z;
  if (ahead < 0.25 || !hasLineOfSight(mapData, eye, muzzle, 0.04)) return 'eye';
  return 'muzzle';
}

/**
 * ¿Choca la bala antes de llegar al punto bajo la cruz?
 * @param {any} mapData
 * @param {{x:number,y:number,z:number}} origin de dónde sale la bala (shotOriginKind)
 * @param {{x:number,y:number,z:number}} aimPoint
 * @param {{x:number,y:number,z:number}} [out] punto del choque (si lo hay)
 * @returns {{ blocked: boolean, dist: number, point: {x:number,y:number,z:number} | null }}
 */
export function muzzleBlocked(mapData, origin, aimPoint, out = { x: 0, y: 0, z: 0 }) {
  const dx = aimPoint.x - origin.x;
  const dy = aimPoint.y - origin.y;
  const dz = aimPoint.z - origin.z;
  const len = Math.hypot(dx, dy, dz);
  if (!mapData || len < TP_AIM_BLOCK_MARGIN * 2) return { blocked: false, dist: len, point: null };
  const dir = { x: dx / len, y: dy / len, z: dz / len };
  const hit = raycastVoxels(mapData, origin, dir, len);
  if (!hit.hit || hit.dist >= len - TP_AIM_BLOCK_MARGIN) return { blocked: false, dist: len, point: null };
  out.x = origin.x + dir.x * hit.dist;
  out.y = origin.y + dir.y * hit.dist;
  out.z = origin.z + dir.z * hit.dist;
  return { blocked: true, dist: hit.dist, point: out };
}
