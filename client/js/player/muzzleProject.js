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
