// client/js/world/elementosAssets.js
// Carga local 100 % offline-first e instanciación optimizada de los props de "Elementos 3D/" (bancos urbanos/rústicos y
// farolas de alumbrado) y el prototipo de las escalinatas de piedra. Los senderos los pinta el suelo (terrain.js).
// Cada modelo GLB se funde en una única BufferGeometry normalizada (pivote centrado en XZ, base exacta en Y = 0,
// normales suaves con computeVertexNormals()) para dibujarse en lotes InstancedMesh dentro de foliage.js.

import * as THREE from 'three';
import { loadCocoraGltf } from './cocoraAssets.js';
import { mergeSceneToWorldGeometry } from './modelMerge.js';
import { mergeOrganicParts } from './materials.js';

/**
 * Catálogo de los 5 props instanciables de "Elementos 3D/" servidos desde client/assets/models/.
 * `size`: lado mayor exacto en metros (idéntico al usado en las cajas/cilindros de colisión en shared/).
 */
export const ELEMENTOS_INSTANCED_SPECS = Object.freeze({
  parkBenchesRustic: Object.freeze({ url: 'props/bench_rustic.glb', size: 2.0, tint: 1.08, kind: 'toon' }),
  parkBenchesModern: Object.freeze({ url: 'props/bench_park.glb', size: 2.05, tint: 1.08, kind: 'toon' }),
  streetlightsMountain: Object.freeze({ url: 'props/streetlight_mountain.glb', size: 4.4, tint: 1.05, kind: 'toon' }),
  streetlightsTwin: Object.freeze({ url: 'props/streetlight_twin.glb', size: 4.8, tint: 1.1, kind: 'toon' }),
  streetlightsLantern: Object.freeze({ url: 'props/streetlight_lantern.glb', size: 4.2, tint: 1.1, kind: 'toon' })
});

const _loadedElementos = new Map();

/**
 * Funde todas las mallas de un GLB en una sola geometría con normales válidas, centrada en XZ y apoyada en Y = 0.
 * @param {THREE.Object3D} scene
 * @param {number} targetSize lado mayor objetivo en metros
 */
export function normalizeElementosSceneToGeometry(scene, targetSize) {
  let map = null;
  let baseColor = null;
  const merged = mergeSceneToWorldGeometry(scene, (o) => {
    if (!map && o.material?.map) map = o.material.map;
    if (!baseColor && o.material?.color) baseColor = o.material.color.clone();
  });
  if (!merged) return null;

  merged.computeBoundingBox();
  const dim = merged.boundingBox.getSize(new THREE.Vector3());
  const longest = Math.max(dim.x, dim.y, dim.z, 1e-6);
  const scale = targetSize / longest;
  const center = merged.boundingBox.getCenter(new THREE.Vector3());
  merged.translate(-center.x, -merged.boundingBox.min.y, -center.z);
  merged.scale(scale, scale, scale);
  merged.computeVertexNormals();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();

  return { geometry: merged, map, baseColor };
}

/** Precarga en paralelo los 5 modelos instanciables de Elementos 3D desde /assets/models/ (sin peticiones externas). */
export async function preloadElementosAssets() {
  await Promise.all(
    Object.entries(ELEMENTOS_INSTANCED_SPECS).map(async ([key, spec]) => {
      if (_loadedElementos.has(key)) return;
      try {
        const gltf = await loadCocoraGltf(spec.url);
        const entry = normalizeElementosSceneToGeometry(gltf.scene, spec.size);
        if (entry) _loadedElementos.set(key, entry);
      } catch (err) {
        console.warn(`[elementosAssets] respaldo procedural para ${spec.url}:`, err?.message || err);
      }
    })
  );
}

/**
 * Construye el diccionario de prototipos GLB cargados (geo + material compartido) para foliage.js.
 * @param {(map: THREE.Texture | null, kind: string) => THREE.Material} makeStaticMat
 */
export function buildElementosInstancedPrototypes(makeStaticMat) {
  const out = {};
  for (const [key, spec] of Object.entries(ELEMENTOS_INSTANCED_SPECS)) {
    const src = _loadedElementos.get(key);
    if (!src) continue;
    const mat = makeStaticMat(src.map, spec.kind);
    if (src.map) {
      mat.color.setScalar(spec.tint ?? 1);
      mat.userData.relativeInstanceTint = true;
    } else if (src.baseColor) {
      mat.color.copy(src.baseColor).multiplyScalar(spec.tint ?? 1);
    }
    out[key] = { geo: src.geometry, mat };
  }
  return out;
}

/**
 * Prototipos procedurales de respaldo con exactamente las mismas medidas métricas y pivote Y = 0
 * (usados en pruebas unitarias sin navegador y si algún GLB aún no se descargó).
 */
