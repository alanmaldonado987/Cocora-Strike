// Precalentado de la GPU: compila para el destino real (textura del reescalado) y los programas de sombra
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGpuWarmUp, shadowDepthMaterialFor } from '../client/js/core/quality.js';

function fakeRenderer() {
  let target = null;
  const calls = [];
  return {
    calls,
    isWebGLRenderer: true,
    shadowMap: { enabled: true },
    getRenderTarget: () => target,
    setRenderTarget: (t) => { target = t; },
    compileAsync(scene) {
      const mats = [];
      scene.traverse((o) => { if (o.material) mats.push(o.material); });
      calls.push({ scene, target, mats });
      return Promise.resolve();
    }
  };
}

test('warmUpGpu: escena hacia la textura del reescalado, sombras con su material de profundidad y todo restaurado', async () => {
  const r = fakeRenderer();
  const scene = new THREE.Scene();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  wall.castShadow = true;
  const leaf = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, map: new THREE.Texture(), alphaTest: 0.5 }));
  leaf.castShadow = true;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  scene.add(wall, leaf, glass);
  const sceneTarget = new THREE.WebGLRenderTarget(4, 4);
  const quad = new THREE.Scene();
  const warm = createGpuWarmUp({
    renderer: r, scene, camera: new THREE.PerspectiveCamera(), localPlayer: {}, world: {},
    getSceneTarget: () => sceneTarget,
    extraScenes: () => [{ scene: quad, camera: new THREE.OrthographicCamera() }]
  });
  const original = [wall.material, leaf.material, glass.material];
  await warm.warmUpGpu();
  assert.equal(r.calls[0].scene, scene);
  assert.equal(r.calls[0].target, sceneTarget, 'la escena se compila para la textura del reescalado');
  assert.equal(r.calls[1].scene, quad);
  assert.equal(r.calls[1].target, null, 'el pase de reescalado va al canvas');
  const shadow = r.calls[2];
  assert.ok(shadow.target && shadow.target.isWebGLRenderTarget, 'sombras hacia una textura');
  const depthMats = shadow.mats.filter((m) => m.isMeshDepthMaterial);
  assert.equal(depthMats.length, 2, 'solo los que proyectan sombra');
  assert.equal(depthMats.find((m) => m.map)?.alphaTest, 0.5, 'la hoja recorta igual que en la sombra');
  assert.deepEqual([wall.material, leaf.material, glass.material], original, 'materiales restaurados');
  assert.equal(r.getRenderTarget(), null, 'destino restaurado');
});

test('shadowDepthMaterialFor: lado opuesto como la pasada de sombras y variantes compartidas', () => {
  const shared = new Map();
  const o = new THREE.Mesh();
  const a = shadowDepthMaterialFor(o, new THREE.MeshStandardMaterial(), shared);
  const b = shadowDepthMaterialFor(o, new THREE.MeshToonMaterial(), shared);
  assert.equal(a, b);
  assert.equal(a.side, THREE.BackSide);
  assert.equal(shadowDepthMaterialFor(o, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), shared).side, THREE.DoubleSide);
});
