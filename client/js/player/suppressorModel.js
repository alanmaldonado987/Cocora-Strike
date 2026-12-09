// client/js/player/suppressorModel.js
// Modelo del silenciador que se enrosca en la boca del cañón (muzzleTip, eje +Z hacia delante). El modelo es el GLB CC0
// de zees-games/fc-weapons (client/assets/models/attachments/suppressor.glb: cuerpo con bandas, collar de rosca y tapa
// con el ánima), negro mate con el collar de acero (acabados GLB_FINISH de opticModels.js, con el relieve, la rugosidad
// y la oclusión del pack) y fundido por acabado (registerSuppressorGltf, lo carga attachmentModels.js);
// hasta que carga se usa el tubo por código. Las geometrías y materiales son compartidos (marcados para que
// disposeWeaponMesh no los libere al cambiar de arma).
//
// Contrato: origen en el arranque del collar (se enrosca 1 cm sobre la boca, ver viewmodel.js setSuppressor), eje +Z
// hacia delante y userData.capZ = z de la tapa frontal (la usa getMuzzleWorld para el fogonazo y la trazadora).

import * as THREE from 'three';
import { markSharedCocoraResource } from '../world/cocoraAssets.js';
import { bakeGeometry, mergeBaked, glbFinishMaterial } from './opticModels.js';

/** Z de la tapa frontal del silenciador por código (m, sin escalar). */
export const PROCEDURAL_SUPPRESSOR_CAP_Z = 0.1785;

let _res = null;
/** @type {{ meshes: [THREE.BufferGeometry, THREE.Material][], capZ: number } | null} */
let _glb = null;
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
  hole.translate(0, 0, PROCEDURAL_SUPPRESSOR_CAP_Z);
  for (const r of [body, ring, bore, tube, collar, cap, hole]) markSharedCocoraResource(r);
  _res = { body, ring, bore, tube, collar, cap, hole };
  return _res;
}

/**
 * Registra la escena del GLB del silenciador (boca hacia -Z, origen en el collar): se gira para que quede hacia +Z y
 * se funde por material. Las copias que se creen desde ahora usan este modelo.
 * @param {THREE.Object3D} scene
 */
export function registerSuppressorGltf(scene) {
  scene.updateMatrixWorld(true);
  const rot = new THREE.Matrix4().makeRotationY(Math.PI);
  const m = new THREE.Matrix4();
  // Piezas por acabado: cuerpo (texturizado), collar de acero (material "steel" al importar) y ánima (material "bore",
  // o sin textura): negro sin luz. Los materiales se crean solo si el GLB sirve
  /** @type {Map<string, { src: any, parts: any[] }>} */
  const groups = new Map();
  let capZ = -Infinity;
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const src = Array.isArray(o.material) ? o.material[0] : o.material;
    const name = (src?.name || '').toLowerCase();
    const kind = name === 'bore' || !src?.map ? 'bore' : name === 'steel' ? 'steel' : 'can';
    const part = bakeGeometry(o.geometry, m.multiplyMatrices(rot, o.matrixWorld));
    for (let i = 2; i < part.P.length; i += 3) capZ = Math.max(capZ, part.P[i]);
    if (!groups.has(kind)) groups.set(kind, { src, parts: [] });
    groups.get(kind).parts.push(part);
  });
  if (!groups.has('can') || !Number.isFinite(capZ)) return false;
  /** @type {[THREE.BufferGeometry, THREE.Material][]} */
  const meshes = [];
  for (const kind of ['can', 'steel', 'bore']) {
    const g = groups.get(kind);
    if (!g) continue;
    const mat = kind === 'bore' ? resources().bore : glbFinishMaterial(kind, g.src, 'suppressor');
    if (kind === 'can') mat.name = 'suppressor_glb';
    for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.aoMap]) if (t) markSharedCocoraResource(t);
    markSharedCocoraResource(mat);
    meshes.push([markSharedCocoraResource(mergeBaked(g.parts)), mat]);
  }
  _glb = { meshes, capZ };
  return true;
}

/** ¿El silenciador ya usa el modelo GLB? */
export function suppressorUsesGlb() {
  return _glb !== null;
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
  const skip = [weapon.userData.muzzleTip, weapon.userData.boreTip, weapon.userData.propMount].filter(Boolean);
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
  const g = new THREE.Group();
  g.name = 'suppressor';
  if (_glb) {
    for (const [geo, mat] of _glb.meshes) g.add(new THREE.Mesh(geo, mat));
    g.userData.capZ = _glb.capZ;
  } else {
    const r = resources();
    g.add(new THREE.Mesh(r.tube, r.body), new THREE.Mesh(r.collar, r.ring), new THREE.Mesh(r.cap, r.ring), new THREE.Mesh(r.hole, r.bore));
    g.userData.capZ = PROCEDURAL_SUPPRESSOR_CAP_Z;
  }
  const [len, thick] = suppressorScale(weaponId);
  g.scale.set(thick, thick, len);
  g.traverse((o) => {
    if (o.isMesh) o.castShadow = false;
  });
  return g;
}
