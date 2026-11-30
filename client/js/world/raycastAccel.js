// client/js/world/raycastAccel.js
// Rayos del cliente acelerados con three-mesh-bvh: cada geometría que bloquea la cámara en 3ra persona lleva un
// árbol de cajas (BVH) y el Raycaster de three lo recorre en vez de probar triángulo por triángulo. En el pueblo,
// un rayo de cámara recorría 20 000-90 000 triángulos (1-7 ms por fotograma); con el árbol son microsegundos.
// `indirect: true` no toca la geometría que se dibuja (no reordena ni agrega índice).

import * as THREE from 'three';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

let installed = false;

/** Activa el raycast acelerado en todas las mallas (sin árbol, cada malla usa el raycast normal). */
export function installAcceleratedRaycast() {
  if (installed) return;
  installed = true;
  THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
  THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

/**
 * Construye el árbol de la geometría si aún no lo tiene.
 * @param {THREE.BufferGeometry} geometry
 */
export function ensureBoundsTree(geometry) {
  installAcceleratedRaycast();
  const g = /** @type {any} */ (geometry);
  if (!g.boundsTree && g.attributes.position) g.computeBoundsTree({ indirect: true });
}

/**
 * Reajusta el árbol tras mover vértices (p. ej. al romper una ventana de un lote).
 * @param {THREE.BufferGeometry} geometry
 */
export function refitBoundsTree(geometry) {
  const g = /** @type {any} */ (geometry);
  if (g.boundsTree) g.boundsTree.refit();
}
