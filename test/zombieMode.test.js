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
  assert.deepEqual([1, 2, 5, 10].map((r) => zombiesForRound(r)), [12, 17, 36, 83]);
  for (let r = 2; r <= 30; r++) assert.ok(zombiesForRound(r) > zombiesForRound(r - 1), `ronda ${r}`);
  assert.ok(zombiesForRound(5, 4) > zombiesForRound(5, 1));
  // Vida: 130, +110 por ronda hasta la 9 y ×1,12 después
  assert.equal(zombieHpForRound(1), 160);
  assert.equal(zombieHpForRound(2), 285);
  assert.equal(zombieHpForRound(9), 1160);
  assert.equal(zombieHpForRound(10), Math.round(1160 * 1.12));
  assert.equal(zombieHpForRound(11), Math.round(1160 * 1.12 ** 2));
  // Paso: caminan en la primera, trotan desde la 2 y corren desde la 5 (en la primera de cada paso, un tercio va
  // al anterior); corriendo, cada ronda algo más rápido hasta el tope
  assert.deepEqual([1, 2, 3, 5, 6, 9].map((r) => zombiePaceForRound(r)), ['walk', 'jog', 'jog', 'sprint', 'sprint', 'sprint']);
  assert.equal(zombieSpeedForRound(1, 0.9), ZOMBIE_CONFIG.walkSpeed);
  assert.equal(zombieSpeedForRound(2, 0.9), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(2, 0), ZOMBIE_CONFIG.walkSpeed);
  assert.equal(zombieSpeedForRound(5, 0), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(5, 0.9), ZOMBIE_CONFIG.sprintSpeed);
  assert.ok(zombieSpeedForRound(9, 0) > ZOMBIE_CONFIG.sprintSpeed);
  assert.equal(zombieSpeedForRound(60, 0), ZOMBIE_CONFIG.sprintSpeedMax);
  // Golpe: 20 en la primera, 6 más por ronda, y 50 desde la 6
  assert.deepEqual([1, 2, 4, 6, 20].map((r) => zombieHitForRound(r)), [20, 26, 38, 50, 50]);
  // Cada ronda en tres oleadas, cada una algo mayor, que suman lo de la ronda
  assert.deepEqual([1, 2, 3].map((w) => zombiesForWave(12, w)), [3, 4, 5]);
  assert.deepEqual([1, 2, 3].map((w) => zombiesForWave(71, w)), [19, 24, 28]);
  for (let t = 1; t <= 200; t++) assert.equal([1, 2, 3].reduce((s, w) => s + zombiesForWave(t, w), 0), t, `total ${t}`);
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

test('cuerpos: cada id de characters tiene su modelo, de soldado o de bestia', async () => {
  const { ZOMBIE_BEASTS, isZombieBeast } = await import('../shared/zombieMode.js');
  const { ZOMBIE_BODY_VARIANTS } = await import('../client/js/player/characterModels.js');
  const fs = await import('node:fs');
  const bipeds = new Map(ZOMBIE_BODY_VARIANTS.map((v) => [v.id, v.file]));
  for (const id of ZOMBIE_CONFIG.characters) {
    const file = isZombieBeast(id) ? `zombies/${id.replace(/^zombi_/, '')}_rig.glb` : bipeds.get(id);
    assert.ok(file, `${id} no está en ZOMBIE_BODY_VARIANTS ni en ZOMBIE_BEASTS`);
    assert.ok(fs.existsSync(new URL(`../client/assets/models/${file}`, import.meta.url)), `falta ${file}`);
  }
  for (const [id, b] of Object.entries(ZOMBIE_BEASTS)) {
    assert.ok(ZOMBIE_CONFIG.characters.includes(id), `${id} no sale: no está en characters`);
    assert.ok(!bipeds.has(id), `${id} no puede ser bestia y soldado a la vez`);
    assert.ok(b.hitScale > 0.4 && b.hitScale <= 1 && b.speed > 0 && b.hp > 0 && b.hit > 0, `${id}: ajustes fuera de rango`);
  }
  assert.ok(!isZombieBeast('zombi1') && !isZombieBeast(undefined));
});
