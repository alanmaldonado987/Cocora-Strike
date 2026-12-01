// Parches de shader en TSL para WebGPURenderer (?render=webgpu): la conversión de materiales los aplica
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as WEBGPU from 'three/webgpu';
import { installNodePatches } from '../client/js/world/nodePatches.js';
import { consolidationKey, getConsolidatedMaterial } from '../client/js/world/materialConsolidation.js';

function fakeRenderer() {
  // La misma librería de conversión que usa WebGPURenderer
  return { library: new WEBGPU.StandardNodeLibrary() };
}

test('nodePatches: el material PBR consolidado toma rugosidad y metalicidad del atributo', () => {
  const r = fakeRenderer();
  installNodePatches(r);
  const src = new THREE.MeshStandardMaterial({ color: 0x336699, roughness: 0.4, metalness: 0.2 });
  const mat = getConsolidatedMaterial(src, consolidationKey(src), new Map());
  const nm = r.library.fromMaterial(mat);
  assert.ok(nm.isNodeMaterial && nm.isMeshStandardNodeMaterial);
  assert.ok(nm.roughnessNode && nm.metalnessNode, 'nodos de rugosidad/metalicidad');
  assert.equal(nm.vertexColors, true);
  assert.equal(r.library.fromMaterial(mat), nm, 'una sola versión por material');
});

test('nodePatches: el contorno cel-shaded se aplica en setupOutput; los demás materiales no cambian', () => {
  const r = fakeRenderer();
  installNodePatches(r);
  const toon = new THREE.MeshToonMaterial({ color: 0xff0000 });
  toon.userData.celRim = 0.58;
  const nm = r.library.fromMaterial(toon);
  assert.ok(nm.isMeshToonNodeMaterial);
  assert.ok(Object.prototype.hasOwnProperty.call(nm, 'setupOutput'), 'setupOutput propio');
  const plain = r.library.fromMaterial(new THREE.MeshToonMaterial());
  assert.ok(!Object.prototype.hasOwnProperty.call(plain, 'setupOutput'));
  assert.equal(plain.roughnessNode ?? null, null);
});
