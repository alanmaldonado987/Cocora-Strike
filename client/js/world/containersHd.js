// client/js/world/containersHd.js
// Prueba de los contenedores del Carguero en HD (tools/bake_contenedores_hd.mjs): solo con ?contenedores=hd en la dirección.
// De cerca se dibuja el modelo detallado y de lejos el liviano, con las mismas texturas para que el cambio no se note.
// ?contenedores=hd:40 cambia esa distancia (m); hd:999 los pone todos detallados (para medir). Solo cambia el dibujo: las
// cajas de colisión son las de siempre.

import * as THREE from 'three';

/** Distancia (m) hasta la que se dibuja el modelo detallado, y margen para no alternar en el borde. */
const NEAR_M = 28;
const MARGIN_M = 3;

/**
 * Distancia pedida en la dirección, o 0 (los contenedores de siempre). En el móvil no hay HD.
 * @param {string} [search]
 * @param {boolean} [mobile]
 */
export function containersHdDistance(search = globalThis.location?.search || '', mobile = false) {
  const m = /^hd(?::(\d+))?$/.exec(new URLSearchParams(search).get('contenedores') || '');
  return m && !mobile ? Number(m[1]) || NEAR_M : 0;
}

/**
 * Dos InstancedMesh por modelo (detallado y liviano) que se reparten los mismos contenedores.
 * @param {THREE.Group} group
 * @param {Map<string, any[]>} byModel contenedores por modelo
 * @param {Map<string, { geometry: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4 }[]>} meshes
 * @param {number} distance
 */
export function createContainersHd(group, byModel, meshes, distance) {
  const all = [];
  const sets = [];
  for (const [model, list] of byModel) {
    const make = (key) => (meshes.get(key) || []).map((part) => {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      mesh.name = key;
      mesh.renderOrder = -2;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      all.push(mesh);
      return { mesh, local: part.matrix };
    });
    sets.push({ list, near: make(model), far: make(`${model}_lejos`) });
  }
  return { sets, all, distance, dirty: true, matrices: /** @type {(THREE.Matrix4 | null)[]} */ ([]), isNear: /** @type {boolean[]} */ ([]) };
}

/** Sitio de un contenedor (null = destruido). */
export function placeContainerHd(hd, id, matrix) {
  if (matrix) (hd.matrices[id] ??= new THREE.Matrix4()).copy(matrix);
  else hd.matrices[id] = null;
  hd.dirty = true;
}

const _m = new THREE.Matrix4();

function fill(parts, list, hd, near) {
  for (const { mesh, local } of parts) {
    let n = 0;
    for (const c of list) if (hd.matrices[c.id] && hd.isNear[c.id] === near) mesh.setMatrixAt(n++, _m.multiplyMatrices(hd.matrices[c.id], local));
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }
}

/**
 * Reparte los contenedores entre los dos modelos según lo lejos que estén de `viewer`; solo reescribe si algo cambió.
 * @param {ReturnType<typeof createContainersHd>} hd
 * @param {{ x: number, y: number, z: number } | null} viewer
 */
export function updateContainersHd(hd, viewer) {
  for (const { list } of hd.sets) for (const c of list) {
    const was = Boolean(hd.isNear[c.id]);
    const d = viewer ? Math.hypot(c.x - viewer.x, c.y - viewer.y, c.z - viewer.z) : Infinity;
    const near = d < hd.distance + (was ? MARGIN_M : 0);
    if (near !== was) hd.dirty = true;
    hd.isNear[c.id] = near;
  }
  if (!hd.dirty) return;
  hd.dirty = false;
  for (const { list, near, far } of hd.sets) {
    fill(near, list, hd, true);
    fill(far, list, hd, false);
  }
}

/** Esferas de recorte de la cámara con todos los contenedores del modelo: valen para cualquier reparto. */
export function computeContainersHdBounds(hd) {
  for (const { list, near, far } of hd.sets) for (const { mesh, local } of [...near, ...far]) {
    list.forEach((c, i) => mesh.setMatrixAt(i, _m.multiplyMatrices(hd.matrices[c.id], local)));
    mesh.count = list.length;
    mesh.computeBoundingSphere();
  }
  hd.dirty = true;
}
