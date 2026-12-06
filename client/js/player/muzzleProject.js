// client/js/player/muzzleProject.js
// Matemática pura (sin imports de navegador) para llevar la boca del arma de primera persona al mundo.
// El arma se dibuja en su propia escena con su propia cámara (otro campo de visión que la del juego): el punto se
// pasa a pantalla (NDC) con la cámara del arma y se reproyecta con la del juego a una profundidad dada. Así el
// fogonazo y el inicio de la trazadora salen justo donde se ve la boca, en cadera y apuntando.

import * as THREE from 'three';

const _p = new THREE.Vector3();

/**
 * ¿La boca proyectada queda delante del punto de impacto? Con una pared pegada al ojo la boca (a 0.3-1 m del ojo)
 * quedaría detrás del impacto y la trazadora correría hacia atrás: en ese caso se conserva el origen del servidor.
 * @param {{x:number,y:number,z:number}} eye ojo (origen del disparo)
 * @param {{x:number,y:number,z:number}} forward dirección de la cámara (unitaria)
 * @param {{x:number,y:number,z:number}} muzzle boca ya proyectada al mundo
 * @param {{x:number,y:number,z:number}} end punto de impacto
 * @param {number} [margin] holgura mínima (m) entre la boca y el impacto
 */
export function muzzleBeforeImpact(eye, forward, muzzle, end, margin = 0.05) {
  const along = (p) => (p.x - eye.x) * forward.x + (p.y - eye.y) * forward.y + (p.z - eye.z) * forward.z;
  return along(end) >= along(muzzle) + margin;
}

/**
 * @param {{x:number,y:number,z:number}} pointInVmCamera punto en el espacio de la cámara del arma (-Z = delante)
 * @param {THREE.PerspectiveCamera} vmCamera cámara del arma (fov vertical en grados y aspect)
 * @param {THREE.PerspectiveCamera} worldCamera cámara del juego (con matrixWorld al día)
 * @param {number} depth distancia delante de la cámara del juego a la que queda el punto
 * @param {THREE.Vector3} out resultado en el mundo
 * @returns {THREE.Vector3|null} out, o null si el punto está detrás de la cámara del arma
 */
export function projectViewmodelPoint(pointInVmCamera, vmCamera, worldCamera, depth, out) {
  const dz = -pointInVmCamera.z;
  if (!(dz > 1e-5)) return null;
  const tanV = Math.tan((vmCamera.fov * Math.PI) / 360);
  const ndcX = pointInVmCamera.x / (dz * tanV * vmCamera.aspect);
  const ndcY = pointInVmCamera.y / (dz * tanV);
  const tanW = Math.tan((worldCamera.fov * Math.PI) / 360);
  _p.set(ndcX * tanW * worldCamera.aspect * depth, ndcY * tanW * depth, -depth);
  return out.copy(worldCamera.localToWorld(_p));
}

/**
 * Cómo se ve la trazadora propia en primera persona (tracerVisualStart):
 *  - adsKeepDrop: fracción de la caída de la boca bajo la línea de mira que conserva al apuntar del todo (0 = sale del
 *    ojo y se vería como un punto; 0.5 = una raya corta, ~10 px a 960x540, que sube recta a la cruz desde debajo).
 *  - skipHip / skipAds: metros del tramo boca→impacto que no se dibujan (en cadera / apuntando): el fogonazo ya tapa
 *    los primeros centímetros y, al apuntar, la raya arranca justo bajo la cruz y no sobre el arma. (El inicio además
 *    queda pegado a la cámara mientras dura la trazadora, toViewLocal: al moverse no se ladea.)
 *  - skipMaxFrac: tope del salto como fracción del tramo (disparos cortos contra una pared cercana).
 */
export const TRACER_VIEW = Object.freeze({ adsKeepDrop: 0.5, skipHip: 0.3, skipAds: 0.6, skipMaxFrac: 0.35 });

/**
 * Inicio visible de la trazadora propia en primera persona. En cadera sale de la boca (proyectada) y converge al
 * impacto; al apuntar (adsBlend → 1) se lleva hacia la línea de mira (el rayo ojo→impacto): sin desvío lateral y con
 * parte de la caída, así la raya sube recta a la cruz como en los shooters modernos. Después avanza unos metros sobre el
 * tramo hacia el impacto (TRACER_VIEW). Solo visual: el impacto sigue saliendo del ojo.
 * @param {{x:number,y:number,z:number}} eye ojo (origen del disparo)
 * @param {{x:number,y:number,z:number}} forward dirección de la cámara (unitaria)
 * @param {{x:number,y:number,z:number}} up arriba de la cámara (unitaria)
 * @param {{x:number,y:number,z:number}} muzzle boca ya proyectada al mundo
 * @param {{x:number,y:number,z:number}} end punto de impacto
 * @param {number} adsBlend 0 (cadera) .. 1 (apuntando)
 * @param {{x:number,y:number,z:number}} out resultado
 * @param {typeof TRACER_VIEW} [view]
 * @returns {{x:number,y:number,z:number}|null} out, o null si la boca no queda delante del impacto (pared pegada: se
 *   conserva el origen del servidor)
 */
