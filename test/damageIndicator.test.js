// test/damageIndicator.test.js
// Dirección del indicador de daño: 0 delante, +90° a la derecha, ±180° detrás (con la convención del controlador:
// yaw 0 mira a +Z y la derecha es -X).

import test from 'node:test';
import assert from 'node:assert/strict';
import { damageBearing } from '../client/js/ui/damageIndicator.js';

const deg = (r) => Math.round((r * 180) / Math.PI);

test('damageBearing: delante, derecha, izquierda y detrás del jugador', () => {
  // Mirando a +Z desde el origen
  assert.equal(deg(damageBearing(0, 0, 0, 1, 0, 10)), 0);
  assert.equal(deg(damageBearing(0, 0, 0, 1, -10, 0)), 90); // derecha = -X
  assert.equal(deg(damageBearing(0, 0, 0, 1, 10, 0)), -90);
  assert.equal(Math.abs(deg(damageBearing(0, 0, 0, 1, 0, -10))), 180);
  // Girado 90° (mirando a -X): lo que está en +Z queda a la izquierda
  assert.equal(deg(damageBearing(0, 0, -1, 0, 0, 10)), -90);
  // Desplazado: solo cuenta la posición relativa
  assert.equal(deg(damageBearing(5, 5, 0, 1, 5, 20)), 0);
});
