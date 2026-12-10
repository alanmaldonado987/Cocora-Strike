// Puentes de madera fundidos por material (eventModels.js + modelMerge.js) y partidos en sus tramos destructibles
// (bridges.js): cada tramo queda en una malla por material, con los mismos triángulos, y al caer se esconde entero
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';
import { mergeByMaterial, dedupeMaterials, countMeshes } from '../client/js/world/modelMerge.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { bridgeMethods } = await import('../client/js/world/bridges.js');
const { BRIDGE_SECTIONS, bridgeSectionOfX } = await import('../shared/map/bridges.js');

const LEN = 24;

/** Puente de prueba: 24 tablones con un material cada uno (copias idénticas, como el v1), 2 sogas y 2 postes. */
function sampleBridge() {
  const root = new THREE.Group();
  const scene = new THREE.Group();
  scene.scale.setScalar(2);
  root.add(scene);
  const wood = new THREE.MeshStandardMaterial({ name: 'mat_Tablon', color: 0x8b5a2b });
  for (let i = 0; i < 24; i++) {
    const m = wood.clone();
    m.name = `mat_Tablon_${i}`;
    m.color.offsetHSL(0, 0, (i % 5) * 0.02); // un tono por pieza, como el v1
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 1.5), m);
    plank.position.set(-LEN / 4 + 0.25 + i * 0.5, 0, 0);
    scene.add(plank);
  }
  const rope = new THREE.MeshStandardMaterial({ name: 'mat_Soga', color: 0xccbb88 });
  for (const z of [-0.7, 0.7]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(LEN / 2, 0.03, 0.03, 24, 1, 1), rope.clone());
    r.position.set(0, 0.5, z);
    scene.add(r);
  }
  const post = new THREE.MeshStandardMaterial({ name: 'mat_Poste', color: 0x553311 });
  for (const x of [-LEN / 4, LEN / 4]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2, 0.2), post);
    p.position.set(x, 0.5, 0.8);
    scene.add(p);
  }
  return root;
}

function fakeWorld() {
  const w = Object.assign(Object.create(null), bridgeMethods);
  w.mapData = { bridges: [{ x: 0, sectionLen: LEN, broken: new Array(BRIDGE_SECTIONS).fill(false) }], colliders: { allColliders: [] } };
  w.planks = [];
  w.spawnDebrisPiece = (geo, mat, pos) => w.planks.push({ mat, pos: pos.clone() });
  return w;
}

const triCount = (root) => {
  let n = 0;
  root.traverse((o) => { if (o.isMesh && o.visible) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  return n;
};

test('puente fundido: una malla por material y tramo, los mismos triángulos, cada uno en su tramo', () => {
  const original = sampleBridge();
  const merged = sampleBridge();
  assert.equal(countMeshes(merged), 28);
  assert.ok(dedupeMaterials(merged) > 3, 'los tonos de cada tablón no se unen por copia');
  mergeByMaterial(merged, { minMeshes: 1, colorToVertex: true });
  assert.equal(countMeshes(merged), 1, 'tablones, sogas y postes solo cambian de color: una malla');
  const wo = fakeWorld();
  const wm = fakeWorld();
  wo.setupBridgeSections(original, 0);
  wm.setupBridgeSections(merged, 0);
  assert.equal(triCount(merged), triCount(original), 'mismos triángulos');
  for (let k = 0; k < BRIDGE_SECTIONS; k++) {
    const meshes = wm.bridgeSections[0][k];
    assert.ok(meshes.length >= 1 && meshes.length <= 3, `tramo ${k}: ${meshes.length} mallas (antes ${wo.bridgeSections[0][k].length})`);
    // Cada triángulo del tramo tiene su centro en el tramo
    const a = new THREE.Vector3(); const b = new THREE.Vector3(); const c = new THREE.Vector3();
    for (const m of meshes) {
      const idx = m.geometry.index; const pos = m.geometry.attributes.position;
      for (let t = 0; t < idx.count; t += 3) {
        a.fromBufferAttribute(pos, idx.getX(t)).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(pos, idx.getX(t + 1)).applyMatrix4(m.matrixWorld);
        c.fromBufferAttribute(pos, idx.getX(t + 2)).applyMatrix4(m.matrixWorld);
        assert.equal(bridgeSectionOfX(0, LEN, (a.x + b.x + c.x) / 3), k);
      }
    }
  }
});

test('puente fundido: al caer un tramo se esconde entero, caen tablones y al sincronizar vuelve', () => {
  const merged = sampleBridge();
  dedupeMaterials(merged);
  mergeByMaterial(merged, { minMeshes: 1, colorToVertex: true });
  const w = fakeWorld();
  w.setupBridgeSections(merged, 0);
  w.applyBridgeDamage({ bridge: 0, sections: [1], x: 0, y: 0, z: 0 });
  for (let k = 0; k < BRIDGE_SECTIONS; k++) {
    for (const m of w.bridgeSections[0][k]) assert.equal(m.visible, k !== 1, `tramo ${k}`);
  }
  assert.equal(w.mapData.bridges[0].broken[1], true);
  assert.ok(w.planks.length >= 4, `caen tablones (${w.planks.length})`);
  for (const { mat, pos } of w.planks) {
    assert.equal(bridgeSectionOfX(0, LEN, pos.x), 1, `tablón en x=${pos.x.toFixed(2)}, fuera del tramo caído`);
    assert.equal(mat.vertexColors, false, 'la caja del tablón no tiene color por vértice');
  }
  const deck = w.bridgeSections[0][1].find((m) => m.material.vertexColors);
  assert.ok(deck, 'el tramo lleva el color por vértice');
  assert.ok(deck.geometry.boundingBox.max.x - deck.geometry.boundingBox.min.x < LEN / 4 + 0.6, 'caja del tramo, no del puente');
  w.syncBridgeDamage([]);
  for (const meshes of w.bridgeSections[0]) for (const m of meshes) assert.equal(m.visible, true);
  w.syncBridgeDamage([[0, [0, 3]]]);
  assert.deepEqual(w.mapData.bridges[0].broken, [true, false, false, true]);
});
