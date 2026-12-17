// test/heavyFlight.test.js
// Vuelo real de las armas pesadas (shared/heavyFlight.js, tarea 18):
//  - RPG-7: el cohete sale del tubo empujado por la carga de lanzamiento (lento), a unos metros enciende el motor y
//    acelera hasta su velocidad de crucero; la curva es continua y el servidor la sigue a cualquier paso.
//  - Javelin: lanzamiento suave (sale despacio, cae un poco sin motor) y después enciende y sube para atacar desde arriba.
//  - Mortero y tatuco: tiro de ángulo alto, más vertical cuanto más cerca (como una tabla de tiro): el tubo se eleva
//    distinto según la distancia y la granada sube más en los tiros cortos.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROCKET_FLIGHT, rocketDistanceAt, rocketSpeedAt, rocketPointAt, rocketLit, JAVELIN_LAUNCH, javelinLit, lobElevationDeg, LOB_ELEVATION,
  stepFlight
} from '../shared/heavyFlight.js';
import { explosivesMethods } from '../server/room/explosives.js';
import { EXPLOSIVES, EXPLOSIVE_GRAVITY, WEAPONS } from '../shared/config.js';
import { solveLobVelocity } from '../shared/ballistics.js';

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

/** Sala mínima con los métodos de explosivos del servidor (sin mapa: se lanza a un blanco dado y se vuela en el aire). */
function flightRoom() {
  // random: el azar de la sala (GameRoom.random); aquí basta con Math.random
  const room = { ...explosivesMethods, random: () => Math.random(), io: { emit() {} }, players: new Map(), vehicles: new Map(), map: null };
  room.resetExplosives();
  return room;
}

/** Un paso de vuelo como el de stepProjectile, sin choques. */
const _d = { x: 0, y: 0, z: 0 };
function fly(pr, dt) {
  stepFlight(pr, dt, _d);
  pr.x += _d.x;
  pr.y += _d.y;
  pr.z += _d.z;
}

test('servidor: el cohete sigue la curva del motor a cualquier paso (mismo punto con pasos de 1/20 y 1/60 s)', () => {
  const P = ROCKET_FLIGHT.rocket;
  const origin = { x: 0, y: 50, z: 0 };
  const dir = { x: 0, y: 0, z: -1 };
  const at = (dt) => {
    const room = flightRoom();
    room.launchHeavyProjectile({ id: 'a' }, origin, dir, WEAPONS.rocket_launcher, 0, null);
    const pr = [...room.projectiles.values()][0];
    const pts = [];
    for (let t = dt; t <= 1.2 + 1e-9; t += dt) {
      fly(pr, dt);
      pts.push({ t, z: pr.z, y: pr.y });
    }
    return { pr, pts };
  };
  const a = at(1 / 20);
  const b = at(1 / 60);
  const za = a.pts[a.pts.length - 1];
  const zb = b.pts[b.pts.length - 1];
  assert.ok(Math.abs(za.z - zb.z) < 1e-6, `${za.z} vs ${zb.z}`);
  const lead = 0.9;
  assert.ok(Math.abs(-za.z - (lead + rocketDistanceAt(P, 1.2))) < 1e-6, 'recorre lo de la curva');
  // Velocidad del proyectil = la del motor (para el impacto y el cliente)
  assert.ok(Math.abs(-a.pr.vz - rocketSpeedAt(P, 1.2)) < 1e-6);
});

