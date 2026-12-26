// client/js/world/drinkAura.js
// Brillo de quien tomó una bebida (shared/drinks.js): un aro en el suelo y un halo del color de la bebida, colgados
// del avatar, para que el rival sepa que tiene un efecto encima. Se quita solo al acabar.

import * as THREE from 'three';

/** @type {Map<string, { group: THREE.Group, timer: ReturnType<typeof setTimeout> }>} */
const auras = new Map();
let ringGeo = null;
let haloGeo = null;
/** @type {Map<string, { ring: THREE.Material, halo: THREE.Material }>} */
const mats = new Map();

function materialsFor(color) {
  let m = mats.get(color);
  if (!m) {
    const base = { color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false };
    m = { ring: new THREE.MeshBasicMaterial({ ...base, opacity: 0.8 }), halo: new THREE.MeshBasicMaterial({ ...base, opacity: 0.16 }) };
    mats.set(color, m);
  }
  return m;
}

/** Quita el brillo de un jugador (si lo tiene). */
export function clearDrinkAura(playerId) {
  const a = auras.get(playerId);
  if (!a) return;
  clearTimeout(a.timer);
  a.group.removeFromParent();
  auras.delete(playerId);
}

export function clearAllDrinkAuras() {
  for (const id of [...auras.keys()]) clearDrinkAura(id);
}

/**
 * Pone el brillo a un avatar por `durationMs`.
 * @param {string} playerId
 * @param {THREE.Object3D | null | undefined} root raíz del avatar (pies en el origen)
 * @param {string} color
 * @param {number} durationMs
 */
export function setDrinkAura(playerId, root, color, durationMs) {
  clearDrinkAura(playerId);
  if (!root || !(durationMs > 0)) return;
  if (!ringGeo) {
    ringGeo = new THREE.RingGeometry(0.42, 0.56, 24);
    ringGeo.rotateX(-Math.PI / 2);
    haloGeo = new THREE.CylinderGeometry(0.5, 0.5, 1.7, 16, 1, true);
    haloGeo.translate(0, 0.85, 0);
  }
  const m = materialsFor(color);
  const group = new THREE.Group();
  group.name = 'drink_aura';
  const ring = new THREE.Mesh(ringGeo, m.ring);
  ring.position.y = 0.06;
  const halo = new THREE.Mesh(haloGeo, m.halo);
  for (const o of [ring, halo]) {
    o.renderOrder = 2;
    o.castShadow = false;
    o.raycast = () => {}; // no estorba a la mira ni a recoger botín
    group.add(o);
  }
  root.add(group);
  auras.set(playerId, { group, timer: setTimeout(() => clearDrinkAura(playerId), durationMs) });
}
