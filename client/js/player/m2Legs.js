// client/js/player/m2Legs.js
// Patas del bípode de la M2 .50 (GLB partido con tools/split_m2_legs.mjs: nodos m2_leg_zp / m2_leg_zn con su bisagra
// y su pie en userData, en el espacio del nodo). Llevada en brazos (tercera persona, soldierAvatar.js) van plegadas
// hacia delante bajo el cañón y se abren en la primera mitad del montaje; el arma plantada (deployProps.js) las lleva
// abiertas hasta el suelo. En primera persona (de punta, las patas quedan fuera de la vista), en el suelo y en la armería
// el modelo se ve como viene. Cada pata gira alrededor de su bisagra: la geometría es la compartida del modelo, solo
// cambia el nodo.

import * as THREE from 'three';

/**
 * Pie de cada pata plegada, en el espacio del nodo del GLB (de -1 a 1; el cañón va hacia -X y sube): delante, bajo la
 * camisa del cañón, algo abierta a su lado (z con el signo de la pata).
 */
export const M2_LEG_FOLD_FOOT = Object.freeze({ x: -0.55, y: 0.22, z: 0.07 });

const _legs = new WeakMap();
const _id = new THREE.Quaternion();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _h = new THREE.Vector3();

/**
 * Giro (cuaternión, espacio del nodo) que lleva la pata de su sitio (bisagra → pie) a plegada (bisagra → `fold`).
 * @param {{ x: number, y: number, z: number }} hinge
 * @param {{ x: number, y: number, z: number }} foot
 * @param {{ x: number, y: number, z: number }} fold
 * @param {THREE.Quaternion} [out]
 */
export function m2LegFoldQuat(hinge, foot, fold, out = new THREE.Quaternion()) {
  const from = new THREE.Vector3(foot.x - hinge.x, foot.y - hinge.y, foot.z - hinge.z).normalize();
  const to = new THREE.Vector3(fold.x - hinge.x, fold.y - hinge.y, fold.z - hinge.z).normalize();
  return out.setFromUnitVectors(from, to);
}

/**
 * Patas del modelo (cada copia la suya; null si el modelo no las trae partidas: GLB viejo o la M2 de respaldo).
 * @param {THREE.Object3D} model
 */
export function m2LegsOf(model) {
  let legs = _legs.get(model);
  if (legs !== undefined) return legs;
  legs = [];
  model.traverse((o) => {
    const u = o.userData;
    if (u?.m2Leg !== 'front' || !Array.isArray(u.hinge) || !Array.isArray(u.foot)) return;
    const hinge = new THREE.Vector3().fromArray(u.hinge);
    const foot = new THREE.Vector3().fromArray(u.foot);
    const fold = new THREE.Vector3(M2_LEG_FOLD_FOOT.x, M2_LEG_FOLD_FOOT.y, Math.sign(foot.z || 1) * M2_LEG_FOLD_FOOT.z);
    legs.push({
      obj: o,
      hinge,
      fold: m2LegFoldQuat(hinge, foot, fold),
      pos: o.position.clone(),
      quat: o.quaternion.clone(),
      scale: o.scale.clone(),
      w: 0
    });
  });
  if (!legs.length) legs = null;
  _legs.set(model, legs);
  return legs;
}

/**
 * Pliega (w = 1) o abre (w = 0) las patas, girando cada una alrededor de su bisagra. Devuelve cuántas patas movió.
 * @param {THREE.Object3D} model
 * @param {number} w
 */
export function setM2LegFold(model, w) {
  const legs = m2LegsOf(model);
  if (!legs) return 0;
  const k = Math.max(0, Math.min(1, w));
  for (const leg of legs) {
    if (leg.w === k) continue;
    leg.w = k;
    _q.copy(_id).slerp(leg.fold, k);
    // Nodo = T(pos)·R(quat)·S(scale); con la pata girada R' alrededor de la bisagra h (en el espacio del nodo):
    // T(pos + quat·(s·(h − R'·h)))·R(quat·R')·S
    leg.obj.quaternion.copy(leg.quat).multiply(_q);
    _v.copy(leg.hinge).sub(_h.copy(leg.hinge).applyQuaternion(_q)).multiply(leg.scale).applyQuaternion(leg.quat);
    leg.obj.position.copy(leg.pos).add(_v);
  }
  return legs.length;
}
