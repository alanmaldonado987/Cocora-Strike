// client/js/player/suppressorModel.js
// Modelo del silenciador que se enrosca en la boca del cañón (muzzleTip, eje +Z hacia delante). Tubo de acero
// pavonado con anillo de rosca moleteado y tapa frontal; las geometrías y materiales son compartidos (marcados para
// que disposeWeaponMesh no los libere al cambiar de arma).

import * as THREE from 'three';
import { markSharedCocoraResource } from '../world/cocoraAssets.js';

let _res = null;
const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

function resources() {
  if (_res) return _res;
  const body = new THREE.MeshStandardMaterial({ color: '#202327', roughness: 0.55, metalness: 0.75 });
  const ring = new THREE.MeshStandardMaterial({ color: '#3a3f46', roughness: 0.4, metalness: 0.85 });
  const bore = new THREE.MeshBasicMaterial({ color: '#050505' });
  // Medidas de un silenciador de fusil (~17 cm x 3.8 cm); la pistola y el subfusil lo usan más corto
  const tube = new THREE.CylinderGeometry(0.019, 0.019, 0.15, 20);
  tube.rotateX(Math.PI / 2);
  tube.translate(0, 0, 0.095);
  const collar = new THREE.CylinderGeometry(0.0205, 0.0205, 0.022, 20);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, 0, 0.012);
  const cap = new THREE.CylinderGeometry(0.0175, 0.019, 0.008, 20);
  cap.rotateX(Math.PI / 2);
  cap.translate(0, 0, 0.174);
  const hole = new THREE.CircleGeometry(0.006, 12);
  hole.translate(0, 0, 0.1785);
  for (const r of [body, ring, bore, tube, collar, cap, hole]) markSharedCocoraResource(r);
  _res = { body, ring, bore, tube, collar, cap, hole };
  return _res;
}

/** Largo relativo por arma: pistola y subfusil llevan uno más corto y fino. */
function suppressorScale(weaponId) {
  if (weaponId === 'pistol') return [0.72, 0.68];
  if (weaponId === 'smg') return [0.86, 0.85];
  return [1, 1];
}

/**
 * Centro de la boca del cañón medido en la geometría (espacio del arma): el centro de los vértices del último
 * centímetro del modelo. muzzleTip no sirve para esto: en varias armas está unos centímetros por debajo del ánima
 * (la puntería de primera persona cuenta con ello).
 * @param {THREE.Object3D} weapon
 * @returns {THREE.Vector3 | null}
 */
export function measureBoreFront(weapon) {
  weapon.updateMatrixWorld(true);
  _inv.copy(weapon.matrixWorld).invert();
  const skip = [weapon.userData.muzzleTip, weapon.userData.propMount].filter(Boolean);
  const under = (o) => {
    for (let p = o; p && p !== weapon; p = p.parent) if (skip.includes(p) || p.userData.isOptic || p.name === 'suppressor') return true;
    return false;
  };
  /** @type {number[]} */
  const pts = [];
  let maxZ = -Infinity;
  weapon.traverse((o) => {
    const pos = o.isMesh && o.visible ? o.geometry?.attributes?.position : null;
    if (!pos || under(o)) return;
    _m.multiplyMatrices(_inv, o.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(_m);
      pts.push(_v.x, _v.y, _v.z);
      if (_v.z > maxZ) maxZ = _v.z;
    }
  });
  if (!Number.isFinite(maxZ)) return null;
  let xl = Infinity, xh = -Infinity, yl = Infinity, yh = -Infinity;
  for (let i = 0; i < pts.length; i += 3) {
    if (pts[i + 2] < maxZ - 0.01) continue;
    xl = Math.min(xl, pts[i]);
    xh = Math.max(xh, pts[i]);
    yl = Math.min(yl, pts[i + 1]);
    yh = Math.max(yh, pts[i + 1]);
  }
  return new THREE.Vector3((xl + xh) / 2, (yl + yh) / 2, maxZ);
}

/**
 * Grupo del silenciador para colgar de la boca del cañón.
 * @param {string} weaponId ranura del arma (ajusta el tamaño)
 */
export function createSuppressorModel(weaponId) {
  const r = resources();
  const g = new THREE.Group();
  g.name = 'suppressor';
  g.add(new THREE.Mesh(r.tube, r.body), new THREE.Mesh(r.collar, r.ring), new THREE.Mesh(r.cap, r.ring), new THREE.Mesh(r.hole, r.bore));
  const [len, thick] = suppressorScale(weaponId);
  g.scale.set(thick, thick, len);
  g.traverse((o) => {
    if (o.isMesh) o.castShadow = false;
  });
  return g;
}
