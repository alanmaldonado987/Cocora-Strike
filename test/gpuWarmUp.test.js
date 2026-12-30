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

test('shadowDepthMaterialFor: con textura y sin recorte, otra variante compartida que lleva la textura (como la deja three)', () => {
  const shared = new Map();
  const o = new THREE.Mesh();
  const plain = shadowDepthMaterialFor(o, new THREE.MeshStandardMaterial(), shared);
  const tex = new THREE.Texture();
  const withMap = shadowDepthMaterialFor(o, new THREE.MeshStandardMaterial({ map: tex }), shared);
  assert.notEqual(withMap, plain, 'el programa con textura lleva USE_MAP: es otro');
  assert.equal(withMap.map, tex);
  assert.equal(plain.map, null, 'la variante sin textura no se toca');
  assert.equal(shadowDepthMaterialFor(o, new THREE.MeshToonMaterial({ map: new THREE.Texture() }), shared), withMap, 'una por lado y canal, no por textura');
  // Con recorte sigue siendo un material propio
  const cut = shadowDepthMaterialFor(o, new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5 }), shared);
  assert.notEqual(cut, withMap);
  assert.equal(cut.alphaTest, 0.5);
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

test('grupos de calentamiento: dibujados una vez para este destino, no se vuelven a encolar al empezar cada partida', () => {
  const r = fakeRenderer();
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.visible = false;
  group.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  scene.add(group);
  const empty = new THREE.Group();
  const world = { lootGroup: empty, wildlifeGroup: empty, terrainGroup: empty, structuresGroup: empty, foliageTiles: [] };
  let target = null;
  const warm = createGpuWarmUp({ renderer: r, scene, camera: new THREE.PerspectiveCamera(), localPlayer: {}, world, getSceneTarget: () => target, warmGroups: () => [group] });
  warm.queueMapWarmUp();
  assert.equal(warm.remaining(), 1);
  warm.beginWarmBatch();
  warm.endWarmBatch();
  // Otra partida con el mismo destino (lienzo o textura del reescalado) y las mismas sombras: nada que dibujar
  warm.queueMapWarmUp();
  assert.equal(warm.remaining(), 0, 'ya dibujado para este destino');
  // Cambia el destino (otra variante de cada programa): se vuelve a dibujar
  target = new THREE.WebGLRenderTarget(4, 4);
  warm.queueMapWarmUp();
  assert.equal(warm.remaining(), 1, 'otro destino, otra variante');
  // Marcado a mano (dibujado aparte, drawIsolated): tampoco
  warm.beginWarmBatch();
  warm.endWarmBatch();
  r.shadowMap.enabled = false;
  warm.markWarmed(group);
  warm.queueMapWarmUp();
  assert.equal(warm.remaining(), 0);
});

