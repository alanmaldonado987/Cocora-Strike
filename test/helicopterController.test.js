// test/helicopterController.test.js
// Física de vuelo del helicóptero (shared/physics/helicopterController.js, por stepVehicle): arranque del rotor,
// subir/mantener/bajar, techo y borde del mapa, avance y giro, caída sin piloto, choques y aterrizaje.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { createVehicleState, stepVehicle, createVehicleEvents, VEHICLE_CARRY_FIELDS } from '../shared/physics/vehicleController.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';
import { PLAYER_INPUT_BUTTONS, SIM_DT, WORLD_HALF } from '../shared/config.js';
import { generateCocoraMap } from '../shared/mapData.js';
import { fincaApproachAny } from './helpers/mapSpots.js';

const B = PLAYER_INPUT_BUTTONS;
const F = VEHICLE_TYPES.helicopter.flight;

function fakeMap(ground) {
  return {
    getGroundHeightAt: (x, z) => ground(x, z),
    getTerrainHeightAt: (x, z) => ground(x, z),
    isInWater: () => false,
    getFloorBelowY: (x, y, z) => ground(x, z),
    colliders: { queryNear: () => [] }
  };
}
const flat = fakeMap(() => 20);
let _real = null;
const realMap = () => (_real ??= generateCocoraMap(7));

function run(veh, input, seconds, map = flat, ev = createVehicleEvents(), each = null) {
  const n = Math.round(seconds / SIM_DT);
  for (let i = 0; i < n; i++) {
    stepVehicle(veh, input, SIM_DT, map, ev);
    each?.(veh, ev);
  }
  return veh;
}
const inp = (moveZ = 0, moveX = 0, buttons = 0) => ({ moveZ, moveX, buttons });
const UP = inp(0, 0, B.JUMP);
const HOLD = inp();
/** Helicóptero ya en el aire con el rotor a régimen. */
function flying(x = 0, y = 60, z = 0, heading = 0) {
  const h = createVehicleState('helicopter', x, y, z, heading);
  h.rotor = 1;
  h.onGround = false;
  return h;
}

test('no despega hasta que el rotor llega a régimen', () => {
  const h = createVehicleState('helicopter', 0, 20, 0, 0);
  assert.equal(h.rotor, 0);
  run(h, UP, 1);
  assert.ok(h.y < 20.05, `a 1 s sigue en el suelo (y ${h.y.toFixed(2)})`);
  assert.ok(h.rotor > 0.3 && h.rotor < 0.5, `rotor ${h.rotor.toFixed(2)}`);
  run(h, UP, 3);
  assert.ok(h.y > 25, `a 4 s ya subió (y ${h.y.toFixed(2)})`);
  assert.equal(h.onGround, false);
});

test('sube, se mantiene y baja', () => {
  const h = flying(0, 40);
  run(h, UP, 3);
  assert.ok(Math.abs(h.vy - F.climb) < F.climb * 0.1, `sube a ${h.vy.toFixed(2)} m/s`);
  run(h, HOLD, 2);
  assert.ok(Math.abs(h.vy) < 0.3, `se mantiene (vy ${h.vy.toFixed(2)})`);
  const y0 = h.y;
  run(h, HOLD, 3);
  assert.ok(Math.abs(h.y - y0) < 0.5, 'quieto en el aire');
  run(h, inp(0, 0, B.CROUCH), 3);
  assert.ok(h.vy < 0 && h.vy >= -F.descend - 0.01, `baja a ${h.vy.toFixed(2)} m/s`);
});

test('techo 110 m sobre el terreno y nunca fuera del mapa', () => {
  const h = flying(0, 100);
  run(h, UP, 20);
  assert.ok(h.y <= 20 + F.ceiling + 0.01, `y ${h.y.toFixed(2)}`);
  assert.ok(h.y > 20 + F.ceiling - 1, 'llega al techo');
  const e = flying(WORLD_HALF - 20, 60, 0, Math.PI / 2);
  run(e, inp(1), 10);
  assert.ok(e.x <= WORLD_HALF - 3 + 1e-6, `x ${e.x.toFixed(2)}`);
});

