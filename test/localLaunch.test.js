// test/localLaunch.test.js
// Proyectil propio visto en primera persona (client/js/world/localLaunch.js): en el fotograma en que la mano suelta la
// granada (o el cohete sale del tubo) el proyectil del mundo arranca de la mano / del cohete, sigue la trayectoria que
// el servidor va a calcular (misma salida que throwExplosive y launchHeavyProjectile, sin cambiar sus reglas) y, cuando
// llega el del servidor, se le entrega sin saltos.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  predictThrowLaunch, predictRocketLaunch, createLaunch, ghostPoint, pathPoint, handoffOffset, matchesLaunch, LAUNCH_HANDOFF
} from '../client/js/world/localLaunch.js';
import { explosivesMethods } from '../server/room/explosives.js';
import { EXPLOSIVES, EXPLOSIVE_GRAVITY } from '../shared/config.js';
import { WEAPONS } from '../shared/config.js';

const eye = Object.freeze({ x: 3, y: 2.6, z: -4 });
const norm = (v) => {
  const l = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};
const dir = norm({ x: 0.3, y: 0.2, z: -1 });
const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

/** Sala mínima: captura lo que spawnProjectile recibe del servidor. */
function serverSpawn(method, ...args) {
  let got = null;
  const room = {
    ...explosivesMethods,
    practice: false,
    spawnProjectile(type, owner, x, y, z, vx, vy, vz, now, gravity = EXPLOSIVE_GRAVITY) {
      got = { type, x, y, z, vx, vy, vz, gravity };
      return { id: 1, fuseAt: Infinity };
    },
    selectNextThrowable() {},
    detonate() {}
  };
  room[method](...args);
  return got;
}

test('granadas: la salida prevista es la misma que la del servidor (posición, velocidad y gravedad)', () => {
  for (const type of ['v2:granada-fragmentacion', 'v2:molotov', 'v2:bomba-mochila', 'glb:landmine', 'v2:granada-humo']) {
    const p = { weaponSkins: { throwable: type }, throwables: { [type]: 2 }, vx: 1.5, vz: -2 };
    const s = serverSpawn('throwExplosive', p, eye, dir, 1000, null, 0);
    const out = createLaunch();
    predictThrowLaunch(eye, dir, EXPLOSIVES[type], p.vx, p.vz, EXPLOSIVE_GRAVITY, out);
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) assert.ok(close(out[k], s[k]), `${type} ${k}: ${out[k]} vs ${s[k]}`);
    assert.equal(out.g, s.gravity);
  }
});

test('cohete del RPG-7: la salida prevista es la del servidor (0.9 m por delante del ojo, recto, poca gravedad)', () => {
  const s = serverSpawn('launchHeavyProjectile', {}, eye, dir, WEAPONS.rocket_launcher, 1000, null);
  const out = createLaunch();
  predictRocketLaunch(eye, dir, EXPLOSIVES[WEAPONS.rocket_launcher.projectile], EXPLOSIVE_GRAVITY, out);
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) assert.ok(close(out[k], s[k]), `${k}: ${out[k]} vs ${s[k]}`);
  assert.equal(out.g, s.gravity);
});

test('fantasma: sale exactamente de la mano y en CONVERGE_S ya va por la trayectoria del servidor, sin saltos', () => {
  const L = createLaunch();
  predictThrowLaunch(eye, dir, EXPLOSIVES['v2:granada-fragmentacion'], 0, 0, EXPLOSIVE_GRAVITY, L);
  const hand = { x: eye.x + 0.25, y: eye.y - 0.1, z: eye.z - 0.3 };
  L.fromX = hand.x;
  L.fromY = hand.y;
  L.fromZ = hand.z;
  const g = { x: 0, y: 0, z: 0 };
  const s = { x: 0, y: 0, z: 0 };
  ghostPoint(L, 0, g);
  assert.ok(close(g.x, hand.x) && close(g.y, hand.y) && close(g.z, hand.z), 'arranca de la mano');
  ghostPoint(L, LAUNCH_HANDOFF.convergeS, g);
  pathPoint(L, LAUNCH_HANDOFF.convergeS, s);
  assert.ok(Math.hypot(g.x - s.x, g.y - s.y, g.z - s.z) < 1e-9, 'ya sobre la trayectoria');
  let prev = null;
  let worst = 0;
  for (let t = 0; t <= 0.5; t += 1 / 240) {
    ghostPoint(L, t, g);
    if (prev) worst = Math.max(worst, Math.hypot(g.x - prev.x, g.y - prev.y, g.z - prev.z));
    prev = { ...g };
  }
  // ~19 m/s de salida: 8 cm por paso de 1/240 s; un salto sería mucho más
  assert.ok(worst < 0.12, `salto de ${worst}`);
});

test('entrega al proyectil del servidor: el desfase empieza entero y se va a cero en BLEND_S', () => {
  const off0 = { x: 1, y: -0.5, z: 2 };
  const o = { x: 0, y: 0, z: 0 };
  handoffOffset(off0, 0, o);
  assert.deepEqual(o, off0);
  handoffOffset(off0, LAUNCH_HANDOFF.blendS, o);
  assert.ok(Math.hypot(o.x, o.y, o.z) < 1e-12);
  handoffOffset(off0, LAUNCH_HANDOFF.blendS / 2, o);
  assert.ok(o.x > 0 && o.x < 1);
});

test('emparejar: el proyectil nuevo del mismo tipo cerca de la trayectoria y a tiempo; otro tipo, lejos o tarde no', () => {
  const L = createLaunch();
  predictRocketLaunch(eye, dir, EXPLOSIVES.rocket, EXPLOSIVE_GRAVITY, L);
  L.type = 'rocket';
  L.active = true;
  const s = { x: 0, y: 0, z: 0 };
  pathPoint(L, 0.12, s);
  assert.equal(matchesLaunch(L, 'rocket', s.x, s.y, s.z, 0.2), true);
  assert.equal(matchesLaunch(L, 'v2:molotov', s.x, s.y, s.z, 0.2), false);
  assert.equal(matchesLaunch(L, 'rocket', s.x + 8, s.y, s.z, 0.2), false);
  assert.equal(matchesLaunch(L, 'rocket', s.x, s.y, s.z, LAUNCH_HANDOFF.matchS + 0.01), false);
  L.active = false;
  assert.equal(matchesLaunch(L, 'rocket', s.x, s.y, s.z, 0.2), false);
});