test('servidor: el Javelin sale despacio y cae un poco antes de encender; después sube', () => {
  const room = flightRoom();
  const origin = { x: 0, y: 40, z: 0 };
  const dir = { x: 0, y: 0, z: -1 };
  room.launchHeavyProjectile({ id: 'a' }, origin, dir, WEAPONS.javelin, 0, { x: 0, y: 40, z: -120, lockId: null });
  const pr = [...room.projectiles.values()][0];
  const v0 = Math.hypot(pr.vx, pr.vy, pr.vz);
  assert.ok(Math.abs(v0 - JAVELIN_LAUNCH.ejectSpeed) < 1e-6, `sale a ${v0}`);
  assert.ok(pr.vz < 0 && Math.abs(pr.vx) < 1e-9, 'sale hacia donde apunta el tubo');
  const dt = 1 / 30;
  let minY = pr.y;
  let t = 0;
  let litAt = null;
  for (; t < JAVELIN_LAUNCH.ejectS - 1e-9; t += dt) {
    room.steerGuided(pr, dt);
    fly(pr, dt);
    minY = Math.min(minY, pr.y);
  }
  assert.ok(minY < origin.y + JAVELIN_LAUNCH.ejectSpeed * Math.sin(JAVELIN_LAUNCH.ejectPitch) * JAVELIN_LAUNCH.ejectS - 0.2, 'cae sin motor');
  assert.ok(Math.hypot(pr.vx, pr.vy, pr.vz) < JAVELIN_LAUNCH.ejectSpeed + 2, 'aún despacio');
  for (let i = 0; i < 90; i++) {
    room.steerGuided(pr, dt);
    fly(pr, dt);
    if (litAt === null && pr.guideStage !== 'eject') litAt = t;
    t += dt;
  }
  assert.ok(litAt !== null && Math.abs(litAt - JAVELIN_LAUNCH.ejectS) < 0.05, `enciende a ${litAt}`);
  assert.ok(pr.y > origin.y + 10, `sube tras encender (${pr.y.toFixed(1)})`);
  assert.equal(javelinLit(JAVELIN_LAUNCH.ejectS * 0.5), false);
  assert.equal(javelinLit(JAVELIN_LAUNCH.ejectS + 0.05), true);
});

test('mortero y tatuco: más cerca, tubo más vertical; los extremos de la tabla en el alcance mínimo y máximo', () => {
  for (const [w, type] of [['mortar_60mm', 'mortar'], ['tatuco', 'tatuco']]) {
    const spec = WEAPONS[w];
    const E = LOB_ELEVATION[type];
    assert.ok(E.maxDeg > E.minDeg && E.minDeg >= 44 && E.maxDeg <= 86, type);
    assert.ok(close(lobElevationDeg(type, spec.minRange, spec), E.maxDeg));
    assert.ok(close(lobElevationDeg(type, spec.range, spec), E.minDeg));
    assert.ok(close(lobElevationDeg(type, 0, spec), E.maxDeg), 'acotado abajo');
    assert.ok(close(lobElevationDeg(type, spec.range * 2, spec), E.minDeg), 'acotado arriba');
    let prev = Infinity;
    for (let d = spec.minRange; d <= spec.range; d += 5) {
      const el = lobElevationDeg(type, d, spec);
      assert.ok(el <= prev + 1e-9, 'baja con la distancia');
      prev = el;
    }
  }
  // Otro tipo (sin tabla): el ángulo fijo de siempre
  assert.equal(lobElevationDeg('v2:granada-fragmentacion', 20, { minRange: 0, range: 50 }), null);
});

test('servidor: el mortero lanza con el ángulo de la tabla; en tiro corto la granada sube mucho más que antes', () => {
  const room = flightRoom();
  const spec = WEAPONS.mortar_60mm;
  const origin = { x: 0, y: 10, z: 0 };
  const target = { x: 0, y: 10, z: -20 };
  room.launchHeavyProjectile({ id: 'a' }, origin, { x: 0, y: 0, z: -1 }, spec, 0, target);
  const pr = [...room.projectiles.values()][0];
  const el = (Math.atan2(pr.vy, Math.hypot(pr.vx, pr.vz)) * 180) / Math.PI;
  assert.ok(Math.abs(el - lobElevationDeg('mortar', 20, spec)) < 1e-6, `elevación ${el}`);
  const apex = (pr.vy * pr.vy) / (2 * EXPLOSIVE_GRAVITY);
  const old = solveLobVelocity(origin, target, EXPLOSIVES.mortar.launchAngleDeg);
  const apexOld = (old.y * old.y) / (2 * EXPLOSIVE_GRAVITY);
  assert.ok(apex > apexOld * 2.5, `cumbre ${apex.toFixed(1)} m (antes ${apexOld.toFixed(1)} m)`);
  // Sigue cayendo en el punto pedido
  const T = (2 * pr.vy) / EXPLOSIVE_GRAVITY;
  assert.ok(Math.abs(pr.z + pr.vz * T - target.z) < 1e-6 && Math.abs(pr.x + pr.vx * T - target.x) < 1e-6);
});
