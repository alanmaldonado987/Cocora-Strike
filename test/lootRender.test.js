// Botín en el suelo: matrices fijas (no se recalculan en cada fotograma), sin sombra del botín pequeño y visibilidad por
// distancia con histéresis reevaluada a ratos (client/js/world/loot.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
// Lienzo mínimo para la textura del brillo del suelo (lootGlowTexture)
globalThis.document ??= /** @type {any} */ ({
  createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, fillStyle: '' }) })
});
const { lootMethods, LOOT_VISIBLE_DISTANCE, LOOT_VISIBLE_HYSTERESIS } = await import('../client/js/world/loot.js');

function fakeWorld() {
  const w = Object.assign(Object.create(null), lootMethods);
  w.lootGroup = new THREE.Group();
  w.lootMeshes = new Map();
  w.lootItemsData = new Map();
  w.sharedGeometries = new Set();
  w.sharedMaterials = new Set();
  w.mapData = null;
  w.disposeObjectTree = () => {};
  return w;
}

const allFrozen = (root) => {
  let ok = true;
  root.traverse((o) => { if (o.matrixAutoUpdate) ok = false; });
  return ok;
};

test('el botín nace con las matrices fijas y al día; el pequeño no proyecta sombra', () => {
  const w = fakeWorld();
  w.addLootItems([
    { id: 'm', type: 'ammo', x: 3, y: 1, z: 4 },
    { id: 'v', type: 'armor', x: -2, y: 0, z: 1 },
    { id: 'g', type: 'gift', model: 0, x: 10, y: 0, z: 0 }
  ]);
  for (const root of w.lootMeshes.values()) {
    assert.ok(allFrozen(root), 'matrixAutoUpdate = false en todo el objeto');
    assert.deepEqual(root.matrixWorld.elements.slice(12, 15), [root.position.x, root.position.y, root.position.z]);
  }
  w.lootMeshes.get('m').traverse((o) => { if (o.isMesh) assert.equal(o.castShadow, false); });
});

test('regalo abierto: el modelo nuevo también queda fijo; lo que sale salta y actualiza su matriz', () => {
  const w = fakeWorld();
  w.addLootItems([{ id: 'g', type: 'gift', model: 1, x: 0, y: 0, z: 0 }]);
  w.openGiftVisual('g');
  assert.ok(allFrozen(w.lootMeshes.get('g')));
  w.addLootItems([{ id: 'a', type: 'ammo', x: 2, y: 0, z: 0, fromGift: 'g' }]);
  const root = w.lootMeshes.get('a');
  const hop = w._lootShared().hops.get('a');
  assert.ok(hop, 'salta desde el regalo');
  hop.t0 = performance.now() - 300; // a media parábola
  w._updateLootHops();
  root.updateMatrixWorld();
  assert.ok(Math.abs(root.matrixWorld.elements[13] - root.position.y) < 1e-9, 'la matriz sigue a la posición');
  assert.ok(root.position.y > 0.6, 'en el aire');
  hop.t0 = performance.now() - 5000;
  w._updateLootHops();
  root.updateMatrixWorld();
  assert.ok(Math.abs(root.matrixWorld.elements[12] - 2) < 1e-9 && Math.abs(root.matrixWorld.elements[13]) < 1e-9, 'llega a su sitio');
});

test('visibilidad por distancia con histéresis y reevaluada a ratos', () => {
  const w = fakeWorld();
  w.addLootItems([{ id: 'a', type: 'ammo', x: LOOT_VISIBLE_DISTANCE - 1, y: 0, z: 0 }, { id: 'b', type: 'ammo', x: 300, y: 0, z: 0 }]);
  const a = w.lootMeshes.get('a');
  const b = w.lootMeshes.get('b');
  w.updateLootVisibility(0.016, { x: 0, z: 0 });
  assert.equal(a.visible, true);
  assert.equal(b.visible, false);
  // Se aleja 3 m: 'a' queda a D+2 (dentro del margen): sigue visible
  w.updateLootVisibility(0.016, { x: -3, z: 0 });
  assert.equal(a.visible, true);
  // Más allá del margen: se oculta
  w.updateLootVisibility(0.016, { x: -(LOOT_VISIBLE_HYSTERESIS + 2), z: 0 });
  assert.equal(a.visible, false);
  // Y para volver a verse tiene que entrar en la distancia (sin margen)
  w.updateLootVisibility(0.016, { x: -2.5, z: 0 });
  assert.equal(a.visible, false);
  w.updateLootVisibility(0.016, { x: 0.5, z: 0 });
  assert.equal(a.visible, true);
  // Quieto: no se recalcula en cada fotograma (solo cada 0.25 s)
  a.visible = false;
  w.updateLootVisibility(0.016, { x: 0.5, z: 0 });
  assert.equal(a.visible, false, 'sin reevaluar');
  w.updateLootVisibility(0.3, { x: 0.5, z: 0 });
  assert.equal(a.visible, true, 'reevaluado al pasar 0.25 s');
  // Con el alivio la distancia baja
  w.lootVisibleDistance = 45;
  w.updateLootVisibility(0.016, { x: 0.5, z: 0 });
  assert.equal(a.visible, false);
});
