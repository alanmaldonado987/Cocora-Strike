// test/heavyArming.test.js
// Espoleta con seguro de las armas pesadas (tarea 18, ronda 2): como las de verdad, el cohete del RPG-7 y el misil del Javelin no se arman hasta haber recorrido unos metros. Si chocan antes
// (un techo, una palma o un muñeco justo en la boca) es una granada fallida: se quita sin estallar y sin daño.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARMING_CONFIG, WEAPONS } from '../shared/config.js';
import { lobArmClear } from '../shared/heavyFlight.js';
import { solveLobVelocity } from '../shared/ballistics.js';

test('config: distancias de armado de la espoleta (m) para el RPG-7 y el Javelin', () => {
  for (const type of ['rocket', 'javelin']) {
    const c = ARMING_CONFIG[type];
    assert.ok(c && c.armM >= 2.5 && c.armM <= 10, type);
  }
});

test('el Javelin sigue siendo coherente: se arma después del lanzamiento suave', () => {
  assert.ok(ARMING_CONFIG.javelin.armM > 13 * 0.32 * 0.9, 'no se arma antes de encender el motor');
  assert.ok(WEAPONS.javelin.minRange > ARMING_CONFIG.javelin.armM, 'el alcance mínimo de fijado deja que se arme');
});

test('parábola con espoleta de 4,5 m: los primeros metros (hasta armarse) despejados, o "sin espacio"', () => {
  const from = { x: 0.3, y: 0.75, z: 0.3 };
  const v = solveLobVelocity(from, { x: 0, y: 0, z: 40 }, 70);
  const map = (roofY) => ({ physics: { world: {}, raycast(ox, oy, oz, dx, dy, dz, maxDist) {
    if (roofY === null || dy <= 0 || oy >= roofY) return null;
    const t = (roofY - oy) / dy;
    return t <= maxDist ? { t, collider: null } : null;
  } } });
  assert.equal(lobArmClear(map(null), from, v, 4.5), true, 'a cielo abierto');
  assert.equal(lobArmClear(map(2.2), from, v, 4.5), false, 'techo a 1,5 m de la boca');
  assert.equal(lobArmClear(map(from.y + 0.0005), from, v, 4.5), false, 'boca metida en algo');
  assert.equal(lobArmClear(map(30), from, v, 4.5), true, 'una copa alta, más allá del armado: no cuenta');
});
