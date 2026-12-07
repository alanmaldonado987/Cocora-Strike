// Precalentado de la GPU: por partes, hacia el destino real (textura del reescalado) y con los programas de sombra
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
    compileAsync(object, cam, refScene) {
      const mats = [];
      object.traverse((o) => { if (o.material) mats.push([o, o.material]); });
      calls.push({ object, target, refScene, mats, fog: refScene?.fog ?? null });
      return Promise.resolve();
    }
  };
}

test('warmUpGpu: escena hacia la textura del reescalado, sombras sin niebla con su material de profundidad, todo restaurado', async () => {
  const r = fakeRenderer();
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xffffff, 0.001);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  wall.castShadow = true;
  const leaf = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, map: new THREE.Texture(), alphaTest: 0.5 }));
  leaf.castShadow = true;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  const big = new THREE.Group();
  for (let i = 0; i < 90; i++) big.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  // Edificio con una pieza que proyecta sombra y otra que no, en la misma unidad de trabajo
  const house = new THREE.Group();
  const roof = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  roof.castShadow = true;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  house.add(roof, trim);
  const sun = new THREE.DirectionalLight();
  scene.add(wall, leaf, glass, big, house, sun);
  const sceneTarget = new THREE.WebGLRenderTarget(4, 4);
  const quad = new THREE.Scene();
  const warm = createGpuWarmUp({
    renderer: r, scene, camera: new THREE.PerspectiveCamera(), localPlayer: {}, world: {},
    getSceneTarget: () => sceneTarget,
    extraScenes: () => [{ scene: quad, camera: new THREE.OrthographicCamera() }]
  });
  const original = [wall.material, leaf.material, glass.material, trim.material];
  await warm.warmUpGpu();

  const main = r.calls.filter((c) => c.target === sceneTarget);
  const compiled = new Set(main.map((c) => c.object));
  for (const o of [wall, leaf, glass, ...big.children]) assert.ok(compiled.has(o), 'cada objeto se compila hacia la textura');
  assert.ok(main.every((c) => Object.getPrototypeOf(c.refScene) === scene && c.fog === scene.fog), 'con la escena como referencia (niebla)');
  // ...pero sin recorrerla entera en cada compile: la referencia solo da sus luces
  const seen = [];
  main[0].refScene.traverseVisible((o) => seen.push(o));
  assert.deepEqual(seen, [sun], 'la referencia solo enumera las luces de la escena');
  assert.ok(!compiled.has(big), 'los grupos grandes se reparten en partes');

  const shadow = r.calls.filter((c) => c.target && c.target !== sceneTarget);
  assert.ok(shadow.length > 0 && shadow.every((c) => c.fog === null), 'sombras sin niebla');
  const depth = shadow.flatMap((c) => c.mats).filter(([, m]) => m.isMeshDepthMaterial);
  assert.deepEqual(new Set(depth.map(([o]) => o)), new Set([wall, leaf, roof]), 'solo los que proyectan sombra');
  assert.equal(depth.find(([o]) => o === leaf)[1].alphaTest, 0.5, 'la hoja recorta igual que en la sombra');
  // compile de three recorre también lo oculto: lo que no proyecta sombra no debe compilarse otra vez sin niebla
  const noFogNormal = shadow.flatMap((c) => c.mats).filter(([, m]) => !m.isMeshDepthMaterial && !m.isMeshDistanceMaterial);
  assert.deepEqual(noFogNormal, [], 'ningún material normal se compila en la pasada de sombras');

  assert.ok(r.calls.some((c) => c.object === quad && c.target === null), 'el pase de reescalado va al canvas');
  assert.deepEqual([wall.material, leaf.material, glass.material, trim.material], original, 'materiales restaurados');
  assert.ok(scene.fog, 'niebla restaurada');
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

test('queueMapWarmUp: los grupos de calentamiento (avatares de muestra, explosiones) se dibujan una vez aunque estén ocultos', () => {
  const r = fakeRenderer();
  const scene = new THREE.Scene();
  const hidden = new THREE.Group();
  hidden.visible = false;
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const chute = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  chute.visible = false;
  hidden.add(body, chute);
  scene.add(hidden);
  const empty = new THREE.Group();
  const world = { lootGroup: empty, wildlifeGroup: empty, terrainGroup: empty, structuresGroup: empty, foliageTiles: [] };
  const warm = createGpuWarmUp({ renderer: r, scene, camera: new THREE.PerspectiveCamera(), localPlayer: {}, world, warmGroups: () => [hidden, null] });
  warm.queueMapWarmUp();
  assert.equal(warm.remaining(), 1, 'el grupo entero, una entrada (se dibuja en un solo fotograma)');
  assert.ok(chute.visible && body.frustumCulled === false && chute.frustumCulled === false, 'dentro, todo visible y sin recorte');
  assert.equal(hidden.visible, false, 'el grupo sigue oculto');
  warm.beginWarmBatch();
  assert.ok(hidden.visible && body.visible && chute.visible, 'visible durante el fotograma de calentamiento');
  warm.endWarmBatch();
  assert.equal(hidden.visible, false, 'después, oculto otra vez');
  assert.equal(warm.remaining(), 0);
});
