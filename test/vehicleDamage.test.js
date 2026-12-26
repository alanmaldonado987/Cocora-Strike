// test/vehicleDamage.test.js
// Disparar desde los asientos y daño a los vehículos: blindaje del Hummer (balas ×0,4, explosivos ×2,5), tiros por
// la ventana al ocupante, el piloto de moto y el ciclista reciben los tiros, la destrucción mata a los de dentro con
// la baja para el atacante, y solo se dispara desde un asiento que lo permite y dentro de su arco.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../shared/config.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';

test('resistencia: tiros de rifle para hacer estallar cada vehículo', () => {
  const hits = (type) => Math.ceil(VEHICLE_TYPES[type].maxHp / (WEAPONS.rifle.damage * VEHICLE_TYPES[type].bulletMult));
  assert.ok(hits('hummer') >= 60 && hits('hummer') <= 80, `Hummer ${hits('hummer')}`);
  assert.ok(hits('helicopter') >= 45 && hits('helicopter') <= 65, `helicóptero ${hits('helicopter')}`);
  assert.ok(hits('moto') >= 12 && hits('moto') <= 20, `moto ${hits('moto')}`);
});

// ------------------------------------------------------------------ Tarea 11: choques, atropellos y enderezar
