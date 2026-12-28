// client/js/world/unityNature.js
// Vegetación y rocas de CocoraStrikeUnity (client/assets/models/nature, importadas con tools/import_unity_assets.mjs)
// en lugar de los prototipos procedurales de foliage.js. Cada especie se funde en UNA geometría (posición, normal y
// UV en flotantes) escalada a la medida del prototipo que reemplaza, para que calce con las colisiones del mapa, y
// lleva su textura en un material toon con el mismo viento que el resto de la vegetación.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadCocoraGltf } from './cocoraAssets.js';
import { applyRealLeaves, setLeafAtlas } from './realLeaves.js';
import { TREE_SWAY, bakeSwayWeights } from './treeSway.js';

/**
 * Prototipo de foliage.js -> modelo de Unity y cómo ajustarlo: 'height' iguala la altura (árboles, palmas, matas),
 * 'size' iguala el lado mayor (rocas, troncos tumbados). 'tint' aclara la textura: en Unity la luz es más fuerte y
 * aquí, con el sombreado toon, salían bastante más oscuras que los colores procedurales (luminancia media medida).
 */
export const UNITY_NATURE = Object.freeze({
  waxPalms: { url: 'nature/wax_palm.glb', fit: 'height', wind: 'tall', tint: 1.05 },
  cloudTrees: { url: 'nature/cloud_tree.glb', fit: 'height', wind: 'tall', tint: 1.7, warm: [0.98, 1.12, 0.8], alphaTest: 0.45 },
  stealthBushes: { url: 'nature/stealth_bush.glb', fit: 'height', wind: 'low', tint: 1.9 },
  coffeeBushes: { url: 'nature/coffee_bush.glb', fit: 'height', wind: 'low', tint: 1.5, warm: [0.92, 1.12, 0.8] },
  tallGrass: { url: 'nature/tall_grass.glb', fit: 'height', wind: 'low', tint: 2.2 },
  boulders: { url: 'nature/boulder.glb', fit: 'size', wind: null, tint: 1.9, warm: [1.05, 1, 0.9] },
  fallenLogs: { url: 'nature/fallen_log.glb', fit: 'size', wind: null, tint: 2.4 },
  // Especies propias de Unity (listas del mapa en shared/map/props.js): altura en metros con escala 1, como las
  // alturas esperadas de PropPlacer.cs; versión lejana de tools/build_nature_lods.mjs
  // (la del árbol de selva la arma treeCrown.js: jungle_tree_lod.glb no tiene copa)
  jungleTrees: { url: 'nature/jungle_tree.glb', height: 16, wind: 'tall', tint: 1.15, alphaTest: 0.45 },
  junglePalms: { url: 'nature/jungle_palm.glb', lod: 'nature/jungle_palm_lod.glb', height: 12, wind: 'tall', tint: 1.3 },
  guadua: { url: 'nature/guadua.glb', lod: 'nature/guadua_lod.glb', height: 9, wind: 'tall', tint: 1.55, warm: [0.98, 1.1, 0.8] },
  plantains: { url: 'nature/plantain.glb', lod: 'nature/plantain_lod.glb', height: 4, wind: 'low', tint: 1.3 }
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

/** key -> { geometry (sin escalar, en flotantes), map, lodGeometry } */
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
        const [gltf, lodGltf] = await Promise.all([
          loadCocoraGltf(spec.url),
          spec.lod ? loadCocoraGltf(spec.lod).catch(() => null) : null
        ]);
        const merged = mergeModel(gltf.scene);
        if (!merged) return;
        merged.lodGeometry = lodGltf ? mergeModel(lodGltf.scene)?.geometry || null : null;
        _sources.set(key, merged);
      } catch (err) {
        console.warn(`[unityNature] sin ${spec.url}:`, err?.message || err);
      }
    })
  );
}

/**
 * Geometría de Unity con la base en y=0, centrada en XZ y escalada: a la medida del prototipo procedural `target`
 * ('height' iguala la altura, 'size' el lado mayor) o, si `target` es un número, a esa altura en metros.
 * `lod` (opcional) recibe exactamente la misma transformación (sus UV y forma coinciden con el modelo completo).
 * @returns {THREE.BufferGeometry | { geo: THREE.BufferGeometry, lod: THREE.BufferGeometry }}
 */
