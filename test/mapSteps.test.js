// Generación del mapa por pasos (el cliente cede el hilo entre pasos): mismo mapa que de corrido
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap, generateCocoraMapSteps, DEFAULT_MAP_SEED } from '../shared/mapData.js';

test('mapa por pasos: resultado idéntico al de corrido y repartido en muchos pasos', () => {
  const seed = DEFAULT_MAP_SEED + 41;
  const it = generateCocoraMapSteps(seed);
  let steps = 0;
  let r = it.next();
  while (!r.done) {
    steps++;
    r = it.next();
  }
  const a = r.value;
  const b = generateCocoraMap(seed);
  assert.ok(steps > 100, `se reparte en ${steps} pasos`);
  assert.equal(Buffer.compare(Buffer.from(a.heightGrid.buffer), Buffer.from(b.heightGrid.buffer)), 0, 'mismo terreno');
  assert.deepEqual(Array.from(a.surfaceGrid), Array.from(b.surfaceGrid));
  assert.equal(a.colliders.allColliders.length, b.colliders.allColliders.length);
  assert.deepEqual(a.lootSpawns, b.lootSpawns, 'mismo botín (mismo uso del generador aleatorio)');
  assert.deepEqual(a.buildings.map((x) => [x.x, x.z, x.floorY]), b.buildings.map((x) => [x.x, x.z, x.floorY]));
});
