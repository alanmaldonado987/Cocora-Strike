// client/js/player/parachuteModel.js
// Carga local 100 % offline-first e instanciación de los 3 modelos GLB de paracaídas ("Elementos 3D/Paracaidas/"):
// - parachute_military.glb
// - parachute_tactical.glb
// - parachute_airdrop.glb
// Reemplaza por completo el antiguo paracaídas procedural de cajas tricolor, anclando la convergencia inferior de
// bandas/elevadores (Y = 0 del GLB) directamente a los hombros y manos del personaje (y = 1.66 m) sin fugas en dispose().

import * as THREE from 'three';
import { PARACHUTE_GLB_STYLES } from '/shared/map/openingStyles.js';
import {
  loadCocoraGltf,
  markSharedCocoraResource,
  isSharedCocoraResource
} from '../world/cocoraAssets.js';

/** Altura en metros sobre los pies del soldado donde convergen las bandas del paracaídas y sujetan las manos. */
export const PARACHUTE_HARNESS_MOUNT_Y = 1.66;
export const PARACHUTE_HARNESS_MOUNT_Z = 0.06;

const _templates = new Map(); // styleId -> THREE.Group normalizado con base de cuerdas en (0, 0, 0)
let _preloaded = false;
let _sharedRiserGeo = null;
let _sharedRiserMat = null;
let _sharedFallbackDomeGeo = null;
let _sharedFallbackMat = null;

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
 * Normaliza una escena GLB de paracaídas para asegurar pivote inferior exacto en (0, 0, 0) y doble cara en la campana.
 */
export function prepareParachuteTemplateScene(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const horiz = Math.max(size.x, size.z, 1e-4);
  const targetSpan = 3.42;
  const s = targetSpan / horiz;

  const holder = new THREE.Group();
  scene.scale.setScalar(s);
  scene.position.set(-center.x * s, -box.min.y * s, -center.z * s);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (o.material) {
      o.material.side = THREE.DoubleSide;
      markSharedCocoraResource(o.material);
      if (o.material.map) markSharedCocoraResource(o.material.map);
    }
    if (o.geometry) {
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      markSharedCocoraResource(o.geometry);
    }
  });
  holder.add(scene);
  holder.updateMatrixWorld(true);
  return holder;
}

/** Precarga en paralelo los 3 modelos GLB de paracaídas desde /assets/models/parachutes/ (100 % local en LAN). */
export async function preloadParachuteModels() {
  if (_preloaded) return;
  _preloaded = true;
  await Promise.all(
    PARACHUTE_GLB_STYLES.map(async (id) => {
      if (_templates.has(id)) return;
      try {
        const gltf = await loadCocoraGltf(`parachutes/${id}.glb`);
        _templates.set(id, prepareParachuteTemplateScene(gltf.scene));
      } catch (err) {
        console.warn(`[parachuteModel] no se pudo cargar ${id}.glb:`, err?.message || err);
      }
    })
  );
}

/** Registra plantillas de paracaídas ya cargadas (útil en pruebas automatizadas con NodeIO). */
export function registerParachuteTemplatesForTest(mapObj) {
  for (const [id, scene] of Object.entries(mapObj)) {
    _templates.set(id, prepareParachuteTemplateScene(scene));
  }
  _preloaded = true;
}

export function getLoadedParachuteCount() {
  return _templates.size;
}

/**
 * Resuelve el id de modelo GLB de paracaídas a partir de la elección del jugador en el lobby ('auto' o id concreto)
 * o de un índice numérico determinista (`colorIdx` / `seatIndex`).
 * @param {string | number} [choiceOrSeed]
 * @param {number} [fallbackColorIdx]
 */
export function resolveParachuteStyle(choiceOrSeed = 0, fallbackColorIdx = 0) {
  if (typeof choiceOrSeed === 'string' && PARACHUTE_GLB_STYLES.includes(choiceOrSeed)) {
    return choiceOrSeed;
  }
  const seedNum = typeof choiceOrSeed === 'number' && Number.isFinite(choiceOrSeed) ? choiceOrSeed : fallbackColorIdx;
  const idx = ((Math.trunc(seedNum) % PARACHUTE_GLB_STYLES.length) + PARACHUTE_GLB_STYLES.length) % PARACHUTE_GLB_STYLES.length;
  return PARACHUTE_GLB_STYLES[idx];
}

/**
 * Crea un modelo de retrato 3D centrado para las tarjetas del selector de equipamiento en el lobby.
 * @param {string} styleId
 * @returns {THREE.Group | null}
 */
export function createParachutePortraitModel(styleId) {
  const tpl = _templates.get(styleId);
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
 * Crea una instancia de paracaídas conectada al punto de arnés/manos del jugador, usando el modelo elegido en
 * el lobby (`parachute_military`, `parachute_tactical`, `parachute_airdrop`) o determinista por `colorIdx` si es `'auto'`.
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

  const tpl = _templates.get(styleId) || [..._templates.values()][0] || null;
  if (tpl) {
    const canopyClone = tpl.clone(true);
    canopyClone.name = 'parachuteGlbCanopy';
    parachute.add(canopyClone);
    parachute.userData.isGlbParachute = true;
  } else {
    // Respaldo mínimo de domo semiesférico exclusivamente para entornos de test Node sin carga HTTP de GLB
    if (!_sharedFallbackDomeGeo) {
      _sharedFallbackDomeGeo = new THREE.SphereGeometry(1.65, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
      _sharedFallbackDomeGeo.translate(0, 1.55, 0);
      markSharedCocoraResource(_sharedFallbackDomeGeo);
    }
    if (!_sharedFallbackMat) {
      _sharedFallbackMat = new THREE.MeshStandardMaterial({
        color: 0x4b5563,
        roughness: 0.78,
        side: THREE.DoubleSide
      });
      markSharedCocoraResource(_sharedFallbackMat);
    }
    const dome = new THREE.Mesh(_sharedFallbackDomeGeo, _sharedFallbackMat);
    dome.name = 'parachuteFallbackDome';
    parachute.add(dome);
    parachute.userData.isGlbParachute = false;
  }

  parachute.add(buildHarnessRisersSubgroup());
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
