// test/quadrupedRig.test.js
// Esqueleto automático de los animales GLB: reconoce patas, cabeza y cola de una malla de cuatro patas y cada
// parte queda pegada a su hueso.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rigQuadruped } from '../client/js/world/quadrupedRig.js';

/** Animal de cajas: cuerpo, 4 patas, cabeza por delante (+Z) y cola por detrás. */
function boxAnimal() {
  const part = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d, 2, 4, 2).translate(x, y, z).toNonIndexed();
  const parts = [part(0.5, 0.4, 1.4, 0, 0.75, 0), part(0.36, 0.3, 0.4, 0, 0.95, 0.85), part(0.08, 0.08, 0.6, 0, 0.8, -1.0)];
  for (const [x, z] of [[0.18, 0.55], [-0.18, 0.55], [0.18, -0.55], [-0.18, -0.55]]) parts.push(part(0.12, 0.6, 0.12, x, 0.3, z));
  const g = mergeGeometries(parts);
  delete g.attributes.uv;
  return g;
}

test('esqueleto de cuadrúpedo: patas, cabeza y cola con su hueso', () => {
  const model = new THREE.Group();
  const mesh = new THREE.Mesh(boxAnimal(), new THREE.MeshBasicMaterial());
  model.add(mesh);
  const rig = rigQuadruped(model);
  assert.ok(rig, 'se arma el esqueleto');
  const skinned = model.children[0];
  assert.ok(skinned.isSkinnedMesh);
  const pos = skinned.geometry.attributes.position;
  const si = skinned.geometry.attributes.skinIndex;
  const sw = skinned.geometry.attributes.skinWeight;
  const boneOf = (i) => (sw.getX(i) > 0.5 ? si.getX(i) : 0);
  // Un pie de cada pata, la punta del hocico y la punta de la cola
  const find = (pred) => {
    for (let i = 0; i < pos.count; i++) if (pred(pos.getX(i), pos.getY(i), pos.getZ(i))) return i;
    return -1;
  };
  assert.equal(boneOf(find((x, y, z) => y < 0.05 && x > 0.1 && z > 0.4)), 1, 'pata delantera izquierda');
  assert.equal(boneOf(find((x, y, z) => y < 0.05 && x < -0.1 && z > 0.4)), 2, 'pata delantera derecha');
  assert.equal(boneOf(find((x, y, z) => y < 0.05 && x > 0.1 && z < -0.4)), 3, 'pata trasera izquierda');
  assert.equal(boneOf(find((x, y, z) => y < 0.05 && x < -0.1 && z < -0.4)), 4, 'pata trasera derecha');
  assert.equal(boneOf(find((x, y, z) => z > 1.04)), 5, 'cabeza');
  assert.equal(boneOf(find((x, y, z) => z < -1.29)), 6, 'cola');
  // El lomo no se mueve con nada
  assert.equal(boneOf(find((x, y, z) => y > 0.94 && Math.abs(z) < 0.2)), 0, 'lomo');
  // Al girar la pata, su pie se mueve y el lomo no
  rig.legs[0].rotation.x = 0.6;
  model.updateMatrixWorld(true);
  const foot = find((x, y, z) => y < 0.05 && x > 0.1 && z > 0.4);
  const p = new THREE.Vector3();
  skinned.getVertexPosition(foot, p);
  assert.ok(Math.abs(p.z - pos.getZ(foot)) > 0.1, 'el pie avanza');
  const back = find((x, y, z) => y > 0.94 && Math.abs(z) < 0.2);
  skinned.getVertexPosition(back, p);
  assert.ok(Math.abs(p.z - pos.getZ(back)) < 1e-6);
});

test('esqueleto de cuadrúpedo: una malla que no es de cuatro patas no se toca', () => {
  const model = new THREE.Group();
  model.add(new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial()));
  assert.equal(rigQuadruped(model), null);
  assert.ok(!model.children[0].isSkinnedMesh);
});
