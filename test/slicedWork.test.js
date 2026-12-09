// test/slicedWork.test.js
// Trabajo largo repartido en tramos de tiempo (client/js/core/slicedWork.js): el botín y la fauna al empezar la partida
// se crean en varios fotogramas en lugar de congelar uno (~0.6 s en la Iris Xe, tarea 14b).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSliced } from '../client/js/core/slicedWork.js';

test('runSliced: todos los elementos en orden, cediendo cuando el tramo pasa del presupuesto', async () => {
  let now = 0;
  const clock = () => now;
  let yields = 0;
  const done = [];
  const ok = await runSliced([1, 2, 3, 4, 5, 6], (x) => { done.push(x); now += 4; }, { budgetMs: 7, now: clock, yieldFn: async () => { yields++; } });
  assert.equal(ok, true);
  assert.deepEqual(done, [1, 2, 3, 4, 5, 6]);
  assert.equal(yields, 3, 'cada dos elementos (8 ms > 7 ms)');
});

test('runSliced: se puede cancelar (otra partida empezó) y saltar elementos que ya no hacen falta', async () => {
  const done = [];
  let cancel = false;
  const ok = await runSliced([1, 2, 3, 4], (x) => { done.push(x); if (x === 2) cancel = true; }, {
    budgetMs: 0, now: () => 0, yieldFn: async () => {}, cancelled: () => cancel
  });
  assert.equal(ok, false);
  assert.deepEqual(done, [1, 2]);
  const kept = [];
  await runSliced([1, 2, 3], (x) => kept.push(x), { skip: (x) => x === 2, yieldFn: async () => {} });
  assert.deepEqual(kept, [1, 3]);
  assert.equal(await runSliced([], () => {}, {}), true);
});
