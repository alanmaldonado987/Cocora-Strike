// client/js/player/shieldProp.js
// Escudo antidisturbios (shared/shield.js) a la vista:
//   - createShieldModel(): el escudo (panel negro azulado con visor transparente, borde y asa), para el suelo, el
//     cuerpo y la primera persona. Cada copia lleva su geometría (el avatar libera la suya al desaparecer).
//   - syncShieldProp(avatar, ...): en el cuerpo de cualquier jugador, levantado delante a la izquierda con pistola o
//     machete, o colgado a la espalda con las demás armas; nada si no lleva o va en el avión, cayendo o en un vehículo.
//   - createFpShield(camera): el borde del escudo en primera persona, a la izquierda de la pantalla.

import * as THREE from 'three';
import { SHIELD_MAX, shieldRaisedWith } from '/shared/shield.js';
import { PLAYER_STATE } from '/shared/mapData.js';

const W = 0.56;
const H = 0.92;

/** Escudo de pie, mirando a +Z (la cara de fuera), con la base en y = 0. */
export function createShieldModel() {
  const g = new THREE.Group();
  g.name = 'riot-shield';
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.35 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#0b0f17', roughness: 0.7, metalness: 0.2 });
  const visorMat = new THREE.MeshStandardMaterial({
    color: '#9cc7f5',
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.42,
    depthWrite: false
  });
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.6, emissive: '#3a2f00', emissiveIntensity: 0.4 });
  // Panel principal (abajo) y visor (arriba)
  const lower = new THREE.Mesh(new THREE.BoxGeometry(W, H * 0.68, 0.028), bodyMat);
  lower.position.y = H * 0.34;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(W - 0.06, H * 0.28, 0.018), visorMat);
  visor.position.y = H * 0.68 + H * 0.14;
  const visorFrame = new THREE.Mesh(new THREE.BoxGeometry(W, 0.035, 0.034), rimMat);
  visorFrame.position.y = H * 0.68;
  const top = new THREE.Mesh(new THREE.BoxGeometry(W, 0.035, 0.034), rimMat);
  top.position.y = H - 0.017;
  const sides = [-1, 1].map((s) => {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.03, H, 0.036), rimMat);
    side.position.set(s * (W / 2 - 0.015), H / 2, 0);
    return side;
  });
  // Franja amarilla y el asa por detrás
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(W - 0.08, 0.05, 0.004), stripeMat);
  stripe.position.set(0, H * 0.42, 0.017);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.06), rimMat);
  handle.position.set(0, H * 0.42, -0.05);
  g.add(lower, visor, visorFrame, top, ...sides, stripe, handle);
  for (const m of g.children) m.castShadow = true;
  return g;
}

/** Oscurece el escudo según el aguante que le queda (gastado, más gris y opaco). */
function tintByWear(model, hp) {
  const wear = 1 - Math.max(0, Math.min(1, hp / SHIELD_MAX));
  if (model.userData.wear !== undefined && Math.abs(model.userData.wear - wear) < 0.04) return;
  model.userData.wear = wear;
  model.traverse((o) => {
    if (o.isMesh && o.material?.color && o.material.transparent) o.material.opacity = 0.42 + wear * 0.35;
  });
}

/** Punto del escudo que queda en la muñeca: el asa, por detrás y algo bajo el centro (la palma la envuelve). */
const SHIELD_GRIP = new THREE.Vector3(-0.1, H * 0.4, -0.075);
const _hand = new THREE.Vector3();
const _grip = new THREE.Vector3();

const HIDDEN_STATES = new Set([PLAYER_STATE.PLANE, PLAYER_STATE.SKYDIVING, PLAYER_STATE.VEHICLE, PLAYER_STATE.LOBBY]);

/**
 * Pone (o quita) el escudo en el cuerpo de un avatar.
 * @param {{ root: THREE.Object3D, _shieldProp?: THREE.Group }} avatar
 * @param {{ hp: number, equipped: string, state: string, alive: boolean, healing?: boolean }} s
 */
export function syncShieldProp(avatar, { hp, equipped, state, alive, healing = false }) {
  if (!avatar?.root) return;
  const show = alive && hp > 0 && !HIDDEN_STATES.has(state);
  const raised = show && shieldRaisedWith(equipped) && !healing;
  // La mano izquierda lo sostiene (soldierAvatar.setShieldHold: IK desde el hombro, en vez de apoyar el arma)
  avatar.setShieldHold?.(raised);
  let prop = avatar._shieldProp;
  if (!show) {
    if (prop) prop.visible = false;
    return;
  }
  if (!prop) {
    prop = avatar._shieldProp = createShieldModel();
    avatar.root.add(prop);
  }
  prop.visible = true;
  tintByWear(prop, hp);
  // El cuerpo mira a +Z del root; la izquierda del jugador es +X
  if (raised) {
    prop.rotation.set(-0.04, 0.3, 0);
    prop.scale.setScalar(1);
    // El asa (por detrás, a media altura) en la muñeca izquierda tal como quedó dibujada este fotograma
    const hand = avatar.getLeftHandWorld?.(_hand);
    if (hand) {
      avatar.root.updateWorldMatrix(true, false);
      avatar.root.worldToLocal(hand);
      _grip.copy(SHIELD_GRIP).applyEuler(prop.rotation);
      prop.position.copy(hand).sub(_grip);
    } else {
      prop.position.set(0.3, 0.55, 0.42); // avatar sin huesos (respaldo): fijo delante a la izquierda
    }
  } else {
    // Colgado a la espalda: más chico y bajo los hombros (no tapa la cabeza ni la mira en tercera persona)
    prop.position.set(0, 0.5, -0.25);
    prop.rotation.set(0.1, Math.PI, 0);
    prop.scale.setScalar(0.82);
  }
}

/**
 * Escudo en primera persona: hijo de la cámara del arma (viewmodel.js, su propia escena con luces), a la izquierda y
 * abajo (ocupa el borde de la pantalla).
 * @param {THREE.Camera} camera
 */
export function createFpShield(camera) {
  const model = createShieldModel();
  model.scale.setScalar(0.62);
  // La cámara mira a -Z: la cara de fuera del escudo hacia delante
  model.rotation.set(0.05, Math.PI + 0.35, 0.04);
  model.position.set(-0.32, -0.47, -0.55);
  model.visible = false;
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.renderOrder = 5;
    }
  });
  camera.add(model);
  return {
    model,
    /** @param {boolean} show @param {number} hp */
    update(show, hp) {
      model.visible = show;
      if (show) tintByWear(model, hp);
    }
  };
}
