// test/javelin.test.js
// Javelin: no dispara sin blanco fijado (ni demasiado cerca, ni sin línea de visión); con blanco, el misil sube y
// cae desde arriba sobre el punto, y si se fijó a un jugador lo persigue.

import { test } from 'node:test';
import assert from 'node:assert/strict';

test('javelin: el fijado tarda ~1.4 s con el blanco en el centro y se pierde al soltar la mira', async () => {
  const { createJavelinLock, stepJavelinLock, JAVELIN_LOCK } = await import('../shared/javelinLock.js');
  const st = createJavelinLock();
  const cand = { x: 10, y: 0, z: 50, lockId: null };
  for (let t = 0; t < JAVELIN_LOCK.lockSec - 0.1; t += 0.05) stepJavelinLock(st, 0.05, true, cand);
  assert.equal(st.locked, false);
  for (let i = 0; i < 3; i++) stepJavelinLock(st, 0.05, true, cand);
  assert.equal(st.locked, true);
  for (let i = 0; i < 4; i++) stepJavelinLock(st, 0.05, true, { ...cand, x: cand.x + 1 });
  assert.equal(st.locked, true, 'pequeños temblores no lo pierden');
  assert.equal(st.target.x, 10, 'el punto fijado no sigue a la mira');
  // Mirar a otro sitio más del margen: se pierde
  for (let i = 0; i < 8; i++) stepJavelinLock(st, 0.05, true, { x: 80, y: 0, z: 50, lockId: null });
  assert.equal(st.locked, false);
  stepJavelinLock(st, 0.05, false, cand);
  assert.equal(st.progress, 0);
  assert.equal(st.target, null);
});
