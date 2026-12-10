// Regalos instanciados (client/js/world/giftBatch.js y su uso en loot.js): una llamada por modelo y versión, versión
// simplificada lejos, nada más allá de la distancia del botín; abrir pasa al modelo abierto sin brillo; quitar y vaciar
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';
import { GiftBatcher, GIFT_NEAR_DISTANCE } from '../client/js/world/giftBatch.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
globalThis.document ??= /** @type {any} */ ({
  createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, fillStyle: '' }) })
});
const { lootMethods } = await import('../client/js/world/loot.js');

const mat = new THREE.MeshToonMaterial({ vertexColors: true });
const part = (tris) => ({ geometry: new THREE.BoxGeometry(0.8, 1, 0.8, tris, 1, 1), material: mat });
const templates = new Map();
for (const n of [1, 2]) {
  templates.set(`regalo_${n}`, { near: [part(8)], far: [part(1)] });
  templates.set(`regalo_${n}_abierto`, { near: [part(6)], far: [part(1)] });
}
const templateOf = (k) => templates.get(k) ?? null;
const glow = { geometry: new THREE.PlaneGeometry(1.7, 1.7), material: new THREE.MeshBasicMaterial({ transparent: true }) };

const countOf = (b, id) => (b.batches.get(id)?.visible ? b.batches.get(id).count : 0);

test('cada modelo y versión en una llamada; lejos la simplificada; más allá de la distancia, nada', () => {
  const parent = new THREE.Group();
  const b = new GiftBatcher(parent, templateOf, glow);
  b.add('a', 'regalo_1', false, 5, 0, 0, 0.5);
  b.add('b', 'regalo_1', false, -8, 0, 3, 1);
  b.add('c', 'regalo_1', false, 40, 0, 0, 0);
  b.add('d', 'regalo_2', false, 0, 0, 60, 0);
  b.add('e', 'regalo_2', false, 0, 0, 200, 0);
  assert.equal(b.update(0.016, { x: 0, z: 0 }, 90), true);
  assert.equal(countOf(b, 'regalo_1|0|0'), 2);
  assert.equal(countOf(b, 'regalo_1|1|0'), 1);
  assert.equal(countOf(b, 'regalo_2|1|0'), 1);
  assert.equal(countOf(b, 'regalo_2|0|0'), 0);
  assert.equal(b.glowMesh.count, 4, 'brillo de los 4 que se ven');
  assert.equal(b.drawCalls, 4, '5 regalos en 4 llamadas (3 lotes + brillos)');
  // Matriz de instancia = posición y giro del regalo
  const m = new THREE.Matrix4();
  b.batches.get('regalo_1|0|0').getMatrixAt(0, m);
  const p = new THREE.Vector3(); const q = new THREE.Quaternion(); const s = new THREE.Vector3();
  m.decompose(p, q, s);
  assert.deepEqual([p.x, p.y, p.z], [5, 0, 0]);
  assert.ok(Math.abs(new THREE.Euler().setFromQuaternion(q).y - 0.5) < 1e-6);
  // Esfera de recorte al día (frustum de todo el lote)
  assert.ok(b.batches.get('regalo_1|0|0').boundingSphere.containsPoint(new THREE.Vector3(-8, 0.5, 3)));
});

test('histéresis entre versiones y en la distancia; sin moverse no se rehace en cada fotograma', () => {
  const b = new GiftBatcher(new THREE.Group(), templateOf, glow);
  b.add('a', 'regalo_1', false, GIFT_NEAR_DISTANCE - 1, 0, 0, 0);
  b.update(0.016, { x: 0, z: 0 }, 90);
  assert.equal(countOf(b, 'regalo_1|0|0'), 1);
  b.update(0.016, { x: -2.5, z: 0 }, 90); // a 26.5 m: sigue la completa (margen)
  assert.equal(countOf(b, 'regalo_1|0|0'), 1);
  b.update(0.016, { x: -6, z: 0 }, 90);
  assert.equal(countOf(b, 'regalo_1|1|0'), 1, 'pasa a la lejana');
  assert.equal(b.update(0.016, { x: -6, z: 0 }, 90), false, 'quieto: no se rehace');
  assert.equal(b.update(0.3, { x: -6, z: 0 }, 90), true, 'a los 0.25 s sí');
  // Con el alivio la distancia baja y deja de dibujarse
  b.update(0.016, { x: -6, z: 0 }, 20);
  assert.equal(b.drawCalls, 0);
});

