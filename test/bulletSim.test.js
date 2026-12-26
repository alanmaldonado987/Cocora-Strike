// Balas con tiempo de vuelo (shared/bulletSim.js y rust/cocora-sala/src/balas.rs): pool sin basura, barrido entre ticks,
// perforación de un salto y compensación de latencia mientras la bala vuela.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBulletPool, spawnBullet, spawnWeaponBullet, removeBullet, sweepBullet, bulletPointAt, canPierce, pierceBullet,
  pierceRuleFor, pierceDamageMult, boxExitDistance, MAX_ACTIVE_BULLETS, BULLET_STEP_S, BULLET_FLYING, BULLET_STOPPED,
  BULLET_EXPIRED, PIERCE_GLASS, PIERCE_SHUTTER, PIERCE_WOOD
} from '../shared/bulletSim.js';
import { bulletDropAt } from '../shared/ballistics.js';
import { WEAPONS } from '../shared/config.js';

/** Trazador de prueba: paredes planas a lo largo de z ({ z, tag, col }) y nada más. */
function wallsTracer(pool, walls, penPower = 0) {
  const log = { casts: [], hits: [] };
  let last = null;
  return {
    log,
    cast(ox, oy, oz, dx, dy, dz, len) {
      log.casts.push([oz, oz + dz * len]);
      last = null;
      let best = -1;
      for (const w of walls) {
        if (Math.abs(dz) < 1e-9) continue;
        const d = (w.z - oz) / dz;
        if (d >= 0 && d <= len && (best < 0 || d < best)) {
          best = d;
          last = w;
        }
      }
      return best;
    },
    hit(i, x, y, z, dx, dy, dz) {
      log.hits.push({ tag: last.tag, z });
      const rule = pierceRuleFor(last.tag, last.shutter);
      if (!canPierce(pool, i, rule, penPower)) return -1;
      pierceBullet(pool, i, rule, penPower);
      return boxExitDistance(last.col, x, y, z, dx, dy, dz);
    }
  };
}

const thinBox = (z, t = 0.06) => ({ type: 'box', minX: -5, maxX: 5, minY: -5, maxY: 50, minZ: z, maxZ: z + t });

test('pool: capacidad fija, arrays planos y suelta en O(1) sin perder ninguna', () => {
  const pool = createBulletPool();
  assert.equal(pool.capacity, MAX_ACTIVE_BULLETS);
  assert.ok(pool.ox instanceof Float32Array && pool.pierces instanceof Int32Array);
  const refs = new Set(pool.refs);
  for (let i = 0; i < MAX_ACTIVE_BULLETS; i++) assert.equal(spawnBullet(pool, i, 0, 0, 0, 0, 1, 0, 1), i);
  assert.equal(spawnBullet(pool, 0, 0, 0, 0, 0, 1, 0, 1), -1, 'lleno: no crece');
  removeBullet(pool, 10);
  assert.equal(pool.count, MAX_ACTIVE_BULLETS - 1);
  assert.equal(pool.ox[10], MAX_ACTIVE_BULLETS - 1, 'la última ocupa el hueco');
  removeBullet(pool, pool.count - 1);
  assert.equal(pool.count, MAX_ACTIVE_BULLETS - 2);
  assert.deepEqual(new Set(pool.refs), refs, 'los mismos objetos de siempre, solo cambian de sitio');
});

test('tiempo de vuelo: la bala recorre su alcance en alcance / v₀ y cae como la parábola', () => {
  const w = WEAPONS.assault_rifle;
  const pool = createBulletPool(4);
  const i = spawnWeaponBullet(pool, 0, 10, 0, 0, 0, 1, w);
  const speed = Math.hypot(pool.vx[i], pool.vy[i], pool.vz[i]);
  assert.ok(Math.abs(pool.maxAge[i] - w.range / speed) < 1e-4);
  const empty = { cast: () => -1, hit: () => -1 };
  let ticks = 0;
  let status = BULLET_FLYING;
  while (status === BULLET_FLYING && ticks < 100) {
    status = sweepBullet(pool, i, BULLET_STEP_S, empty);
    ticks++;
  }
  assert.equal(status, BULLET_EXPIRED);
  assert.equal(ticks, Math.ceil(w.range / speed / BULLET_STEP_S));
  assert.ok(Math.abs(pool.travelled[i] - w.range) < 0.5, `recorre ~${w.range} m (${pool.travelled[i].toFixed(2)})`);
  const p = bulletPointAt(pool, i, pool.t[i], { x: 0, y: 0, z: 0 });
  assert.ok(Math.abs(p.y - (10 + bulletDropAt(w, p.z))) < 0.05, 'la misma caída que bulletDropAt');
  // El machete no vuela: cubre todo su alcance en el primer tramo
  const m = spawnWeaponBullet(pool, 0, 0, 0, 0, 0, 1, WEAPONS.fists);
  assert.equal(sweepBullet(pool, m, BULLET_STEP_S, empty), BULLET_EXPIRED);
  assert.ok(Math.abs(pool.travelled[m] - WEAPONS.fists.range) < 1e-4);
});

