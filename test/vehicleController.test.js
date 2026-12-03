// test/vehicleController.test.js
// Física compartida de los vehículos: motor, frenos, giro, derrape, terreno, cuestas, saltos y agua.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { createVehicleState, stepVehicle, createVehicleEvents, VEHICLE_CARRY_FIELDS } from '../shared/physics/vehicleController.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';
import { PLAYER_INPUT_BUTTONS, SIM_DT, WATER_LEVEL } from '../shared/config.js';

/**
 * Mapa falso: suelo dado por `ground(x, z)` y lecho de agua opcional `bed(x, z)` (si devuelve un número, hay agua
 * con la superficie en WATER_LEVEL).
 */
function fakeMap(ground, bed = () => null) {
  return {
    getGroundHeightAt: (x, z) => {
      const b = bed(x, z);
      return b === null ? ground(x, z) : b;
    },
    getTerrainHeightAt: (x, z) => {
      const b = bed(x, z);
      return b === null ? ground(x, z) : b;
    },
    isInWater: (x, y, z) => bed(x, z) !== null && y <= WATER_LEVEL + 0.01,
    getFloorBelowY: (x, y, z) => (bed(x, z) === null ? ground(x, z) : bed(x, z)),
    colliders: { queryNear: () => [] }
  };
}
const flat = fakeMap(() => 20);

function run(veh, input, seconds, map = flat, ev = createVehicleEvents(), each = null) {
  const n = Math.round(seconds / SIM_DT);
  for (let i = 0; i < n; i++) {
    stepVehicle(veh, input, SIM_DT, map, ev);
    each?.(veh, ev);
  }
  return veh;
}
const gas = { moveX: 0, moveZ: 1, buttons: 0 };

test('acelera hasta su máxima y no la pasa', () => {
  for (const id of ['hummer', 'moto', 'bicycle']) {
    // Lejos del borde del mapa (a 24 m/s, 15 s son 360 m)
    const v = run(createVehicleState(id, 0, 20, -300, 0), gas, 15);
    const max = VEHICLE_TYPES[id].maxSpeed;
    assert.ok(v.speed > 0.9 * max && v.speed <= max + 1e-6, `${id}: ${v.speed.toFixed(2)} de ${max}`);
    assert.ok(v.z > -250, `${id} avanzó hacia +Z (rumbo 0)`);
  }
});

test('frena y da reversa sin pasar su máxima atrás', () => {
  const v = run(createVehicleState('hummer', 0, 20, 0, 0), gas, 4);
  assert.ok(v.speed > 15);
  let stoppedAt = -1;
  let t = 0;
  run(v, { moveX: 0, moveZ: -1, buttons: 0 }, 8, flat, createVehicleEvents(), (s) => {
    t += SIM_DT;
    if (stoppedAt < 0 && s.speed <= 0) stoppedAt = t;
  });
  assert.ok(stoppedAt > 0 && stoppedAt < 3, `para en ${stoppedAt.toFixed(2)} s`);
  assert.ok(v.speed < 0 && v.speed >= -VEHICLE_TYPES.hummer.maxReverse - 1e-6, `reversa ${v.speed.toFixed(2)}`);
});

test('gira menos a alta velocidad', () => {
  const turnAt = (speed) => {
    const v = createVehicleState('hummer', 0, 20, 0, 0);
    v.speed = speed;
    v.vz = speed;
    const h0 = v.heading;
    // Mantener la velocidad: acelerador justo para sostenerla
    run(v, { moveX: 1, moveZ: speed > 10 ? 1 : 0.3, buttons: 0 }, 1);
    return Math.abs(v.heading - h0);
  };
  assert.ok(turnAt(5) > turnAt(20) * 1.2, `5 m/s ${turnAt(5).toFixed(2)} rad vs 20 m/s ${turnAt(20).toFixed(2)} rad`);
});