export function fitToPrototype(geometry, target, fit, lod = null) {
  const g = geometry.clone();
  g.computeBoundingBox();
  const s0 = g.boundingBox.getSize(new THREE.Vector3());
  let k;
  if (typeof target === 'number') {
    k = target / Math.max(s0.y, 1e-6);
  } else {
    target.computeBoundingBox();
    const s1 = target.boundingBox.getSize(new THREE.Vector3());
    k = fit === 'size' ? Math.max(s1.x, s1.y, s1.z) / Math.max(s0.x, s0.y, s0.z, 1e-6) : s1.y / Math.max(s0.y, 1e-6);
  }
  const c = g.boundingBox.getCenter(new THREE.Vector3());
  const minY = g.boundingBox.min.y;
  const place = (x) => {
    x.translate(-c.x, -minY, -c.z);
    x.scale(k, k, k);
    x.computeBoundingBox();
    x.computeBoundingSphere();
    return x;
  };
  place(g);
  if (!lod) return g;
  return { geo: g, lod: place(lod.clone()) };
}

/**
 * Hornea un gradiente vertical y radial de luz en vértices ("chunky stylized") sobre los modelos de vegetación:
 * oclusión suave en base/tronco interior y realce cálido soleado en la copa superior.
 * @param {THREE.BufferGeometry} geo
 */
function bakeChunkyLightGradient(geo) {
  const pos = geo.attributes.position;
  if (!pos) return geo;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const spanY = Math.max(0.25, bb.max.y - bb.min.y);
  const maxR = Math.max(0.25, Math.hypot(Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x)), Math.max(Math.abs(bb.min.z), Math.abs(bb.max.z))));
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ny = nrm ? nrm.getY(i) : 0.5;
    const hT = Math.max(0, Math.min(1, (py - bb.min.y) / spanY));
    const rT = Math.min(1, Math.hypot(px, pz) / maxR);
    const shade = 0.7 + hT * 0.36 + Math.max(0, ny) * 0.08 + rT * 0.05;
    colors[i * 3] = Math.min(1.18, shade * (0.97 + hT * 0.06));
    colors[i * 3 + 1] = Math.min(1.18, shade * (0.98 + hT * 0.04));
    colors[i * 3 + 2] = Math.min(1.15, shade * (0.94 + hT * 0.02));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Prototipos de Unity listos para los lotes de foliage.js: key -> { geo, mat, lod }. makeWindMat(map, 'tall'|'low', hojas) crea
 * el material con viento; las rocas y troncos usan relieve PBR musgoso/rugoso.
 * @param {Record<string, THREE.BufferGeometry>} prototypes prototipos procedurales (para la medida)
 */
export function buildUnityNaturePrototypes(prototypes, makeWindMat, makeStaticMat) {
  const out = {};
  setLeafAtlas(_sources.get('cloudTrees')?.map ?? null);
  for (const [key, spec] of Object.entries(UNITY_NATURE)) {
    const src = _sources.get(key);
    const target = spec.height ?? prototypes[key];
    if (!src || !target) continue;
    const fitted = fitToPrototype(src.geometry, target, spec.fit, src.lodGeometry);
    const geo = fitted.isBufferGeometry ? fitted : fitted.geo;
    const lod = fitted.isBufferGeometry ? null : fitted.lod;
    if (spec.wind) {
      bakeChunkyLightGradient(geo);
      if (lod) bakeChunkyLightGradient(lod);
    }
    // Árboles: el tronco quieto (o cediendo desde la base) y las hojas temblando, por vértice (treeSway.js). El alto de
    // referencia es el del árbol entero, también en su versión lejana
    const sway = spec.wind ? TREE_SWAY[key] : null;
    if (sway) {
      const height = geo.boundingBox.max.y;
      for (const g of [geo, lod]) {
        if (g) g.setAttribute('aSway', new THREE.BufferAttribute(bakeSwayWeights(g.attributes.position, g.attributes.uv, sway, height), 2));
      }
    }
    const mat = spec.wind ? makeWindMat(src.map, spec.wind, Boolean(sway)) : makeStaticMat(src.map, key);
    mat.color.setScalar(spec.tint ?? 1);
    if (spec.warm) mat.color.setRGB(mat.color.r * spec.warm[0], mat.color.g * spec.warm[1], mat.color.b * spec.warm[2]);
    // Hojas recortadas por transparencia (tools/build_jungle_leaves.mjs)
    if (spec.alphaTest) mat.alphaTest = spec.alphaTest;
    if (spec.wind) applyRealLeaves(mat, key);
    mat.userData.relativeInstanceTint = true;
    out[key] = { geo, mat, lod };
  }
  return out;
}
