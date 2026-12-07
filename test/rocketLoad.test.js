// test/rocketLoad.test.js
// Cohete del RPG-7 en primera persona (client/js/player/rocketLoad.js): se ve montado en la boca mientras queda uno, el
// tubo queda vacío en el fotograma del disparo, y en la recarga la fase de la mano (fpArmsClips.sampleRocketReload, al
// progreso de la recarga del servidor) dice cuál se ve: nunca dos a la vez ni uno que aparezca y desaparezca.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rocketShown, createRocketShown } from '../client/js/player/rocketLoad.js';
import { sampleRocketReload, createRocketSample } from '../client/js/player/fpArmsClips.js';

const s = () => createRocketShown();
const sup = { x: 0, y: -0.06, z: 0.18 };
const seat = { x: 0, y: 0, z: 0.35 };
const phaseAt = (p) => sampleRocketReload(p, sup, seat, createRocketSample()).rocket;

test('sin recargar: montado si queda cohete; vacío tras disparar (mismo fotograma: magAmmo ya es 0)', () => {
  assert.deepEqual(rocketShown(1, null, s()), { mounted: true, hand: false });
  assert.deepEqual(rocketShown(0, null, s()), { mounted: false, hand: false });
  // Sin dato del cargador (arnés, otro arma): como cargado
  assert.deepEqual(rocketShown(null, null, s()), { mounted: true, hand: false });
});

test('recarga: vacío → en la mano (desde que la coge) → montado (desde que entra por la boca), sin volver atrás', () => {
  const order = [];
  for (let i = 0; i <= 1000; i++) {
    const r = rocketShown(0, phaseAt(i / 1000), s());
    assert.ok(!(r.mounted && r.hand), `dos cohetes en p=${i / 1000}`);
    const st = r.mounted ? 'mounted' : r.hand ? 'hand' : 'none';
    if (order.at(-1) !== st) order.push(st);
  }
  assert.deepEqual(order, ['none', 'hand', 'mounted']);
});

test('recarga con un cohete ya montado (no debería pasar): se ve el montado, nunca otro en la mano', () => {
  for (const p of [0, 0.4, 0.8]) assert.deepEqual(rocketShown(1, phaseAt(p), s()), { mounted: true, hand: false });
});