test('barrido: una pared de 6 cm entre dos ticks no se atraviesa (sin "tunneling")', () => {
  const w = WEAPONS.sniper; // 860 m/s: 43 m por tick
  const pool = createBulletPool(2);
  const i = spawnWeaponBullet(pool, 0, 1.5, 0, 0, 0, 1, w);
  const tracer = wallsTracer(pool, [{ z: 70, tag: 'stone_wall', col: thinBox(70) }]);
  assert.equal(sweepBullet(pool, i, BULLET_STEP_S, tracer), BULLET_FLYING, 'primer tick: 0-43 m');
  assert.equal(sweepBullet(pool, i, BULLET_STEP_S, tracer), BULLET_STOPPED, 'segundo tick: 43-86 m, pasa por la pared');
  assert.ok(Math.abs(tracer.log.hits[0].z - 70) < 1e-3);
  // Los tramos empalman: donde acaba uno empieza el siguiente
  assert.ok(Math.abs(tracer.log.casts[0][1] - tracer.log.casts[1][0]) < 1e-3);
});

test('perforación: vidrio, contraventana y puerta según penPower, y un solo salto', () => {
  assert.equal(pierceRuleFor('window'), PIERCE_GLASS);
  assert.equal(pierceRuleFor('door', true), PIERCE_SHUTTER);
  assert.equal(pierceRuleFor('door'), PIERCE_WOOD);
  assert.equal(pierceRuleFor('fence'), PIERCE_WOOD);
  assert.equal(pierceRuleFor('balcony_rail'), PIERCE_WOOD);
  for (const tag of ['terrain', 'boulder', 'stone_wall', 'house_chunk', 'scenario_house', 'tree_trunk', 'palm_trunk', 'wall', undefined]) {
    assert.equal(pierceRuleFor(tag), null, `${tag} para cualquier bala`);
  }
  assert.ok(pierceDamageMult(PIERCE_WOOD, 0) === 0.55 && Math.abs(pierceDamageMult(PIERCE_WOOD, 5) - 0.85) < 1e-9);

  // Pistola (penPower 0): rompe el vidrio y sigue; la puerta la para
  let pool = createBulletPool(2);
  let i = spawnWeaponBullet(pool, 0, 1.5, 0, 0, 0, 1, WEAPONS.pistol);
  let tracer = wallsTracer(pool, [{ z: 5, tag: 'window', col: thinBox(5) }, { z: 9, tag: 'stone_wall', col: thinBox(9) }], 0);
  assert.equal(sweepBullet(pool, i, BULLET_STEP_S, tracer), BULLET_STOPPED);
  assert.deepEqual(tracer.log.hits.map((h) => h.tag), ['window', 'stone_wall'], 'sigue tras el vidrio hasta el muro');
  assert.ok(pool.dmgScale[i] >= 0.85 && pool.dmgScale[i] < 1);
  pool = createBulletPool(2);
  i = spawnWeaponBullet(pool, 0, 1.5, 0, 0, 0, 1, WEAPONS.pistol);
  tracer = wallsTracer(pool, [{ z: 5, tag: 'door', col: thinBox(5) }], 0);
  assert.equal(sweepBullet(pool, i, BULLET_STEP_S, tracer), BULLET_STOPPED);
  assert.equal(pool.pierces[i], 0, 'la 9 mm no atraviesa la puerta');

  // AK (penPower 3): atraviesa la puerta, pierde un cuarto de velocidad y daño; la segunda puerta ya la para
  pool = createBulletPool(2);
  i = spawnWeaponBullet(pool, 0, 1.5, 0, 0, 0, 1, WEAPONS.rifle);
  const v0 = pool.vz[i];
  tracer = wallsTracer(pool, [{ z: 5, tag: 'door', col: thinBox(5) }, { z: 8, tag: 'door', col: thinBox(8) }], 3);
  assert.equal(sweepBullet(pool, i, BULLET_STEP_S, tracer), BULLET_STOPPED);
  assert.deepEqual(tracer.log.hits.map((h) => h.tag), ['door', 'door']);
  assert.equal(pool.pierces[i], 1, 'un solo salto');
  assert.ok(Math.abs(pool.vz[i] - v0 * 0.75) < 1e-3, '-25 % de velocidad');
  assert.ok(Math.abs(pool.dmgScale[i] - pierceDamageMult(PIERCE_WOOD, 3)) < 1e-6);
});

test('contenedor: ninguna bala lo atraviesa, ni la M2', () => {
  const pool = createBulletPool(2);
  const i = spawnWeaponBullet(pool, 0, 1.5, 0, 0, 0, 1, WEAPONS.hmg_m2);
  const tracer = wallsTracer(pool, [{ z: 12, tag: 'scenario_house', col: thinBox(12, 2.4) }, { z: 20, tag: 'stone_wall', col: thinBox(20) }], 5);
  assert.equal(sweepBullet(pool, i, BULLET_STEP_S, tracer), BULLET_STOPPED);
  assert.deepEqual(tracer.log.hits.map((h) => h.tag), ['scenario_house']);
  assert.equal(pool.pierces[i], 0);
});
