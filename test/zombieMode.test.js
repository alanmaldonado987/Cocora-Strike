// test/zombieMode.test.js
// Modo Zombie: reglas puras (shared/zombieMode.js). Las pruebas de la sala (rondas, compras, extremidades, golpes) están en
// rust/cocora-sala/src/pruebas/zombis.rs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ZOMBIE_CONFIG,
  zombiesForRound,
  zombieHpForRound,
  zombiePaceForRound,
  zombieSpeedForRound,
  zombieHitForRound,
  zombiesForWave,
  zombiesClimbInRound,
  spawnIntervalForRound,
  killPoints,
  romanNumeral,
  ZOMBIE_LIMBS,
  zombieLimbHit,
  zombieCrowdScale,
  zombiePackSize,
  zombieBossForRound,
  ZOMBIE_BOSSES
} from '../shared/zombieMode.js';

test('reglas: cantidad, vida, paso, golpe y puntos por ronda', () => {
  // Nueve en la primera, muchos desde la 10, y siempre más que en la ronda anterior
  assert.deepEqual([1, 2, 5, 10].map((r) => zombiesForRound(r)), [9, 13, 30, 71]);
  for (let r = 2; r <= 30; r++) assert.ok(zombiesForRound(r) > zombiesForRound(r - 1), `ronda ${r}`);
  assert.ok(zombiesForRound(5, 4) > zombiesForRound(5, 1));
  // Vida: 130, +110 por ronda hasta la 9 y ×1,12 después
  assert.equal(zombieHpForRound(1), 130);
  assert.equal(zombieHpForRound(2), 240);
  assert.equal(zombieHpForRound(9), 1010);
  assert.equal(zombieHpForRound(10), Math.round(1010 * 1.12));
  assert.equal(zombieHpForRound(11), Math.round(1010 * 1.12 ** 2));
  // Paso: caminan en las dos primeras, trotan desde la 3 y corren desde la 6 (en la primera de cada paso, un tercio va
  // al anterior); corriendo, cada ronda algo más rápido hasta el tope
  assert.deepEqual([1, 2, 3, 5, 6, 9].map((r) => zombiePaceForRound(r)), ['walk', 'walk', 'jog', 'jog', 'sprint', 'sprint']);
  assert.equal(zombieSpeedForRound(1, 0.9), ZOMBIE_CONFIG.walkSpeed);
  assert.equal(zombieSpeedForRound(3, 0.9), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(3, 0), ZOMBIE_CONFIG.walkSpeed);
  assert.equal(zombieSpeedForRound(6, 0), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(6, 0.9), ZOMBIE_CONFIG.sprintSpeed);
  assert.ok(zombieSpeedForRound(9, 0) > ZOMBIE_CONFIG.sprintSpeed);
  assert.equal(zombieSpeedForRound(60, 0), ZOMBIE_CONFIG.sprintSpeedMax);
  // Golpe: 15 en la primera, 5 más por ronda, y 45 desde la 7
  assert.deepEqual([1, 2, 4, 7, 20].map((r) => zombieHitForRound(r)), [15, 20, 30, 45, 45]);
  // Cada ronda en tres oleadas, cada una algo mayor, que suman lo de la ronda
  assert.deepEqual([1, 2, 3].map((w) => zombiesForWave(9, w)), [2, 3, 4]);
  assert.deepEqual([1, 2, 3].map((w) => zombiesForWave(71, w)), [19, 24, 28]);
  for (let t = 1; t <= 200; t++) assert.equal([1, 2, 3].reduce((s, w) => s + zombiesForWave(t, w), 0), t, `total ${t}`);
  // Trepan desde la ronda 4
  assert.deepEqual([1, 3, 4, 9].map((r) => zombiesClimbInRound(r)), [false, false, true, true]);
  assert.ok(spawnIntervalForRound(20) < spawnIntervalForRound(1));
  assert.ok(spawnIntervalForRound(200) >= ZOMBIE_CONFIG.spawnIntervalMinMs);
  assert.equal(killPoints({}), 60);
  assert.equal(killPoints({ headshot: true }), 100);
  assert.equal(killPoints({ melee: true, headshot: true }), 130);
  assert.deepEqual([1, 4, 9, 14, 40].map(romanNumeral), ['I', 'IV', 'IX', 'XIV', 'XL']);
});

test('manadas: salen de 4 a 7 juntos, y crecen con las rondas hasta 14', () => {
  assert.deepEqual([0, 0.5, 0.999].map((x) => zombiePackSize(1, x)), [4, 6, 7]);
  assert.deepEqual([0, 0.999].map((x) => zombiePackSize(10, x)), [8, 12]);
  assert.deepEqual([0, 0.999].map((x) => zombiePackSize(40, x)), [ZOMBIE_CONFIG.pack.maxSize, ZOMBIE_CONFIG.pack.maxSize]);
});

test('jefes: uno distinto por ronda, por turnos, y cada vuelta y cada ronda más duro', () => {
  const n = ZOMBIE_BOSSES.length;
  const ids = Array.from({ length: n }, (_, i) => zombieBossForRound(i + 1).id);
  assert.equal(new Set(ids).size, n, 'ninguno se repite en la primera vuelta');
  assert.deepEqual(ids, ZOMBIE_BOSSES.map((b) => b.id));
  const first = zombieBossForRound(1);
  assert.deepEqual([first.name, first.hp, first.speed, first.hit], [ZOMBIE_BOSSES[0].name, ZOMBIE_BOSSES[0].hp, ZOMBIE_BOSSES[0].speed, ZOMBIE_BOSSES[0].hit]);
  // El mismo jefe, una vuelta después: más vida, más rápido (con tope) y pega más
  const again = zombieBossForRound(n + 1);
  assert.equal(again.id, first.id);
  assert.equal(again.hp, Math.round(first.hp * (1 + ZOMBIE_CONFIG.boss.hpPerRound * n)));
  assert.ok(again.speed > first.speed && again.hit > first.hit);
  assert.ok(zombieBossForRound(200).speed <= ZOMBIE_CONFIG.boss.speedMax);
  // Todos corren más que una persona a la carrera normal de los zombis, y con más jugadores traen más vida
  for (const b of ZOMBIE_BOSSES) assert.ok(b.speed >= ZOMBIE_CONFIG.sprintSpeed && b.scale > 1.2, b.id);
  assert.equal(zombieBossForRound(1, 2).hp, Math.round(first.hp * (1 + ZOMBIE_CONFIG.perPlayer.bossHp)));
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
