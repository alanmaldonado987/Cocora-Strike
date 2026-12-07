// test/vehicleSeat.test.js
// El jugador dentro de un vehículo: el conductor lo mueve con sus entradas, todos van en su asiento, dentro no se
// salta ni se agacha, se baja sin quedar dentro de nada y la reconciliación reproduce la predicción.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepPlayer, createPlayerKinematicState } from '../shared/physics/playerController.js';
import { createVehicleState } from '../shared/physics/vehicleController.js';
import { capturePredictionCarry, resimulateFromServer } from '../shared/physics/reconcile.js';
import { VEHICLE_TYPES, seatWorldPos, findExitPosition, SEATED_FEET_BELOW_SEAT } from '../shared/vehicles.js';
import { PLAYER_STATE, PLAYER_INPUT_BUTTONS, SIM_DT, PLAYER_RADIUS, PLAYER_HEIGHT } from '../shared/mapData.js';
import { resolveSlidingHorizontal } from '../shared/physics/collision.js';
import { wallArena } from './helpers/mapSpots.js';

const flat = {
  getGroundHeightAt: () => 20,
  getTerrainHeightAt: () => 20,
  isInWater: () => false,
  getFloorBelowY: () => 20,
  getBlock: () => 0,
  getTopSolidY: () => 20,
  getSurfaceAt: () => null,
  colliders: { queryNear: () => [] }
};

function seated(seat, veh) {
  const p = createPlayerKinematicState({ x: veh.x, y: veh.y, z: veh.z });
  p.state = PLAYER_STATE.VEHICLE;
  p.vehicleId = 'v1';
  p.seat = seat;
  return p;
}
const gas = (seq) => ({ seq, moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 });

test('conductor: sus entradas mueven el vehículo y él va en el asiento', () => {
  const veh = createVehicleState('hummer', 0, 20, 0, 0);
  const p = seated(0, veh);
  for (let i = 1; i <= 30; i++) stepPlayer(p, gas(i), SIM_DT, flat, { vehicle: veh });
  assert.ok(veh.z > 0.5, `el vehículo avanzó (${veh.z.toFixed(2)})`);
  const s = seatWorldPos(veh, VEHICLE_TYPES.hummer, 0, { x: 0, y: 0, z: 0 });
  assert.ok(Math.hypot(p.x - s.x, p.z - s.z) < 1e-6 && Math.abs(p.y - (s.y - SEATED_FEET_BELOW_SEAT)) < 1e-6, 'en su asiento');
  assert.equal(p.state, PLAYER_STATE.VEHICLE);
  assert.equal(p.moveMode, 'vehicle');
});

test('pasajero: sus entradas no mueven el vehículo', () => {
  const veh = createVehicleState('hummer', 0, 20, 0, 0);
  const p = seated(2, veh);
  for (let i = 1; i <= 30; i++) stepPlayer(p, gas(i), SIM_DT, flat, { vehicle: veh });
  assert.equal(veh.z, 0);
  const s = seatWorldPos(veh, VEHICLE_TYPES.hummer, 2, { x: 0, y: 0, z: 0 });
  assert.ok(Math.hypot(p.x - s.x, p.z - s.z) < 1e-6);
});

test('dentro no salta, no se agacha ni se tira al suelo', () => {
  const veh = createVehicleState('moto', 0, 20, 0, 0);
  const p = seated(1, veh);
  const B = PLAYER_INPUT_BUTTONS;
  for (let i = 1; i <= 20; i++) stepPlayer(p, { seq: i, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: B.JUMP | B.CROUCH | B.PRONE | B.SLIDE }, SIM_DT, flat, { vehicle: veh });
  assert.equal(p.isCrouching, false);
  assert.equal(p.isProne, false);
  assert.equal(p.isSliding, false);
  const s = seatWorldPos(veh, VEHICLE_TYPES.moto, 1, { x: 0, y: 0, z: 0 });
  assert.ok(Math.abs(p.y - (s.y - SEATED_FEET_BELOW_SEAT)) < 1e-6, 'no se levantó del asiento');
});