test('avanza a 38 m/s (45,6 con Shift) y gira con A/D sin derivar', () => {
  const h = flying(0, 60, -250);
  run(h, inp(1), 10);
  assert.ok(Math.abs(h.speed - F.maxSpeed) < 0.5, `${h.speed.toFixed(1)} m/s`);
  assert.ok(Math.abs(h.vx) < 0.2, 'recto');
  assert.ok(h.pitch < -0.1, `morro abajo (${h.pitch.toFixed(2)})`);
  const b = flying(0, 60, -250);
  run(b, inp(1, 0, B.SPRINT), 10);
  assert.ok(Math.abs(b.speed - F.maxSpeed * F.boostMult) < 0.6, `${b.speed.toFixed(1)} m/s con Shift`);
  // Girar a la derecha desde parado: el rumbo baja (como en tierra) y no se desplaza
  const g = flying(0, 60, 0);
  run(g, inp(0, 1), 1);
  assert.ok(g.heading < -0.8, `rumbo ${g.heading.toFixed(2)}`);
  assert.ok(Math.hypot(g.x, g.z) < 0.3, 'gira en el sitio');
  assert.ok(Math.abs(g.y - 60) < 0.3, 'sin perder altura');
});

test('sin piloto cae y el golpe se registra', () => {
  const h = flying(0, 80);
  let landed = 0;
  run(h, null, 12, flat, createVehicleEvents(), (s, e) => (landed = Math.max(landed, e.landedSpeed)));
  assert.equal(h.onGround, true);
  assert.ok(Math.abs(h.y - 20) < 0.05);
  assert.ok(landed > 10, `golpe a ${landed.toFixed(1)} m/s`);
  assert.ok(landed <= F.fallSpeed + 0.01, 'como mucho a la velocidad de caída');
  assert.ok(h.rotor < 0.05, 'el rotor se paró');
});

test('aterriza suave en el suelo', () => {
  const h = flying(0, 26);
  let landed = 0;
  run(h, inp(0, 0, B.CROUCH), 3, flat, createVehicleEvents(), (s, e) => (landed = Math.max(landed, e.landedSpeed)));
  assert.equal(h.onGround, true);
  assert.ok(landed < 8, `golpe ${landed.toFixed(1)}`);
  // Ya en el suelo y sin teclas, no se desliza
  run(h, HOLD, 2);
  assert.ok(Math.hypot(h.vx, h.vz) < 0.05);
});

/** Peor hundimiento de cabina y botalón en un collider (a su altura). */
function worstPenetration(map, v) {
  const t = VEHICLE_TYPES.helicopter;
  let worst = 0;
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  for (const [circles, y0, y1] of [[t.bodyCircles, 0.3, 2.4], [t.tailCircles, 1.2, 2.0]]) {
    for (const c of circles) {
      const cx = v.x + fx * c.z;
      const cz = v.z + fz * c.z;
      for (const k of map.colliders.queryNear(cx, cz, c.r + 3)) {
        if (k.enabled === false || k.maxY <= v.y + y0 || k.minY >= v.y + y1) continue;
        let d;
        if (k.type === 'cylinder') d = Math.hypot(cx - k.x, cz - k.z) - k.r;
        else d = Math.hypot(Math.max(k.minX - cx, 0, cx - k.maxX), Math.max(k.minZ - cz, 0, cz - k.maxZ));
        worst = Math.max(worst, c.r - d);
      }
    }
  }
  return worst;
}