test('abrir: pasa al modelo abierto y sin brillo; quitar y vaciar', () => {
  const b = new GiftBatcher(new THREE.Group(), templateOf, glow);
  b.add('a', 'regalo_2', false, 1, 0, 1, 0);
  b.update(0.016, { x: 0, z: 0 }, 90);
  b.setOpened('a', true);
  b.update(0.016, { x: 0, z: 0 }, 90);
  assert.equal(countOf(b, 'regalo_2|0|0'), 0);
  assert.equal(countOf(b, 'regalo_2_abierto|0|0'), 1);
  assert.equal(b.glowMesh.visible, false);
  b.remove('a');
  b.update(0.016, { x: 0, z: 0 }, 90);
  assert.equal(b.drawCalls, 0);
  for (let i = 0; i < 40; i++) b.add(`g${i}`, 'regalo_1', false, i, 0, 0, 0);
  b.update(0.016, { x: 0, z: 0 }, 90);
  assert.equal(countOf(b, 'regalo_1|0|0') + countOf(b, 'regalo_1|1|0'), 40, 'el lote crece');
  b.clear();
  b.update(0.016, { x: 0, z: 0 }, 90);
  assert.equal(b.drawCalls, 0);
});

test('los lotes existen (vacíos) desde el primer regalo: el calentado de la GPU compila sus programas', () => {
  const parent = new THREE.Group();
  const b = new GiftBatcher(parent, templateOf, glow);
  b.add('a', 'regalo_1', false, 500, 0, 0, 0);
  const inst = parent.children.filter((o) => o.isInstancedMesh);
  assert.equal(inst.length, 5, 'cerrado y abierto, cerca y lejos, y el brillo');
});

test('loot.js: los regalos van al lote; abrir y recoger lo que sale siguen funcionando', () => {
  const w = Object.assign(Object.create(null), lootMethods);
  w.lootGroup = new THREE.Group();
  w.lootMeshes = new Map();
  w.lootItemsData = new Map();
  w.sharedGeometries = new Set();
  w.sharedMaterials = new Set();
  w.mapData = null;
  w.disposeObjectTree = () => {};
  w.giftTemplateOf = templateOf;
  w.addLootItems([{ id: 'g', type: 'gift', model: 0, x: 3, y: 0, z: 0, rotY: 0.2 }]);
  const root = w.lootMeshes.get('g');
  assert.ok(root.userData.giftBatched);
  let meshes = 0;
  root.traverse((o) => { if (o.isMesh) meshes++; });
  assert.equal(meshes, 0, 'sin mallas propias');
  w.updateLootVisibility(0.016, { x: 0, z: 0 });
  assert.equal(w.giftBatcher.drawCalls, 2);
  // Se abre: modelo abierto; lo que sale salta desde el regalo
  w.openGiftVisual('g');
  w.addLootItems([{ id: 'x', type: 'ammo', x: 4, y: 0, z: 1, fromGift: 'g' }]);
  assert.ok(w._lootShared().hops.has('x'));
  w.updateLootVisibility(0.016, { x: 0, z: 0 });
  assert.equal(countOf(w.giftBatcher, 'regalo_1_abierto|0|0'), 1);
  w.removeLootItem('g');
  w.updateLootVisibility(0.016, { x: 0, z: 0 });
  assert.equal(countOf(w.giftBatcher, 'regalo_1_abierto|0|0'), 0);
  assert.equal(w.lootMeshes.has('x'), true);
});

test('los regalos lejanos también proyectan sombra (no aparece de golpe a 25 m)', () => {
  const b = new GiftBatcher(new THREE.Group(), templateOf, glow);
  b.add('a', 'regalo_1', false, 40, 0, 0, 0);
  b.update(0.016, { x: 0, z: 0 }, 90);
  assert.equal(b.batches.get('regalo_1|1|0').castShadow, true);
});