test('bajar con el lado bloqueado: sale por otro lado, nunca dentro de un obstáculo', () => {
  // Hummer mirando a -X con su izquierda (lado del conductor) pegada a la cara sur de un muro (z = 0)
  const map = wallArena([[-30, 30, 19, 24, 0, 0.4]]);
  const z = -1.25;
  const veh = createVehicleState('hummer', 0, map.getGroundHeightAt(0, z), z, -Math.PI / 2);
  const out = { x: 0, y: 0, z: 0 };
  const onGround = findExitPosition(map, veh, VEHICLE_TYPES.hummer, 0, out);
  assert.equal(onGround, true);
  assert.ok(out.z < z, `salió por el lado libre (z ${out.z.toFixed(2)})`);
  const r = resolveSlidingHorizontal(map, out.x, out.y, out.z, PLAYER_RADIUS, PLAYER_HEIGHT);
  assert.ok(Math.hypot(r.x - out.x, r.z - out.z) < 0.05, 'fuera de todo collider');
  // Todo bloqueado (falso mapa con un collider gigante): sale por arriba
  const boxed = { ...flat, colliders: { queryNear: () => [{ type: 'box', minX: -50, maxX: 50, minZ: -50, maxZ: 50, minY: 0, maxY: 40 }] } };
  const v2 = createVehicleState('hummer', 0, 20, 0, 0);
  assert.equal(findExitPosition(boxed, v2, VEHICLE_TYPES.hummer, 0, out), false);
  assert.ok(out.y >= 20 + VEHICLE_TYPES.hummer.height, 'sobre el techo');
});

test('reconciliación: re-simular desde el estado del servidor reproduce la predicción del conductor', () => {
  const veh = createVehicleState('hummer', 0, 20, 0, 0);
  const p = seated(0, veh);
  const steps = [];
  for (let i = 1; i <= 30; i++) steps.push({ seq: i, moveX: i > 12 ? 1 : 0, moveZ: 1, yaw: 0, pitch: 0, buttons: i > 20 ? PLAYER_INPUT_BUTTONS.JUMP : 0 });
  let snap = null;
  let vehSnap = null;
  let carry = null;
  for (let i = 0; i < 30; i++) {
    stepPlayer(p, steps[i], SIM_DT, flat, { vehicle: veh });
    if (i === 19) {
      snap = { ...p, animWalk: p.walkPhase, lastSeq: 20 };
      vehSnap = { ...veh };
      carry = capturePredictionCarry(p, veh);
    }
  }
  const probe = {};
  resimulateFromServer(probe, snap, carry, p, steps.slice(20), flat, { vehicleSnap: vehSnap });
  assert.ok(probe.vehicle, 'devuelve el vehículo re-simulado');
  assert.ok(Math.hypot(probe.vehicle.x - veh.x, probe.vehicle.z - veh.z) < 1e-6, 'mismo vehículo');
  assert.ok(Math.abs(probe.vehicle.heading - veh.heading) < 1e-9);
  assert.ok(Math.hypot(probe.x - p.x, probe.z - p.z) < 1e-6, 'mismo jugador');
});

test('reconciliación recién subido (sin campos internos del vehículo en el carry): nada sale NaN', () => {
  // La fila del snapshot no trae yawRate/boostT/...; el carry del último paso confirmado era caminando (sin vehículo)
  for (const type of ['helicopter', 'hummer']) {
    const veh = createVehicleState(type, 0, 20, 0, 0);
    veh.rotor = 1;
    const p = seated(0, veh);
    const row = { type, x: 0, y: 20, z: 0, heading: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0, hp: 1000, engine: true, flipped: false, onGround: true, rotor: 1 };
    const snap = { ...p, animWalk: 0, lastSeq: 1 };
    const walkCarry = capturePredictionCarry(p);
    const steps = [];
    for (let i = 2; i <= 30; i++) steps.push({ seq: i, moveX: 1, moveZ: 1, yaw: 0, pitch: 0, buttons: PLAYER_INPUT_BUTTONS.JUMP });
    const probe = {};
    resimulateFromServer(probe, snap, walkCarry, { ...p, vehiclePred: veh }, steps, flat, { vehicleSnap: row });
    for (const k of ['x', 'y', 'z', 'heading', 'yawRate', 'boostT', 'boostCd', 'flipT', 'steer']) {
      assert.ok(Number.isFinite(probe.vehicle[k]), `${type}: ${k} = ${probe.vehicle[k]}`);
    }
    assert.ok(Number.isFinite(probe.x) && Number.isFinite(probe.z), `${type}: jugador`);
  }
});