test('contra una casa y un tronco no los atraviesa', () => {
  const map = realMap();
  // Contra una casa destructible a 1,5 m del suelo, por un carril libre (ancho del rotor) y parejo de 22 a 32 m
  const lane = fincaApproachAny(map, [
    { dist: 32, halfW: 4.6, maxRise: 0.6 },
    { dist: 26, halfW: 4.2, maxRise: 0.6 },
    { dist: 22, halfW: 4.0, maxRise: 0.7 }
  ]);
  const g = map.getGroundHeightAt(lane.x, lane.z, 99);
  const h = flying(lane.x, g + 1.5, lane.z, lane.heading);
  let crash = 0;
  let worst = 0;
  run(h, inp(1), 6, map, createVehicleEvents(), (s, e) => {
    crash = Math.max(crash, e.crashSpeed, e.rotorStrike);
    worst = Math.max(worst, worstPenetration(map, s));
  });
  const depth = lane.depthFromFace(h.x, h.z);
  assert.ok(depth < 3, `fuera de la casa (${depth.toFixed(2)} m pasada la cara)`);
  assert.ok(worst < 0.08, `se hundió ${worst.toFixed(3)} m`);
  assert.ok(crash > 10, `choque a ${crash.toFixed(1)} m/s`);

  // (el tronco tiene que llegar a la altura del vuelo: en una ladera, uno más abajo queda por debajo del helicóptero)
  const flightY = (c) => map.getGroundHeightAt(c.x, c.z - 22, 99) + 2;
  const tree = map.colliders.allColliders.find((c) => c.tag === 'tree_trunk' && c.r > 0.5 && c.minY < flightY(c) - 1 && c.maxY > flightY(c) + 2 && map.getSlopeAt(c.x, c.z - 20) < 0.15 && map.colliders.queryNear(c.x, c.z - 10, 10).every((k) => k === c || k.maxY < map.getGroundHeightAt(c.x, c.z - 10, 99) + 1));
  assert.ok(tree, 'árbol con el camino libre');
  const ty = map.getGroundHeightAt(tree.x, tree.z - 22, 99);
  const t = flying(tree.x, ty + 2, tree.z - 22, 0);
  let tw = 0;
  let tc = 0;
  run(t, inp(1), 4, map, createVehicleEvents(), (s, e) => {
    tw = Math.max(tw, worstPenetration(map, s));
    tc = Math.max(tc, e.crashSpeed, e.rotorStrike);
  });
  assert.ok(tw < 0.08, `se hundió ${tw.toFixed(3)} m en el tronco`);
  assert.ok(tc > 5, `choque ${tc.toFixed(1)}`);
});

test('helicóptero: estado plano, sin asignar memoria por paso', () => {
  const h = flying(0, 60);
  for (const [k, val] of Object.entries(h)) assert.ok(typeof val !== 'object' || val === null, `${k} es un objeto`);
  for (const k of VEHICLE_CARRY_FIELDS) assert.ok(k in h, k);
  const keys = Object.keys(h).join();
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const ev = createVehicleEvents();
  const inputs = [inp(1, 0.5, B.JUMP), inp(-1, -1, B.CROUCH), inp(0.5, 0, B.SPRINT), null];
  for (let i = 0; i < 3000; i++) stepVehicle(h, inputs[(i >> 6) % 4], SIM_DT, flat, ev);
  gc();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 30000; i++) stepVehicle(h, inputs[(i >> 6) % 4], SIM_DT, flat, ev);
  gc();
  const grew = process.memoryUsage().heapUsed - before;
  assert.ok(grew < 256 * 1024, `creció ${(grew / 1024).toFixed(0)} KB en 30000 pasos`);
  assert.equal(Object.keys(h).join(), keys, 'no aparecen campos nuevos');
});

test('bajar con C hasta el suelo frena solo cerca del suelo y no daña', () => {
  const h = flying(0, 45);
  let landed = 0;
  run(h, inp(0, 0, B.CROUCH), 12, flat, createVehicleEvents(), (s, e) => (landed = Math.max(landed, e.landedSpeed)));
  assert.equal(h.onGround, true);
  assert.ok(landed > 0 && landed < 4, `se posó a ${landed.toFixed(2)} m/s (daño a partir de 4)`);
});