export function tracerVisualStart(eye, forward, up, muzzle, end, adsBlend, out, view = TRACER_VIEW) {
  if (!muzzleBeforeImpact(eye, forward, muzzle, end)) return null;
  const a = Math.min(1, Math.max(0, adsBlend || 0));
  const ex = end.x - eye.x;
  const ey = end.y - eye.y;
  const ez = end.z - eye.z;
  // Punto de la línea de mira (ojo→impacto) a la profundidad de la boca
  const dM = (muzzle.x - eye.x) * forward.x + (muzzle.y - eye.y) * forward.y + (muzzle.z - eye.z) * forward.z;
  const dE = ex * forward.x + ey * forward.y + ez * forward.z;
  const k = dM / dE;
  const sx = eye.x + ex * k;
  const sy = eye.y + ey * k;
  const sz = eye.z + ez * k;
  // Desvío de la boca respecto a ese punto en los ejes de la cámara: lateral (derecha) y vertical (arriba)
  let rx = forward.y * up.z - forward.z * up.y;
  let ry = forward.z * up.x - forward.x * up.z;
  let rz = forward.x * up.y - forward.y * up.x;
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl;
  ry /= rl;
  rz /= rl;
  const ux = ry * forward.z - rz * forward.y;
  const uy = rz * forward.x - rx * forward.z;
  const uz = rx * forward.y - ry * forward.x;
  const dx = muzzle.x - sx;
  const dy = muzzle.y - sy;
  const dz = muzzle.z - sz;
  const lat = (dx * rx + dy * ry + dz * rz) * a;
  const drop = (dx * ux + dy * uy + dz * uz) * a * (1 - view.adsKeepDrop);
  let ox = muzzle.x - rx * lat - ux * drop;
  let oy = muzzle.y - ry * lat - uy * drop;
  let oz = muzzle.z - rz * lat - uz * drop;
  // Unos metros más allá sobre el tramo hacia el impacto
  const tx = end.x - ox;
  const ty = end.y - oy;
  const tz = end.z - oz;
  const len = Math.hypot(tx, ty, tz);
  const skip = Math.min(view.skipHip + (view.skipAds - view.skipHip) * a, len * view.skipMaxFrac);
  if (len > 1e-6 && skip > 0) {
    ox += (tx / len) * skip;
    oy += (ty / len) * skip;
    oz += (tz / len) * skip;
  }
  out.x = ox;
  out.y = oy;
  out.z = oz;
  return out;
}

/** Antigüedad máxima (ms) de un disparo propio a la espera del eco del servidor (shotFired). */
export const SHOT_VISUAL_MAX_AGE_MS = 1500;

/**
 * Disparo propio guardado al disparar (boca, cámara y apuntado de ese instante) que corresponde a un eco del servidor:
 * mismo arma, mismo origen (el ojo que se mandó; a menos de 5 cm) y reciente. Entre varios, el más viejo (los ecos llegan
 * en orden). Así la trazadora sale de donde estaba la boca al disparar, no de donde quedó tras el retroceso y la latencia.
 * @param {{ t: number, weapon: string, ox: number, oy: number, oz: number }[]} slots t < 0 = libre
 * @param {{x:number,y:number,z:number}} origin origen del eco
 * @param {string} weapon
 * @param {number} nowMs
 * @returns {number} índice, o -1 si ninguno
 */
export function matchShotVisual(slots, origin, weapon, nowMs) {
  let best = -1;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s.t < 0 || s.weapon !== weapon || nowMs - s.t > SHOT_VISUAL_MAX_AGE_MS) continue;
    const dx = s.ox - origin.x;
    const dy = s.oy - origin.y;
    const dz = s.oz - origin.z;
    if (dx * dx + dy * dy + dz * dz > 0.05 * 0.05) continue;
    if (best < 0 || s.t < slots[best].t) best = i;
  }
  return best;
}

/**
 * Punto del mundo en coordenadas de una cámara dada por su ojo y sus ejes (+X derecha, +Y arriba, -Z adelante). La
 * trazadora propia guarda así su inicio respecto a la cámara del disparo y lo sigue con la cámara mientras dura: queda
 * pegada al arma en pantalla aunque uno se mueva o el retroceso gire la vista (el impacto sigue fijo en el mundo).
 * @param {{x:number,y:number,z:number}} eye
 * @param {{x:number,y:number,z:number}} forward unitaria
 * @param {{x:number,y:number,z:number}} up unitaria
 * @param {{x:number,y:number,z:number}} p
 * @param {{x:number,y:number,z:number}} out
 */
export function toViewLocal(eye, forward, up, p, out) {
  let rx = forward.y * up.z - forward.z * up.y;
  let ry = forward.z * up.x - forward.x * up.z;
  let rz = forward.x * up.y - forward.y * up.x;
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl;
  ry /= rl;
  rz /= rl;
  // Arriba ortogonal (por si `up` no lo era del todo)
  const ux = ry * forward.z - rz * forward.y;
  const uy = rz * forward.x - rx * forward.z;
  const uz = rx * forward.y - ry * forward.x;
  const dx = p.x - eye.x;
  const dy = p.y - eye.y;
  const dz = p.z - eye.z;
  out.x = dx * rx + dy * ry + dz * rz;
  out.y = dx * ux + dy * uy + dz * uz;
  out.z = -(dx * forward.x + dy * forward.y + dz * forward.z);
  return out;
}
