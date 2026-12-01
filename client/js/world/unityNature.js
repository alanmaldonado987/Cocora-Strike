// client/js/world/unityNature.js
// Vegetación y rocas de CocoraStrikeUnity (client/assets/models/nature, importadas con tools/import_unity_assets.mjs)
// en lugar de los prototipos procedurales de foliage.js. Cada especie se funde en UNA geometría (posición, normal y
// UV en flotantes) escalada a la medida del prototipo que reemplaza, para que calce con las colisiones del mapa, y
// lleva su textura en un material toon con el mismo viento que el resto de la vegetación.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadCocoraGltf } from './cocoraAssets.js';

/**
 * Prototipo de foliage.js -> modelo de Unity y cómo ajustarlo: 'height' iguala la altura (árboles, palmas, matas),
 * 'size' iguala el lado mayor (rocas, troncos tumbados). 'tint' aclara la textura: en Unity la luz es más fuerte y
 * aquí, con el sombreado toon, salían bastante más oscuras que los colores procedurales (luminancia media medida).
 */
export const UNITY_NATURE = Object.freeze({
  waxPalms: { url: 'nature/wax_palm.glb', fit: 'height', wind: 'tall', tint: 1.05 },
  cloudTrees: { url: 'nature/cloud_tree.glb', fit: 'height', wind: 'tall', tint: 1.5 },
  // Variante: parte de los árboles de niebla se dibuja como árbol de selva (misma medida y colisión del mapa)
  jungleTrees: { url: 'nature/jungle_tree.glb', fit: 'height', wind: 'tall', tint: 1.4, variantOf: 'cloudTrees', share: 0.35 },
  stealthBushes: { url: 'nature/stealth_bush.glb', fit: 'height', wind: 'low', tint: 1.9 },
  coffeeBushes: { url: 'nature/coffee_bush.glb', fit: 'height', wind: 'low', tint: 1.05 },
  tallGrass: { url: 'nature/tall_grass.glb', fit: 'height', wind: 'low', tint: 2.2 },
  boulders: { url: 'nature/boulder.glb', fit: 'size', wind: null, tint: 1.4 },
  fallenLogs: { url: 'nature/fallen_log.glb', fit: 'size', wind: null, tint: 2.4 }
});

/**
 * El mapa trae un color por instancia (p. ej. rocas musgosas, grises o mojadas) pensado para multiplicar los colores
 * procedurales; sobre una textura que ya tiene su propio tono esos colores oscuros dejaban la roca casi negra. Aquí se
 * conserva solo el matiz: se lleva a luminancia 1 y se mezcla con blanco.
 */
export function relativeTint(color, strength = 0.4) {
  const lum = Math.max(0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b, 0.02);
  color.r = 1 + (Math.min(color.r / lum, 1.6) - 1) * strength;
  color.g = 1 + (Math.min(color.g / lum, 1.6) - 1) * strength;
  color.b = 1 + (Math.min(color.b / lum, 1.6) - 1) * strength;
  return color;
}

/**
 * Reparte de forma determinista (por posición) una lista del mapa entre el modelo base y su variante: todos los
 * clientes ven la misma especie en el mismo sitio y los datos del mapa (colisión, servidor) no cambian.
 * @returns {[any[], any[]]} [base, variante]
 */
export function splitVariant(list, share) {
  const base = [];
  const variant = [];
  for (const p of list || []) {
    const h = Math.abs(Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453) % 1;
    (h < share ? variant : base).push(p);
  }
  return [base, variant];
}

/** key -> { geometry (sin escalar, en flotantes), map } */
const _sources = new Map();

/** Copia un atributo (posiblemente cuantizado: enteros normalizados) a Float32 con sus valores reales. */
function toFloatAttribute(attr) {
  const out = new Float32Array(attr.count * attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    for (let c = 0; c < attr.itemSize; c++) out[i * attr.itemSize + c] = attr.getComponent(i, c);
  }
  return new THREE.BufferAttribute(out, attr.itemSize);
}

/** Funde las mallas del modelo (con sus transformaciones) en una geometría con posición, normal y UV. */
function mergeModel(scene) {
  scene.updateMatrixWorld(true);
  const parts = [];
  let map = null;
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const src = o.geometry;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', toFloatAttribute(src.attributes.position));
    if (src.attributes.normal) g.setAttribute('normal', toFloatAttribute(src.attributes.normal));
    g.setAttribute('uv', src.attributes.uv ? toFloatAttribute(src.attributes.uv) : new THREE.BufferAttribute(new Float32Array(src.attributes.position.count * 2), 2));
    if (src.index) g.setIndex(Array.from(src.index.array));
    g.applyMatrix4(o.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    parts.push(g);
    map ??= o.material?.map || null;
  });
  if (parts.length === 0) return null;
  const allIndexed = parts.every((p) => p.index);
  const geometry = parts.length === 1 ? parts[0] : mergeGeometries(allIndexed ? parts : parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  return { geometry, map };
}

/** Precarga los modelos de vegetación (en paralelo). Los que fallen se omiten y quedan los procedurales. */
export async function preloadUnityNature() {
  await Promise.all(
    Object.entries(UNITY_NATURE).map(async ([key, spec]) => {
      if (_sources.has(key)) return;
      try {
        const gltf = await loadCocoraGltf(spec.url);
        const merged = mergeModel(gltf.scene);
        if (merged) _sources.set(key, merged);
      } catch (err) {
        console.warn(`[unityNature] sin ${spec.url}:`, err?.message || err);
      }
    })
  );
}

/** Geometría de Unity escalada y centrada como el prototipo procedural `target` (base en y=0, centrada en XZ). */
export function fitToPrototype(geometry, target, fit) {
  const g = geometry.clone();
  g.computeBoundingBox();
  target.computeBoundingBox();
  const s0 = g.boundingBox.getSize(new THREE.Vector3());
  const s1 = target.boundingBox.getSize(new THREE.Vector3());
  const k = fit === 'size' ? Math.max(s1.x, s1.y, s1.z) / Math.max(s0.x, s0.y, s0.z, 1e-6) : s1.y / Math.max(s0.y, 1e-6);
  const c = g.boundingBox.getCenter(new THREE.Vector3());
  g.translate(-c.x, -g.boundingBox.min.y, -c.z);
  g.scale(k, k, k);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * Prototipos de Unity listos para los lotes de foliage.js: key -> { geo, mat }. makeWindMat(map, 'tall'|'low') crea
 * el material con viento; las rocas y troncos usan un toon sin viento.
 * @param {Record<string, THREE.BufferGeometry>} prototypes prototipos procedurales (para la medida)
 */
export function buildUnityNaturePrototypes(prototypes, makeWindMat, makeStaticMat) {
  const out = {};
  for (const [key, spec] of Object.entries(UNITY_NATURE)) {
    const src = _sources.get(key);
    const target = prototypes[spec.variantOf || key];
    if (!src || !target) continue;
    const geo = fitToPrototype(src.geometry, target, spec.fit);
    const mat = spec.wind ? makeWindMat(src.map, spec.wind) : makeStaticMat(src.map, key);
    mat.color.setScalar(spec.tint ?? 1);
    mat.userData.relativeInstanceTint = true;
    out[key] = { geo, mat };
  }
  return out;
}