export function createElementosFallbackPrototypes() {
  // Bancos de parque y rústicos (~2.0m x 0.80m x 0.65m)
  const rusticBenchParts = [
    { geo: new THREE.BoxGeometry(1.96, 0.08, 0.46), x: 0, y: 0.44, z: 0.04, color: '#784b26' },
    { geo: new THREE.BoxGeometry(1.94, 0.30, 0.06), x: 0, y: 0.64, z: -0.18, rx: -0.12, color: '#6b4226' },
    { geo: new THREE.BoxGeometry(0.18, 0.42, 0.54), x: -0.78, y: 0.21, z: 0, color: '#57534e' },
    { geo: new THREE.BoxGeometry(0.18, 0.42, 0.54), x: 0.78, y: 0.21, z: 0, color: '#57534e' }
  ];
  const modernBenchParts = [
    { geo: new THREE.BoxGeometry(2.02, 0.07, 0.48), x: 0, y: 0.45, z: 0.04, color: '#9a6234' },
    { geo: new THREE.BoxGeometry(2.02, 0.34, 0.06), x: 0, y: 0.68, z: -0.20, rx: -0.1, color: '#85532c' },
    { geo: new THREE.BoxGeometry(0.08, 0.76, 0.56), x: -0.88, y: 0.38, z: -0.02, color: '#27272a' },
    { geo: new THREE.BoxGeometry(0.08, 0.76, 0.56), x: 0.88, y: 0.38, z: -0.02, color: '#27272a' }
  ];

  // Escalinata de piedra (5 cajas, 60 triángulos; sube de -Z a +Z): un umbral bajo y los 4 peldaños con las medidas de sus
  // cajas de colisión (shared/map/props.js, 'stone_steps'), así se pisa justo donde se ve
  const stoneStepsParts = [{ geo: new THREE.BoxGeometry(2.8, 0.45, 0.5), x: 0, y: -0.125, z: -2.06, color: '#c9c4ba' }];
  for (let s = 0; s < 4; s++) {
    const top = (s + 1) * 0.27;
    stoneStepsParts.push({
      geo: new THREE.BoxGeometry(2.64, top + 0.35, 0.94),
      x: 0,
      y: (top - 0.35) / 2,
      z: -1.35 + s * 0.9,
      color: s % 2 === 0 ? '#dcd7cc' : '#c9c4ba'
    });
  }

  // Farolas de montaña, doble brazo y farol colonial (4.2m - 4.8m alto, poste en X=0, Z=0)
  const mountainLampParts = [
    { geo: new THREE.CylinderGeometry(0.07, 0.12, 4.15, 8), x: 0, y: 2.075, z: 0, color: '#334155' },
    { geo: new THREE.BoxGeometry(0.95, 0.08, 0.08), x: 0.42, y: 4.18, z: 0, rz: 0.18, color: '#334155' },
    { geo: new THREE.SphereGeometry(0.16, 8, 8), x: 0.84, y: 4.12, z: 0, sy: 0.65, color: '#fde047' }
  ];
  const twinLampParts = [
    { geo: new THREE.CylinderGeometry(0.08, 0.15, 4.45, 8), x: 0, y: 2.225, z: 0, color: '#1e293b' },
    { geo: new THREE.BoxGeometry(2.2, 0.08, 0.08), x: 0, y: 4.52, z: 0, color: '#1e293b' },
    { geo: new THREE.SphereGeometry(0.17, 8, 8), x: -1.04, y: 4.40, z: 0, color: '#fef08a' },
    { geo: new THREE.SphereGeometry(0.17, 8, 8), x: 1.04, y: 4.40, z: 0, color: '#fef08a' }
  ];
  const lanternLampParts = [
    { geo: new THREE.CylinderGeometry(0.075, 0.14, 3.85, 8), x: 0, y: 1.925, z: 0, color: '#27272a' },
    { geo: new THREE.BoxGeometry(0.32, 0.42, 0.32), x: 0, y: 4.02, z: 0, color: '#fef08a' },
    { geo: new THREE.ConeGeometry(0.28, 0.22, 4), x: 0, y: 4.30, z: 0, ry: Math.PI * 0.25, color: '#18181b' }
  ];

  return {
    parkBenchesRustic: mergeOrganicParts(rusticBenchParts),
    parkBenchesModern: mergeOrganicParts(modernBenchParts),
    stoneSteps: mergeOrganicParts(stoneStepsParts),
    streetlightsMountain: mergeOrganicParts(mountainLampParts),
    streetlightsTwin: mergeOrganicParts(twinLampParts),
    streetlightsLantern: mergeOrganicParts(lanternLampParts)
  };
}
