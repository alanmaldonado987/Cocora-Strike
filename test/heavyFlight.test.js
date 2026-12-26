// test/heavyFlight.test.js
// Vuelo real de las armas pesadas (shared/heavyFlight.js, tarea 18):
//  - RPG-7: el cohete sale del tubo empujado por la carga de lanzamiento (lento), a unos metros enciende el motor y
//    acelera hasta su velocidad de crucero; la curva es continua y el servidor la sigue a cualquier paso.
//  - Javelin: lanzamiento suave (sale despacio, cae un poco sin motor) y después enciende y sube para atacar desde arriba.
//  - Mortero y tatuco: tiro de ángulo alto, más vertical cuanto más cerca (como una tabla de tiro): el tubo se eleva
//    distinto según la distancia y la granada sube más en los tiros cortos.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROCKET_FLIGHT, rocketDistanceAt, rocketSpeedAt, rocketPointAt, rocketLit } from '../shared/heavyFlight.js';

const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('RPG-7: sale lento del tubo, enciende el motor y acelera hasta crucero; la distancia es continua', () => {
  const P = ROCKET_FLIGHT.rocket;
  assert.ok(P.ejectSpeed < P.maxSpeed * 0.6, 'la carga de lanzamiento es mucho más lenta que el motor');
  assert.ok(close(rocketSpeedAt(P, 0), P.ejectSpeed));
  assert.ok(close(rocketSpeedAt(P, P.igniteS * 0.99), P.ejectSpeed), 'sin motor hasta encender');
  assert.ok(rocketSpeedAt(P, P.igniteS + 0.05) > P.ejectSpeed + 1, 'acelera al encender');
  assert.ok(close(rocketSpeedAt(P, 3), P.maxSpeed), 'crucero');
  // La ignición pasa a unos metros del tirador (no en la cara)
  const sIgn = rocketDistanceAt(P, P.igniteS);
  assert.ok(sIgn > 1.5 && sIgn < 6, `enciende a ${sIgn.toFixed(2)} m`);
  // Continua y la derivada es la velocidad
  let prev = 0;
  for (let t = 0.001; t < 3; t += 0.001) {
    const s = rocketDistanceAt(P, t);
    const v = (s - prev) / 0.001;
    assert.ok(Math.abs(v - rocketSpeedAt(P, t - 0.0005)) < 0.2, `t=${t.toFixed(3)} v=${v} vs ${rocketSpeedAt(P, t)}`);
    prev = s;
  }
  assert.equal(rocketLit(P, P.igniteS * 0.5), false);
  assert.equal(rocketLit(P, P.igniteS + 0.01), true);
});

test('RPG-7: el punto de la trayectoria sigue la mira más la caída de la gravedad', () => {
  const P = ROCKET_FLIGHT.rocket;
  const o = { x: 1, y: 2, z: 3 };
  const d = { x: 0, y: 0, z: -1 };
  const out = { x: 0, y: 0, z: 0 };
  rocketPointAt(o, d, P, 1.5, 1, out);
  assert.ok(close(out.z, 3 - rocketDistanceAt(P, 1)));
  assert.ok(close(out.y, 2 - 0.75));
  assert.ok(close(out.x, 1));
});