test('freno de mano: derrapa (mucha más velocidad lateral)', () => {
  const lateral = (buttons) => {
    const v = run(createVehicleState('hummer', 0, 20, 0, 0), gas, 4);
    let maxLat = 0;
    run(v, { moveX: 1, moveZ: 1, buttons }, 0.8, flat, createVehicleEvents(), (s) => {
      const fx = Math.sin(s.heading);
      const fz = Math.cos(s.heading);
      maxLat = Math.max(maxLat, Math.abs(s.vx * fz - s.vz * fx));
    });
    return maxLat;
  };
  const normal = lateral(0);
  const drift = lateral(PLAYER_INPUT_BUTTONS.JUMP);
  assert.ok(drift > 2 * normal && drift > 1.5, `lateral ${normal.toFixed(2)} → ${drift.toFixed(2)} m/s`);
});

test('sin conductor se detiene', () => {
  const v = run(createVehicleState('moto', 0, 20, 0, 0), gas, 3);
  assert.ok(v.speed > 12);
  run(v, null, 6);
  assert.ok(Math.abs(v.speed) < 0.1, `velocidad ${v.speed.toFixed(3)}`);
});

test('sigue el terreno: en una rampa se inclina y no se entierra', () => {
  const slope = 0.2; // ~11°
  const ramp = fakeMap((x, z) => 20 + Math.max(0, z) * slope);
  const v = createVehicleState('hummer', 0, 20, -10, 0);
  let minClear = Infinity;
  run(v, gas, 4, ramp, createVehicleEvents(), (s) => {
    minClear = Math.min(minClear, s.y - ramp.getGroundHeightAt(s.x, s.z, s.y));
  });
  assert.ok(v.z > 15, 'subió la rampa');
  assert.ok(Math.abs(v.pitch - Math.atan(slope)) < 0.05, `cabeceo ${v.pitch.toFixed(3)} vs ${Math.atan(slope).toFixed(3)}`);
  assert.ok(minClear > -0.02, `nunca bajo el suelo (${minClear.toFixed(3)})`);
  // De lado en una ladera: alabeo
  const side = fakeMap((x) => 20 + x * 0.25);
  const w = run(createVehicleState('hummer', 0, 20, 0, 0), null, 1, side);
  assert.ok(Math.abs(w.roll - Math.atan(0.25)) < 0.05, `alabeo ${w.roll.toFixed(3)}`);
});

test('cuesta muy empinada: resbala y no sube', () => {
  const wall = fakeMap((x, z) => 20 + Math.max(0, z) * Math.tan(0.75)); // ~43°
  for (const id of ['moto', 'bicycle', 'hummer']) {
    const v = createVehicleState(id, 0, 20, -3, 0);
    run(v, gas, 6, wall);
    assert.ok(v.z < 3, `${id} subió hasta z ${v.z.toFixed(2)}`);
  }
});

test('en una loma sale volando y aterriza', () => {
  // Rampa corta que termina en caída
  const jump = fakeMap((x, z) => (z > 0 && z < 8 ? 20 + z * 0.35 : 20));
  const v = createVehicleState('moto', 0, 20, -60, 0);
  const ev = createVehicleEvents();
  let air = 0;
  let landed = 0;
  run(v, gas, 6, jump, ev, (s, e) => {
    if (!s.onGround) air += SIM_DT;
    if (e.landedSpeed > 0) landed = Math.max(landed, e.landedSpeed);
  });
  assert.ok(air > 0.25, `en el aire ${air.toFixed(2)} s`);
  assert.ok(landed > 1, `aterrizó a ${landed.toFixed(2)} m/s`);
});

test('río hondo: se para, se apaga el motor y queda sobre el lecho', () => {
  // Agua de 1.5 m desde z = 10 (más que el vadeo del Hummer)
  const river = fakeMap(() => WATER_LEVEL + 0.5, (x, z) => (z > 10 ? WATER_LEVEL - 1.5 : null));
  const v = createVehicleState('hummer', 0, WATER_LEVEL + 0.5, 0, 0);
  const ev = createVehicleEvents();
  let drowned = false;
  run(v, gas, 8, river, ev, (s, e) => {
    drowned ||= e.drowned;
  });
  assert.ok(drowned, 'evento de motor ahogado');
  assert.equal(v.engine, false);
  assert.ok(Math.abs(v.speed) < 0.05);
  assert.ok(v.y >= WATER_LEVEL - 1.5 - 0.02, `sobre el lecho (${v.y.toFixed(2)})`);
  // Agua poco honda (vado de 0.5 m): el Hummer cruza
  const ford = fakeMap(() => WATER_LEVEL + 0.5, (x, z) => (z > 10 && z < 30 ? WATER_LEVEL - 0.5 : null));
  const w = run(createVehicleState('hummer', 0, WATER_LEVEL + 0.5, 0, 0), gas, 8, ford);
  assert.ok(w.engine && w.z > 40, 'cruzó el vado');
});

