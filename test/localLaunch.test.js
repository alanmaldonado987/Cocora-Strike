// test/localLaunch.test.js
// Proyectil propio visto en primera persona (client/js/world/localLaunch.js): en el fotograma en que la mano suelta la
// granada (o el cohete sale del tubo) el proyectil del mundo arranca de la mano / del cohete, sigue la trayectoria que
// el servidor va a calcular (misma salida que throwExplosive y launchHeavyProjectile, sin cambiar sus reglas) y, cuando
// llega el del servidor, se le entrega sin saltos.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  predictThrowLaunch, predictRocketLaunch, createLaunch, ghostPoint, pathPoint, matchesLaunch, LAUNCH_HANDOFF,
  createHandoff, startHandoff, stepHandoff, pathAgeOf, renderedAge, FIRST_SEEN_AGE
} from '../client/js/world/localLaunch.js';
import { explosivesMethods } from '../server/room/explosives.js';
import { placedExplosivesMethods } from '../server/room/placedExplosives.js';
import { EXPLOSIVES, EXPLOSIVE_GRAVITY } from '../shared/config.js';
import { WEAPONS } from '../shared/config.js';
import { stepFlight, ROCKET_FLIGHT, rocketLit, javelinLit, JAVELIN_LAUNCH } from '../shared/heavyFlight.js';

const eye = Object.freeze({ x: 3, y: 2.6, z: -4 });
const norm = (v) => {
  const l = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};
const dir = norm({ x: 0.3, y: 0.2, z: -1 });
const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

/**
 * Sala mínima: captura lo que spawnProjectile recibe del servidor. Sin superficie al alcance (stickRay null): el C4 sale
 * lanzado como los demás.
 */
function serverSpawn(method, ...args) {
  let got = null;
  const room = {
    ...explosivesMethods,
    ...placedExplosivesMethods,
    stickRay: () => null,
    plantedOf: () => [],
    io: { emit() {} },
    practice: false,
    spawnProjectile(type, owner, x, y, z, vx, vy, vz, now, gravity = EXPLOSIVE_GRAVITY) {
      got = { type, x, y, z, vx, vy, vz, gravity, id: 1, fuseAt: Infinity };
      return got;
    },
    selectNextThrowable() {},
    detonate() {}
  };
  room[method](...args);
  return got;
}

