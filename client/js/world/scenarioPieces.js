// client/js/world/scenarioPieces.js
// Dibujo de un escenario del modo Resurgimiento (shared/map/scenarios/): las piezas de map.scenarioPieces sacadas del
// GLB horneado (client/assets/models/scenarios/<mapId>/<mapId>.glb, un nodo por modelo; tools/bake_scenarios.mjs).
// Para dibujar poco y seguir tapando la cámara en 3.ª persona (rebuildCameraOccluders ignora las InstancedMesh), las
// piezas se juntan en mallas normales por trozo de CHUNK m y material: unas pocas decenas de llamadas de dibujo.

import * as THREE from 'three';
import { loadCocoraGltf } from './cocoraAssets.js';
import { mergeMeshGeometries } from './modelMerge.js';
import { buildContainerMeshes } from './containers.js';
import { containersHdDistance } from './containersHd.js';
import { detectMobile } from '../core/autoQuality.js';
import { buildPuebloTownSteps } from './puebloTown.js';
import { yieldToMain } from '../core/yieldToMain.js';
import { usesCheapMaterials } from '../core/textureBudget.js';
import { enhanceCastleByName } from './castilloSurface.js';

const CHUNK = 40;
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);
const IDENTITY = new THREE.Matrix4();

/**
 * Mallas de cada modelo del GLB por nombre de nodo, con su matriz dentro de la escena (las geometrías siguen
 * cuantizadas: mergeMeshGeometries las pasa a Float32 al fundir).
 * @param {THREE.Object3D} scene
 * @returns {Map<string, { geometry: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4 }[]>}
 */
export function modelMeshesByKey(scene) {
  scene.updateMatrixWorld(true);
  const out = new Map();
  for (const holder of scene.children) {
    const parts = [];
    holder.traverse((o) => {
      if (o.isMesh) parts.push({ geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone() });
    });
    out.set(holder.name, parts);
  }
  return out;
}

/**
 * Junta las piezas por trozo de CHUNK m y material (modelMerge.js: mergeMeshGeometries, el mismo fundido que el árbol,
 * los puentes y los drones).
 * @param {{ model: string, x: number, z: number, yaw: number }[]} pieces
 * @param {Map<string, { geometry: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4 }[]>} meshes
 * @param {(x: number, z: number) => number} groundAt
 * @returns {THREE.Mesh[]}
 */
export function mergeScenarioPieces(pieces, meshes, groundAt) {
  const buckets = new Map();
  for (const piece of pieces) {
    const parts = meshes.get(piece.model);
    if (!parts) continue;
    // piece.y: altura fija (los trozos del castillo); sin ella, la pieza se apoya en el terreno de su sitio
    const place = new THREE.Matrix4().compose(_p.set(piece.x, piece.y ?? groundAt(piece.x, piece.z), piece.z), _q.setFromAxisAngle(_up, piece.yaw), _s);
    const key0 = `${Math.floor(piece.x / CHUNK)},${Math.floor(piece.z / CHUNK)}`;
    for (const { geometry, material, matrix } of parts) {
      const attrs = Object.keys(geometry.attributes).sort().join(',');
      const key = `${key0}|${material.uuid}|${attrs}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { material, parts: [] }));
      b.parts.push({ geometry, material, matrixWorld: place.clone().multiply(matrix) });
    }
  }
  const out = [];
  for (const { material, parts } of buckets.values()) {
    const mesh = new THREE.Mesh(mergeMeshGeometries(/** @type {any} */ (parts), IDENTITY), material);
    // Un material «…_sinsombra» (suelos del castillo) solo recibe sombra: no entra en la pasada de sombras
    mesh.castShadow = !/_sinsombra$/.test(material.name);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    out.push(mesh);
  }
  return out;
}

/**
 * Carga el GLB del escenario y agrega sus piezas al grupo.
 * @param {THREE.Group} group
 * @param {any} map mapa del escenario (mapId, scenarioPieces, getTerrainHeightAt)
 * @param {{ loadGltf?: (url: string) => Promise<any>, world?: any }} [opts] world: VoxelWorld (materiales y plantas del pueblo)
 * @returns {Promise<THREE.Mesh[]>}
 */
export async function buildScenarioPieces(group, map, { loadGltf = loadCocoraGltf, world = null } = {}) {
  const hdDistance = map.containers ? containersHdDistance(undefined, detectMobile()) : 0;
  const gltf = await loadGltf(`scenarios/${map.mapId}/${map.mapId}${hdDistance ? '_hd' : ''}.glb`);
  const meshes = modelMeshesByKey(gltf.scene);
  // Contenedores (Carguero): sueltos, porque caen y se destruyen
  if (map.containers) {
    group.userData.containersView = buildContainerMeshes(group, map, meshes, hdDistance);
    return [];
  }
  // Pueblo atómico: casas repintadas, objetos y plantas (puebloTown.js), por pasos
  if (map.groundStyle === 'pueblo' && world) {
    for (const steps = buildPuebloTownSteps(world, group, map, meshes); !steps.next().done;) await yieldToMain();
    return [];
  }
  const built = mergeScenarioPieces(map.scenarioPieces || [], meshes, (x, z) => map.getTerrainHeightAt(x, z));
  // Castillo: luz de ambiente, relieve y grano fino en sus materiales (castilloSurface.js); en calidades bajas, solo la luz
  if (map.groundStyle === 'castillo') {
    // ?castillo=simple lo apaga para comparar (tools/perf/mapa_fps.mjs con MAPA_FPS_QUERY)
    const off = typeof location !== 'undefined' && new URLSearchParams(location.search).get('castillo') === 'simple';
    const fine = !off && !usesCheapMaterials() && !world?.qualityPreset?.lowDetail;
    for (const mesh of built) enhanceCastleByName(/** @type {any} */ (mesh.material), fine);
  }
  for (const mesh of built) group.add(mesh);
  return built;
}
