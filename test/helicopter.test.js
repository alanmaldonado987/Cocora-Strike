// test/helicopter.test.js
// Helicóptero AH-6: tipo, asientos con su arco de tiro y helipuertos despejados en cualquier semilla.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLE_TYPES, VEHICLE_SPAWNS, seatCanShoot } from '../shared/vehicles.js';

const H = () => VEHICLE_TYPES.helicopter;

test('helicóptero: 4 plazas; solo el piloto no dispara; arcos de las bancas', () => {
  const t = H();
  assert.ok(t, 'existe el tipo');
  assert.equal(t.seats.length, 4);
  assert.equal(t.maxHp, 1200);
  assert.equal(t.bulletMult, 1);
  assert.equal(t.explosiveMult, 2);
  // Cabina blindada (puertas abiertas: ventanas) para piloto y copiloto; las bancas van fuera, expuestas
  assert.ok(t.hull.length >= 2 && t.hull[0].glass === true, 'cabina con ventanas');
  assert.deepEqual(t.seats.map((s) => Boolean(s.cabin)), [true, true, false, false]);
  assert.equal(t.flight.maxSpeed, 38);
  assert.equal(t.flight.ceiling, 110);
  // Rumbo 0: la banca izquierda (asiento 2) mira a +X; puede apuntar muy abajo
  const left = Math.atan2(1, 0);
  const right = Math.atan2(-1, 0);
  assert.equal(seatCanShoot(t, 2, 0, left, -1.0), true, 'banca: muy abajo');
  assert.equal(seatCanShoot(t, 2, 0, left, -1.2), false);
  assert.equal(seatCanShoot(t, 2, 0, left, 0.6), false, 'banca: muy arriba');
  assert.equal(seatCanShoot(t, 3, 0, right, -0.8), true);
  assert.equal(seatCanShoot(t, 3, 0, left, 0), false, 'banca derecha no dispara a la izquierda');
  assert.equal(seatCanShoot(t, 1, 0, left, -0.9), true, 'copiloto (a la izquierda; el piloto va a la derecha)');
  assert.equal(seatCanShoot(t, 1, 0, left, 0.6), false);
  assert.equal(seatCanShoot(t, 0, 0, left, 0), false, 'piloto nunca');
  assert.ok(Math.abs(Math.abs(t.seats[2].facing) - Math.PI / 2) < 1e-9, 'en la banca se mira hacia fuera');
  assert.equal(t.seats[0].facing ?? 0, 0);
  assert.equal(VEHICLE_SPAWNS.filter((s) => s.type === 'helicopter').length, 2);
});
