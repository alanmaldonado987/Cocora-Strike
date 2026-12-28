// test/zombieMode.test.js
// Modo Zombie: reglas puras (shared/zombieMode.js). Las pruebas de la sala (rondas, compras, extremidades, golpes) iban
// contra el servidor de Node, que ya no existe: están en el commit 26bb48ad y vuelven cuando el modo se porte a Rust.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ZOMBIE_CONFIG,
  zombiesForRound,
  zombieHpForRound,
  zombiePaceForRound,
  zombieSpeedForRound,
  spawnIntervalForRound,
  killPoints,
  romanNumeral,
  ZOMBIE_LIMBS,
  zombieLimbHit,
  zombieCrowdScale
} from '../shared/zombieMode.js';

test('reglas: cantidad, vida, paso y puntos por ronda', () => {
  // Pocos al principio, muchos desde la 10, y siempre más que en la ronda anterior
  assert.ok(zombiesForRound(1) <= 8);
  assert.ok(zombiesForRound(5) <= 20);
  assert.ok(zombiesForRound(10) >= 35);
  for (let r = 2; r <= 30; r++) assert.ok(zombiesForRound(r) > zombiesForRound(r - 1), `ronda ${r}`);
  assert.ok(zombiesForRound(5, 4) > zombiesForRound(5, 1));
  // Vida: 150, +100 por ronda hasta la 9 y ×1,1 después
  assert.equal(zombieHpForRound(1), 150);
  assert.equal(zombieHpForRound(2), 250);
  assert.equal(zombieHpForRound(9), 950);
  assert.equal(zombieHpForRound(10), 1045);
  assert.equal(zombieHpForRound(11), Math.round(950 * 1.1 ** 2));
  // Paso: trotan en las rondas 1-2 y corren desde la 3 (en la primera de cada paso, un tercio va al anterior)
  assert.deepEqual([1, 2, 3, 4, 5, 9].map((r) => zombiePaceForRound(r)), ['jog', 'jog', 'sprint', 'sprint', 'sprint', 'sprint']);
  assert.equal(zombieSpeedForRound(1, 0.9), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(1, 0), ZOMBIE_CONFIG.walkSpeed);
  assert.equal(zombieSpeedForRound(2, 0), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(3, 0), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(4, 0), ZOMBIE_CONFIG.sprintSpeed);
  assert.equal(zombieSpeedForRound(6, 0), ZOMBIE_CONFIG.sprintSpeed);
  assert.ok(spawnIntervalForRound(20) < spawnIntervalForRound(1));
  assert.ok(spawnIntervalForRound(200) >= ZOMBIE_CONFIG.spawnIntervalMinMs);
  assert.equal(killPoints({}), 60);
  assert.equal(killPoints({ headshot: true }), 100);
  assert.equal(killPoints({ melee: true, headshot: true }), 130);
  assert.deepEqual([1, 4, 9, 14, 40].map(romanNumeral), ['I', 'IV', 'IX', 'XIV', 'XL']);
});

test('extremidades: se pierde la del lado del disparo y, si ya no está, la otra', () => {
  assert.equal(zombieLimbHit('leg', 0.1, 0), 'legL');
  assert.equal(zombieLimbHit('leg', -0.1, 0), 'legR');
  assert.equal(zombieLimbHit('arm', 0.1, ZOMBIE_LIMBS.armL), 'armR');
  assert.equal(zombieLimbHit('arm', 0.1, ZOMBIE_LIMBS.armL | ZOMBIE_LIMBS.armR), null);
  assert.equal(zombieLimbHit('chest', 0.1, 0), null);
});

test('dificultad por jugadores: con más jugadores reales hay más zombis, con más vida, más rápidos y más seguidos', () => {
  assert.deepEqual(zombieCrowdScale(1), { count: 1, hp: 1, hitDamage: 1, speed: 1, paceRounds: 0, maxAlive: ZOMBIE_CONFIG.maxAlive, spawnRate: 1 });
  const four = zombieCrowdScale(4);
  assert.ok(four.count > 3 && four.hp > 1.7 && four.hitDamage > 1.2 && four.speed > 1.1 && four.spawnRate > 2);
  assert.ok(zombieCrowdScale(50).speed <= ZOMBIE_CONFIG.perPlayer.speedMax);
  assert.ok(zombieCrowdScale(50).maxAlive <= ZOMBIE_CONFIG.perPlayer.maxAliveCap);
});
