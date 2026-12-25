// client/js/player/parachuteModel.js
// Paracaídas del personaje y de los paquetes aéreos. Los modelos están hechos por código (parachuteBuilders.js): los
// tres de tela (militar, táctico y de carga) y los cómicos (bolsas de basura, sombrilla, globos y bicicleta). Aquí se
// guarda una plantilla por estilo, se clona para cada avatar colgada del arnés (las manos, a y = 1,66 m sobre los
// pies) y se libera sin tocar lo compartido.

import * as THREE from 'three';
import { PARACHUTE_CLOTH_STYLES } from '/shared/map/openingStyles.js';
import { markSharedCocoraResource, isSharedCocoraResource } from '../world/cocoraAssets.js';
import { isFunParachute, isParachuteStyle, buildParachuteTemplate } from './parachuteBuilders.js';

/** Altura en metros sobre los pies del soldado donde convergen las bandas del paracaídas y sujetan las manos. */
export const PARACHUTE_HARNESS_MOUNT_Y = 1.66;
export const PARACHUTE_HARNESS_MOUNT_Z = 0.06;

const _templates = new Map(); // estilo -> plantilla (se arma la primera vez que se pide)
let _sharedRiserGeo = null;
let _sharedRiserMat = null;

/** Plantilla de un estilo (parachuteBuilders.js), o null si el id no tiene modelo. */
function templateOf(styleId) {
  if (!_templates.has(styleId)) _templates.set(styleId, buildParachuteTemplate(styleId));
  return _templates.get(styleId) || null;
}

function ensureSharedRisers() {
  if (!_sharedRiserGeo) {
    _sharedRiserGeo = new THREE.CylinderGeometry(0.016, 0.02, 0.56, 6);
    markSharedCocoraResource(_sharedRiserGeo);
  }
  if (!_sharedRiserMat) {
    _sharedRiserMat = new THREE.MeshStandardMaterial({
      color: 0x272b30,
      roughness: 0.85,
      metalness: 0.08
    });
    markSharedCocoraResource(_sharedRiserMat);
  }
}

function buildHarnessRisersSubgroup() {
  ensureSharedRisers();
  const g = new THREE.Group();
  g.name = 'parachuteRisers';
  // Dos bandas maestras tensas desde las anillas de hombros (±0.17, -0.20, -0.05) pasando por el agarre de manos (±0.21, +0.05, +0.06)
  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(_sharedRiserGeo, _sharedRiserMat);
    strap.position.set(side * 0.19, 0.06, 0.01);
    strap.rotation.z = -side * 0.11;
    strap.rotation.x = 0.16;
    strap.castShadow = false;
    strap.receiveShadow = false;
    g.add(strap);
  }
  return g;
}

/**
 * Deja armados los tres paracaídas de tela (los que reparte «Automático» y llevan los paquetes aéreos) durante la carga,
 * para que el primero que se abre no cueste un tirón. Los cómicos se arman cuando alguien lleva uno.
 */
export async function preloadParachuteModels() {
  for (const id of PARACHUTE_CLOTH_STYLES) templateOf(id);
}

/**
 * Resuelve el estilo a partir de la elección del jugador en la sala (un id concreto, de tela o cómico) o, con 'auto'
 * o un número (`colorIdx`, la semilla de un paquete aéreo), uno de los tres de tela de forma determinista.
 * @param {string | number} [choiceOrSeed]
 * @param {number} [fallbackColorIdx]
 */
export function resolveParachuteStyle(choiceOrSeed = 0, fallbackColorIdx = 0) {
  if (isParachuteStyle(choiceOrSeed)) return /** @type {string} */ (choiceOrSeed);
  const seedNum = typeof choiceOrSeed === 'number' && Number.isFinite(choiceOrSeed) ? choiceOrSeed : fallbackColorIdx;
  const n = PARACHUTE_CLOTH_STYLES.length;
  return PARACHUTE_CLOTH_STYLES[((Math.trunc(seedNum) % n) + n) % n];
}

/**
 * Crea un modelo de retrato 3D centrado para las tarjetas del selector de equipamiento en el lobby.
 * @param {string} styleId
 * @returns {THREE.Group | null}
 */
export function createParachutePortraitModel(styleId) {
  const tpl = templateOf(styleId);
  if (!tpl) return null;
  const clone = tpl.clone(true);
  const holder = new THREE.Group();
  holder.add(clone);
  holder.traverse((o) => {
    if (o.isMesh) o.frustumCulled = false;
  });
  return holder;
}

/**
 * Crea un paracaídas colgado del punto de arnés/manos del jugador, con el modelo elegido en la sala o, con 'auto' o un
 * número, uno de los de tela según `colorIdx`.
 * @param {string | number} [choiceOrSeed]
 * @param {number} [fallbackColorIdx]
 */
export function createParachuteRig(choiceOrSeed = 0, fallbackColorIdx = 0) {
  const styleId = resolveParachuteStyle(choiceOrSeed, fallbackColorIdx);

  const parachute = new THREE.Group();
  parachute.name = `parachute_${styleId}`;
  parachute.position.set(0, PARACHUTE_HARNESS_MOUNT_Y, PARACHUTE_HARNESS_MOUNT_Z);
  parachute.visible = false;
  parachute.userData.parachuteStyle = styleId;
  parachute.userData.isFunParachute = isFunParachute(styleId);

  const tpl = templateOf(styleId);
  if (tpl) {
    const model = tpl.clone(true);
    model.name = 'parachuteModel';
    parachute.add(model);
    // Las bandas del arnés: los de tela y el de bolsas (la sombrilla, los globos y la bicicleta no llevan)
    if (tpl.userData.harnessRisers) parachute.add(buildHarnessRisersSubgroup());
  }
  return parachute;
}

/**
 * Libera de forma segura cualquier geometría, material o textura propia de una instancia de paracaídas,
 * respetando siempre los recursos compartidos registrados en cocoraAssets.
 * @param {THREE.Object3D | null | undefined} parachute
 */
export function disposeParachuteRig(parachute) {
  if (!parachute) return;
  parachute.traverse((obj) => {
    if (obj.geometry && !isSharedCocoraResource(obj.geometry)) {
      obj.geometry.dispose();
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      if (!m || isSharedCocoraResource(m)) continue;
      if (m.map && !isSharedCocoraResource(m.map)) m.map.dispose();
      m.dispose();
    }
  });
  parachute.clear();
}
