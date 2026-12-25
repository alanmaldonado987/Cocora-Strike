import test from 'node:test';
import assert from 'node:assert/strict';
import { createFernGeo, tintFerns } from '../client/js/world/fern.js';

const tris = (g) => g.attributes.position.count / 3;

test('helecho: la versión lejana pesa una fracción de la de cerca y ocupa casi lo mismo', () => {
  const near = createFernGeo();
  const far = createFernGeo({ simple: true });
  assert.ok(tris(near) <= 1000, `de cerca: ${tris(near)}`);
  assert.ok(tris(far) <= 320, `de lejos: ${tris(far)}`);
  for (const g of [near, far]) {
    for (const v of g.attributes.position.array) assert.ok(Number.isFinite(v));
    assert.ok(g.boundingBox.min.y > -0.35 && g.boundingBox.max.y > 0.6 && g.boundingBox.max.y < 1.1);
  }
  assert.ok(Math.abs(near.boundingBox.max.y - far.boundingBox.max.y) < 0.2);
});

test('helecho: las hojas se abren en círculo, no hacia un solo lado', () => {
  const p = createFernGeo().attributes.position;
  const sides = new Set();
  for (let i = 0; i < p.count; i++) {
    if (Math.hypot(p.getX(i), p.getZ(i)) > 0.8) sides.add(Math.floor((Math.atan2(p.getX(i), p.getZ(i)) + Math.PI) / (Math.PI / 2)) % 4);
  }
  assert.equal(sides.size, 4);
});

test('helecho: el tono de cada planta es fijo y no toca la lista del mapa', () => {
  const list = Array.from({ length: 40 }, (_, i) => ({ x: i * 3.7 - 60, y: 0, z: i * -5.1 + 20, scale: 1, rotY: 0 }));
  const a = tintFerns(list);
  assert.deepEqual(a, tintFerns(list));
  assert.ok(new Set(a.map((f) => f.colorHex)).size >= 3);
  assert.ok(list.every((f) => !('colorHex' in f)));
});
