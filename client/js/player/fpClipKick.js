// client/js/player/fpClipKick.js
// Golpe del disparo de un pack de primera persona más suave (PACK_VIEW.kick, fpPackRig.js): el clip `fire` de la pistola
// y del revólver de DJMaesen mueve brazos y arma enteros (la pistola se acerca a la cámara y gira, el revólver salta
// arriba ~9 cm); con nuestra cámara, más cerca que la del autor, se veía muy fuerte. Las pistas del "cuerpo" (huesos de
// los brazos y el nodo del arma) se acercan a la pose de reposo (= idle, la del GLB) en la fracción `kick` al construir el
// rig, una vez; las piezas del arma (nodos dentro del arma: corredera, martillo, vaina) no se tocan y hacen su recorrido.

import * as THREE from 'three';

const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _t = new THREE.Quaternion();

/**
 * @param {THREE.AnimationClip} clip se modifica en su sitio (los valores de sus pistas)
 * @param {THREE.Object3D} root raíz donde buscar los nodos de las pistas (en su pose de reposo)
 * @param {THREE.Object3D | null} weaponNode nodo del arma: lo que cuelga de él son piezas (se dejan)
 * @param {number} kick 0..1: fracción del recorrido del clip que se conserva en el cuerpo (1 = tal cual)
 * @returns {THREE.AnimationClip}
 */
export function dampClipKick(clip, root, weaponNode, kick) {
  if (!(kick >= 0 && kick < 1)) return clip;
  for (const track of clip.tracks) {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
    const node = root.getObjectByName(nodeName);
    if (!node || isPart(node, weaponNode)) continue;
    const v = track.values;
    if (propertyName === 'quaternion') {
      _r.copy(node.quaternion);
      for (let i = 0; i + 3 < v.length; i += 4) {
        _q.fromArray(v, i);
        _t.copy(_r).slerp(_q, kick).toArray(v, i);
      }
    } else if (propertyName === 'position' || propertyName === 'scale') {
      const rest = node[propertyName];
      for (let i = 0; i + 2 < v.length; i += 3) {
        v[i] = rest.x + (v[i] - rest.x) * kick;
        v[i + 1] = rest.y + (v[i + 1] - rest.y) * kick;
        v[i + 2] = rest.z + (v[i + 2] - rest.z) * kick;
      }
    }
  }
  return clip;
}

/** ¿El nodo cuelga del arma (sin ser el arma)? */
function isPart(node, weaponNode) {
  if (!weaponNode) return false;
  for (let p = node.parent; p; p = p.parent) if (p === weaponNode) return true;
  return false;
}