test('drawIsolated: dibuja una copia de la pieza en una escena mínima (sus luces, la niebla), en 1 píxel del destino real', () => {
  const calls = [];
  let target = null;
  const vp = new THREE.Vector4(0, 0, 100, 50);
  const r = {
    ...fakeRenderer(),
    shadowMap: { enabled: true, autoUpdate: true, needsUpdate: true },
    autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget: (t) => { target = t; },
    getViewport: (v) => v.copy(vp),
    setViewport: (x, y, w, h) => { if (x?.isVector4) vp.copy(x); else vp.set(x, y, w, h); },
    getScissor: (v) => v.set(0, 0, 100, 50),
    setScissor: () => {},
    getScissorTest: () => false,
    setScissorTest: () => {},
    render(sc, cam) {
      const all = [];
      sc.traverse((o) => { if (o !== sc) all.push(o); });
      calls.push({ sc, all, target, vp: vp.toArray(), shadows: this.shadowMap.autoUpdate || this.shadowMap.needsUpdate, autoClear: this.autoClear, cam });
    }
  };
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xffffff, 0.01);
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  const hemi = new THREE.HemisphereLight();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(sun, hemi, wall);
  // La pieza: fuera de la escena (avatares de muestra sueltos), con su posición de mundo
  const holder = new THREE.Group();
  holder.position.set(0, -4000, 0);
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial());
  holder.add(body);
  holder.updateMatrixWorld(true);
  const sceneTarget = new THREE.WebGLRenderTarget(8, 8);
  const camera = new THREE.PerspectiveCamera();
  const empty = new THREE.Group();
  const world = { lootGroup: empty, wildlifeGroup: empty, terrainGroup: empty, structuresGroup: empty, foliageTiles: [] };
  const warm = createGpuWarmUp({ renderer: r, scene, camera, localPlayer: {}, world, getSceneTarget: () => sceneTarget });
  const lights = warm.sceneLights();
  assert.deepEqual(lights, [sun, hemi]);
  warm.drawIsolated(body, lights);
  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.notEqual(c.sc, scene, 'no la escena entera (recorrer todo el mapa por pieza)');
  assert.equal(c.sc.fog, scene.fog, 'misma niebla: mismo programa');
  const meshes = c.all.filter((o) => o.isMesh);
  assert.equal(meshes.length, 1);
  assert.equal(meshes[0].material, body.material, 'la misma geometría y material');
  assert.equal(meshes[0].geometry, body.geometry);
  assert.ok(meshes[0].matrixWorld.equals(body.matrixWorld), 'en su sitio');
  assert.deepEqual(c.all.filter((o) => o.isLight).map((l) => l.type).sort(), ['DirectionalLight', 'HemisphereLight'], 'las mismas luces');
  assert.equal(c.all.find((o) => o.isDirectionalLight).castShadow, true);
  assert.equal(c.target, sceneTarget, 'hacia el destino de la escena (misma variante que en partida)');
  assert.deepEqual(c.vp.slice(2), [1, 1]);
  assert.equal(c.shadows, false, 'sin rehacer el mapa de sombras');
  assert.equal(c.autoClear, false);
  // Todo restaurado; la pieza y las luces de verdad, en su sitio
  assert.equal(body.parent, holder);
  assert.equal(sun.parent, scene);
  assert.equal(target, null);
  assert.deepEqual(vp.toArray(), [0, 0, 100, 50]);
  assert.ok(r.shadowMap.autoUpdate && r.shadowMap.needsUpdate && r.autoClear);
  // Con piel: una copia con piel atada al mismo esqueleto
  const bone = new THREE.Bone();
  const skinGeo = new THREE.BoxGeometry();
  skinGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(skinGeo.attributes.position.count * 4), 4));
  skinGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(skinGeo.attributes.position.count * 4).fill(0.25), 4));
  const skinned = new THREE.SkinnedMesh(skinGeo, new THREE.MeshToonMaterial());
  skinned.add(bone);
  skinned.bind(new THREE.Skeleton([bone]));
  warm.drawIsolated(skinned, lights);
  const sk = calls[1].all.find((o) => o.isMesh);
  assert.ok(sk.isSkinnedMesh && sk.skeleton === skinned.skeleton);
});

test('queueMapWarmUp: las aeronaves (y sus pilotos) se dibujan pieza a pieza una vez por destino', () => {
  const r = fakeRenderer();
  const scene = new THREE.Scene();
  const plane = new THREE.Group();
  plane.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  scene.add(plane);
  const empty = new THREE.Group();
  const world = { lootGroup: empty, wildlifeGroup: empty, terrainGroup: empty, structuresGroup: empty, foliageTiles: [], aircraftRigs: { ac130: { group: plane } } };
  const warm = createGpuWarmUp({ renderer: r, scene, camera: new THREE.PerspectiveCamera(), localPlayer: {}, world });
  warm.queueMapWarmUp();
  assert.equal(warm.remaining(), 3, 'sus dos piezas y la marca de hecho');
  warm.beginWarmBatch();
  warm.endWarmBatch();
  warm.queueMapWarmUp();
  assert.equal(warm.remaining(), 0, 'la siguiente partida, con el mismo destino, ya no');
});

test('aeronaves: se dan por calentadas al dibujarlas, no al encolarlas (una cola nueva antes de vaciarse no las pierde)', () => {
  const r = fakeRenderer();
  const scene = new THREE.Scene();
  const plane = new THREE.Group();
  for (let i = 0; i < 3; i++) plane.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  scene.add(plane);
  const empty = new THREE.Group();
  const world = { lootGroup: empty, wildlifeGroup: empty, terrainGroup: empty, structuresGroup: empty, foliageTiles: [], aircraftRigs: { ac130: { group: plane } } };
  const warm = createGpuWarmUp({ renderer: r, scene, camera: new THREE.PerspectiveCamera(), localPlayer: {}, world });
  warm.queueMapWarmUp();
  assert.ok(warm.remaining() >= 3);
  // Otra cola (mapa nuevo en la sala, o empieza la partida) antes de dibujar nada: las aeronaves siguen pendientes
  warm.queueMapWarmUp();
  assert.ok(warm.remaining() >= 3, 'aún sin dibujar: se vuelven a encolar');
  while (warm.remaining() > 0) {
    warm.beginWarmBatch();
    warm.endWarmBatch();
  }
  warm.queueMapWarmUp();
  assert.equal(warm.remaining(), 0, 'dibujadas todas: ya no');
  // El grupo de la aeronave de verdad no lleva marca que haga que warmUpGpu lo salte
  assert.equal(plane.userData.warmKey, undefined);
});
