// test/rocketLoad.test.js
// Cohete del RPG-7 en primera persona (client/js/player/rocketLoad.js): se ve montado en la boca mientras queda uno, el
// tubo queda vacío en el fotograma del disparo, y en la recarga (al ritmo de WEAPONS.rocket_launcher.reloadMs) la mano
// coge uno nuevo y lo mete por delante: nunca dos a la vez ni uno que aparezca y desaparezca.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rocketShown, createRocketShown, rocketReloadProgress } from '../client/js/player/rocketLoad.js';
import { ROCKET_RELOAD, sampleRocketReload, createRocketSample } from '../client/js/player/fpArmsClips.js';
import { WEAPONS } from '../shared/config.js';

const s = () => createRocketShown();

test('sin recargar: montado si queda cohete; vacío tras disparar (mismo fotograma: magAmmo ya es 0)', () => {
  assert.deepEqual(rocketShown(1, -1, s()), { mounted: true, hand: false });
  assert.deepEqual(rocketShown(0, -1, s()), { mounted: false, hand: false });
  // Sin dato del cargador (arnés, otro arma): como cargado
  assert.deepEqual(rocketShown(null, -1, s()), { mounted: true, hand: false });
});

test('recarga: vacío → en la mano (desde que la coge) → montado (desde que entra por la boca), sin volver atrás', () => {
  const order = [];
  for (let i = 0; i <= 1000; i++) {
    const p = i / 1000;
    const r = rocketShown(0, p, s());
    assert.ok(!(r.mounted && r.hand), `dos cohetes en p=${p}`);
    const st = r.mounted ? 'mounted' : r.hand ? 'hand' : 'none';
    if (order.at(-1) !== st) order.push(st);
  }
  assert.deepEqual(order, ['none', 'hand', 'mounted']);
  // Coincide con la mano de sampleRocketReload (la pieza en la mano sigue a la mano)
  const rs = createRocketSample();
  const sup = { x: 0, y: -0.06, z: 0.18 };
  const seat = { x: 0, y: 0, z: 0.35 };
  for (const p of [0.1, ROCKET_RELOAD.down - 0.03, 0.45, ROCKET_RELOAD.insert - 0.01, ROCKET_RELOAD.insert, 0.9]) {
    const r = rocketShown(0, p, s());
    const st = sampleRocketReload(p, sup, seat, rs).rocket;
    assert.equal(r.mounted, st === 'mounted', `p=${p}`);
    assert.equal(r.hand, st === 'hand', `p=${p}`);
  }
});

test('recarga con un cohete ya montado (no debería pasar): se ve el montado, nunca otro en la mano', () => {
  for (const p of [0, 0.4, 0.8]) assert.deepEqual(rocketShown(1, p, s()), { mounted: true, hand: false });
});

test('la recarga en pantalla dura lo que la del servidor (WEAPONS.rocket_launcher.reloadMs)', () => {
  const ms = WEAPONS.rocket_launcher.reloadMs;
  assert.equal(rocketReloadProgress(0, ms), 0);
  assert.equal(rocketReloadProgress(ms / 2, ms), 0.5);
  assert.equal(rocketReloadProgress(ms * 2, ms), 1);
  assert.equal(rocketReloadProgress(-5, ms), 0);
  // Inserción a 0.74 de 2.6 s ≈ 1.9 s
  assert.ok(Math.abs(ROCKET_RELOAD.insert * ms - 1924) < 1);
});