test('estado plano, campos internos declarados y sin asignar memoria por paso', () => {
  const v = createVehicleState('hummer', 0, 20, 0, 0);
  for (const [k, val] of Object.entries(v)) assert.ok(typeof val !== 'object' || val === null, `${k} es un objeto`);
  for (const k of VEHICLE_CARRY_FIELDS) assert.ok(k in v, k);
  const keys = Object.keys(v).join();
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const ev = createVehicleEvents();
  const inputs = [gas, { moveX: 1, moveZ: 1, buttons: PLAYER_INPUT_BUTTONS.JUMP }, null];
  for (let i = 0; i < 3000; i++) stepVehicle(v, inputs[i % 3], SIM_DT, flat, ev);
  gc();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 30000; i++) stepVehicle(v, inputs[i % 3], SIM_DT, flat, ev);
  gc();
  const grew = process.memoryUsage().heapUsed - before;
  assert.ok(grew < 256 * 1024, `creció ${(grew / 1024).toFixed(0)} KB en 30000 pasos`);
  assert.equal(Object.keys(v).join(), keys, 'no aparecen campos nuevos');
});

// ---------------- Tarea 3: choques con el mundo y vuelco ----------------
import { generateCocoraMap } from '../shared/mapData.js';
import { WORLD_HALF } from '../shared/config.js';
import { BRIDGE_Z_COORDS } from '../shared/map/pois.data.js';

let _realMap = null;
const realMap = () => (_realMap ??= generateCocoraMap(7));

/** ¿Algún círculo del cuerpo dentro de un collider que tapa a la altura del vehículo? (devuelve el peor hundimiento) */
function worstPenetration(map, v) {
  const t = VEHICLE_TYPES[v.type];
  let worst = 0;
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  for (const c of t.bodyCircles) {
    const cx = v.x + fx * c.z;
    const cz = v.z + fz * c.z;
    for (const k of map.colliders.queryNear(cx, cz, c.r + 3)) {
      if (k.enabled === false || k.maxY <= v.y + 0.5 || k.minY >= v.y + t.height) continue;
      let d;
      if (k.type === 'cylinder') d = Math.hypot(cx - k.x, cz - k.z) - k.r;
      else {
        const qx = Math.max(k.minX - cx, 0, cx - k.maxX);
        const qz = Math.max(k.minZ - cz, 0, cz - k.maxZ);
        d = Math.hypot(qx, qz);
      }
      worst = Math.max(worst, c.r - d);
    }
  }
  return worst;
}

test('contra una casa: no la atraviesa y se registra el choque', () => {
  const map = realMap();
  // Cimiento de una casa de Salento: cara sur en z = -27.1 entre x 48.4 y 63.6
  const y = map.getGroundHeightAt(56, -75, 99);
  const v = createVehicleState('hummer', 56, y, -75, 0);
  let crash = 0;
  let worst = 0;
  run(v, gas, 6, map, createVehicleEvents(), (s, e) => {
    crash = Math.max(crash, e.crashSpeed);
    worst = Math.max(worst, worstPenetration(map, s));
  });
  assert.ok(v.z < -27.1, `quedó fuera de la casa (z ${v.z.toFixed(2)})`);
  assert.ok(worst < 0.08, `se hundió ${worst.toFixed(3)} m en un collider`);
  assert.ok(crash > 10, `velocidad del choque ${crash.toFixed(1)}`);
});