test('granadas: la salida prevista es la misma que la del servidor (posición, velocidad y gravedad)', () => {
  // (la Claymore no vuela: se planta; test/placedExplosives.test.js)
  for (const type of ['v2:granada-fragmentacion', 'v2:molotov', 'v2:bomba-mochila', 'v2:granada-humo']) {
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
  assert.equal(out.motor, ROCKET_FLIGHT.rocket, 'con el motor del cohete');
  // La trayectoria prevista es la que vuela el servidor (sale lento, enciende y acelera)
  const p = { x: 0, y: 0, z: 0 };
  const m = { x: 0, y: 0, z: 0 };
  let t = 0;
  for (let i = 0; i < 70; i++) {
    stepFlight(s, 1 / 50, m);
    s.x += m.x;
    s.y += m.y;
    s.z += m.z;
    t += 1 / 50;
    pathPoint(out, t, p);
    assert.ok(Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) < 1e-6, `t=${t.toFixed(2)}`);
  }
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

test('entrega en el tiempo: con retardo de interpolación de 0.08, 0.1 y 0.25 s nunca se frena en seco ni va atrás', () => {
  const dt = 1 / 60;
  for (const lag of [0.08, 0.1, 0.25]) {
    const L = createLaunch();
    predictThrowLaunch(eye, dir, EXPLOSIVES['v2:granada-fragmentacion'], 0, 0, EXPLOSIVE_GRAVITY, L);
    L.fromX = eye.x + 0.2;
    L.fromY = eye.y - 0.15;
    L.fromZ = eye.z - 0.3;
    const fwd = norm({ x: L.vx, y: 0, z: L.vz });
    const nominal = Math.hypot(L.vx, L.vz) * dt;
    // El del servidor se dibuja `lag` s más joven por la misma trayectoria (más un pequeño desvío de su física)
    const rendered = (a, out) => {
      pathPoint(L, Math.max(0, a - lag), out);
      out.x += 0.05;
      out.y += 0.02;
      return out;
    };
    const h = createHandoff();
    const shown = { x: 0, y: 0, z: 0 };
    const r = { x: 0, y: 0, z: 0 };
    let prev = null;
    let handed = false;
    let active = false;
    let minStep = Infinity;
    let maxStep = 0;
    for (let a = 0; a <= 1.2; a += dt) {
      rendered(a, r);
      if (!handed && a >= lag + dt) {
        // Fotograma de la entrega: sigue donde estaba el fantasma
        ghostPoint(L, a, shown);
        startHandoff(L, a, shown, r.x, r.y, r.z, h);
        handed = true;
        active = true;
      } else if (handed) {
        active = active && stepHandoff(L, h, dt, r.x, r.y, r.z, shown);
        if (!active) Object.assign(shown, r);
      } else {
        ghostPoint(L, a, shown);
      }
      if (prev) {
        const along = (shown.x - prev.x) * fwd.x + (shown.z - prev.z) * fwd.z;
        if (a > LAUNCH_HANDOFF.convergeS + dt) minStep = Math.min(minStep, along);
        maxStep = Math.max(maxStep, Math.hypot(shown.x - prev.x, shown.y - prev.y, shown.z - prev.z));
      }
      prev = { ...shown };
    }
    assert.equal(active, false, 'acaba la entrega');
    assert.ok(minStep > 0.4 * nominal, `lag ${lag}: avance mínimo ${(minStep / dt).toFixed(1)} m/s de ${(nominal / dt).toFixed(1)}`);
    assert.ok(maxStep < 1.6 * nominal, `lag ${lag}: salto de ${maxStep.toFixed(2)} m`);
  }
});

test('edad sobre la trayectoria: el punto de t segundos se reconoce como t', () => {
  const L = createLaunch();
  predictThrowLaunch(eye, dir, EXPLOSIVES['v2:molotov'], 0, 0, EXPLOSIVE_GRAVITY, L);
  const p = { x: 0, y: 0, z: 0 };
  for (const t of [0, 0.05, 0.2, 0.37]) {
    pathPoint(L, t, p);
    assert.ok(Math.abs(pathAgeOf(L, p.x, p.y, p.z, 0.6) - t) < 2e-3, `${t}`);
  }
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

test('edad del proyectil del servidor: la del instante dibujado (con el retardo), no la de cuando llegó', () => {
  // Primer tick con el cohete en t = 1000 ms del servidor: ya tenía FIRST_SEEN_AGE. Se dibuja 100 ms por detrás
  const first = 1000;
  const delay = 100;
  const P = ROCKET_FLIGHT.rocket;
  // Al llegar (reloj de dibujo 900) todavía no ha salido en pantalla: sin llama
  assert.ok(renderedAge(first, first - delay) < 0);
  assert.equal(rocketLit(P, renderedAge(first, first - delay + 60)), false, 'a 60 ms de llegar aún no enciende');
  // Enciende cuando el dibujado llega a la edad de encendido, no un retardo antes
  const litAt = first + (P.igniteS - FIRST_SEEN_AGE) * 1000;
  assert.equal(rocketLit(P, renderedAge(first, litAt - 1)), false);
  assert.equal(rocketLit(P, renderedAge(first, litAt + 1)), true);
  const jav = first + (JAVELIN_LAUNCH.ejectS - FIRST_SEEN_AGE) * 1000;
  assert.equal(javelinLit(renderedAge(first, jav - 1)), false);
  assert.equal(javelinLit(renderedAge(first, jav + 1)), true);
});
