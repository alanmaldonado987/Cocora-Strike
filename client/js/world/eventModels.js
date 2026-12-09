// client/js/world/eventModels.js
// Modelos del evento de Navidad listos para dibujar con pocas llamadas (fundidos por material con modelMerge.js). Cada
// plantilla se arma una vez (la primera vez que se pide, con los GLB ya precargados) y las copias comparten geometría y
// materiales (marcados como compartidos: no se liberan al cambiar de mapa).
//   - Árbol de la plaza (235 mallas, ~140 mil triángulos, 100 m de alto): fundido por material, la estrella aparte (gira)
//     y las luces con sus materiales (titilan por material, christmasTree.js). Más allá de TREE_LOD_DISTANCE m, una versión
//     simplificada (structures/arbol_navidad_lod.glb, npm run lods:evento) con los mismos materiales.
//   - Puentes de madera (118-158 mallas; el v1 con un material por pieza): materiales repetidos unidos y fundidos por
//     material; bridges.js parte después cada malla en sus tramos destructibles.

import * as THREE from 'three';
import { createCocoraModel, loadCocoraGltf, markSharedCocoraResource } from './cocoraAssets.js';
import { dedupeMaterials, mergeByMaterial } from './modelMerge.js';

/** Distancia (m, desde la base del árbol) a partir de la que se dibuja la versión lejana. */
export const TREE_LOD_DISTANCE = 80;
/** GLB de las versiones lejanas (sin texturas: usan los materiales del modelo completo por su nombre). */
const LOD_URLS = Object.freeze({ arbol_navidad: 'structures/arbol_navidad_lod.glb' });

const _lodScenes = new Map();
const _templates = new Map();

/** Precarga las versiones lejanas (junto al resto de modelos al arrancar). Las que fallen se omiten. */
export function preloadEventLods() {
  return Promise.all(
    Object.entries(LOD_URLS).map(async ([key, url]) => {
      try {
        _lodScenes.set(key, (await loadCocoraGltf(url)).scene);
      } catch (err) {
        console.warn(`[eventModels] no se pudo cargar ${url}:`, err?.message || err);
      }
    })
  );
}

/** Geometrías y materiales de una plantilla: compartidos por todas sus copias (disposeObjectTree no los libera). */
function markShared(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    markSharedCocoraResource(o.geometry);
    markSharedCocoraResource(o.material);
  });
}

function cloneTemplate(key, build) {
  let tpl = _templates.get(key);
  if (!tpl) {
    tpl = build();
    if (!tpl) return null;
    markShared(tpl);
    _templates.set(key, tpl);
  }
  return tpl.clone(true);
}

const isTreeStar = (o) => /^Estrella_(principal|cruzada)/.test(o.name);
const isTreeLight = (m) => /Luz_navidad_/.test(m.name);

/**
 * Versión lejana colocada como el modelo completo (misma escala y desplazamiento de la plantilla normalizada) y con sus
 * materiales (por nombre).
 */
function lodLevelFor(key, full) {
  const scene = _lodScenes.get(key);
  const inner = full.children[0];
  if (!scene || !inner) return null;
  const byName = new Map();
  full.traverse((o) => {
    if (o.isMesh && o.material?.name) byName.set(o.material.name, o.material);
  });
  const s = scene.clone(true);
  s.position.copy(inner.position);
  s.quaternion.copy(inner.quaternion);
  s.scale.copy(inner.scale);
  let complete = true;
  s.traverse((o) => {
    if (!o.isMesh) return;
    const m = byName.get(o.material?.name);
    if (m) o.material = m;
    else complete = false;
  });
  if (!complete) return null; // otro GLB (no corresponde al modelo de ahora): mejor sin versión lejana
  const far = new THREE.Group();
  far.name = `${key}_lejos`;
  far.add(s);
  return far;
}

function buildTreeTemplate() {
  const full = createCocoraModel('era_arbol_navidad');
  if (!full) return null;
  const far = lodLevelFor('arbol_navidad', full);
  // Materiales repetidos unidos en las dos versiones a la vez (las luces no: titilan por material)
  const both = new THREE.Group();
  both.add(full);
  if (far) both.add(far);
  dedupeMaterials(both, { keepMaterial: isTreeLight });
  mergeByMaterial(full, { keep: isTreeStar });
  if (!far) {
    full.removeFromParent();
    return full;
  }
  mergeByMaterial(far, { keep: isTreeStar });
  full.removeFromParent();
  far.removeFromParent();
  const lod = new THREE.LOD();
  lod.name = 'cocora_era_arbol_navidad';
  lod.addLevel(full, 0);
  lod.addLevel(far, TREE_LOD_DISTANCE, 0.06);
  return lod;
}

function buildMergedEraTemplate(key) {
  const model = createCocoraModel(`era_${key}`);
  if (!model) return null;
  dedupeMaterials(model);
  // Todas las piezas directamente bajo la raíz (también las únicas de su material): bridges.js las parte por tramos
  mergeByMaterial(model, { minMeshes: 1 });
  return model;
}

/**
 * Edificación de época lista para colocar (shared/map/eraStructures.js). El árbol y los puentes de madera salen
 * fundidos; el resto, como siempre (createCocoraModel).
 * @param {string} key
 * @returns {THREE.Object3D | null}
 */
export function createEraModel(key) {
  if (key === 'arbol_navidad') return cloneTemplate(key, buildTreeTemplate);
  if (key.startsWith('puente_madera')) return cloneTemplate(key, () => buildMergedEraTemplate(key));
  return createCocoraModel(`era_${key}`);
}