test('roza una pared en ángulo: se desliza a lo largo', () => {
  const map = realMap();
  const y = map.getGroundHeightAt(40, -40, 99);
  // 60° desde +Z hacia +X: llega a la cara sur con 30° respecto a la pared
  const v = createVehicleState('hummer', 40, y, -40, Math.PI / 3);
  run(v, gas, 2.5, map);
  const before = Math.hypot(v.vx, v.vz);
  let after = 0;
  let hit = false;
  run(v, gas, 1.2, map, createVehicleEvents(), (s, e) => {
    hit ||= e.crashSpeed > 0;
    after = Math.hypot(s.vx, s.vz);
  });
  assert.ok(hit, 'tocó la pared');
  assert.ok(after > 0.5 * before, `${before.toFixed(1)} → ${after.toFixed(1)} m/s`);
});

test('contra un árbol: no lo atraviesa', () => {
  const map = realMap();
  const tree = map.colliders.allColliders.find((c) => c.tag === 'tree_trunk' && c.r > 0.5 && map.getSlopeAt(c.x, c.z - 12) < 0.15 && map.colliders.queryNear(c.x, c.z - 6, 5).every((k) => k === c || k.tag === 'tree_trunk'));
  assert.ok(tree, 'árbol en terreno llano');
  const v = createVehicleState('moto', tree.x, map.getGroundHeightAt(tree.x, tree.z - 14, 99), tree.z - 14, 0);
  let worst = 0;
  let crash = 0;
  run(v, gas, 3, map, createVehicleEvents(), (s, e) => {
    worst = Math.max(worst, worstPenetration(map, s));
    crash = Math.max(crash, e.crashSpeed);
  });
  assert.ok(worst < 0.08, `se hundió ${worst.toFixed(3)} m`);
  assert.ok(crash > 5, `choque ${crash.toFixed(1)}`);
});

test('puente: lo cruza por encima del agua', () => {
  const map = realMap();
  const z = BRIDGE_Z_COORDS[1];
  const v = createVehicleState('hummer', -35, map.getGroundHeightAt(-35, z, 99), z, -Math.PI / 2);
  let minOverWater = Infinity;
  run(v, gas, 5, map, createVehicleEvents(), (s) => {
    if (s.x < -54 && s.x > -70) minOverWater = Math.min(minOverWater, s.y);
  });
  assert.ok(v.x < -75, `cruzó (x ${v.x.toFixed(1)})`);
  assert.ok(minOverWater > WATER_LEVEL + 1, `sobre el agua a ${minOverWater.toFixed(2)} m (agua ${WATER_LEVEL})`);
});

test('borde del mapa: no sale', () => {
  const edge = fakeMap(() => 20);
  const v = createVehicleState('moto', WORLD_HALF - 40, 20, 0, Math.PI / 2);
  run(v, gas, 30, edge);
  assert.ok(Math.abs(v.x) <= WORLD_HALF - 3 + 1e-9, `x ${v.x.toFixed(2)}`);
});

test('vuelco: un alabeo extremo lo voltea y ya no se conduce', () => {
  const cliff = fakeMap((x) => 20 + x * Math.tan(1.25));
  const v = createVehicleState('hummer', 0, 20, 0, 0);
  const ev = createVehicleEvents();
  let now = false;
  run(v, null, 1.5, cliff, ev, (s, e) => {
    now ||= e.flippedNow;
  });
  assert.ok(v.flipped && now, `alabeo ${v.roll.toFixed(2)}`);
  const z0 = v.z;
  run(v, gas, 2, fakeMap(() => 20));
  assert.ok(Math.abs(v.z - z0) < 0.5, 'volcado no avanza');
});

test('parado no sale volando: subir un escalón o asentarse en una ladera no es un salto', () => {
  const step = fakeMap((x, z) => (z > 0.8 ? 20.35 : 20));
  const v = createVehicleState('hummer', 0, 20, 0, Math.PI / 2);
  const ev = createVehicleEvents();
  let air = 0;
  run(v, null, 1, step, ev, (s) => {
    if (!s.onGround) air++;
  });
  assert.equal(air, 0, 'siempre en el suelo');
  assert.ok(v.y < 20.5, `y ${v.y.toFixed(2)}`);
});
