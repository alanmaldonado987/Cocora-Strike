// test/prone.test.js
// Cuerpo a tierra (X): tirarse al suelo, arrastrarse lento, levantarse con X / Espacio / correr, pasar a agachado
// con C, no levantarse bajo un techo bajo, y la reconciliación lo reconstruye desde el modo de movimiento.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SIM_DT,
  MOVEMENT_CONFIG,
  MOVE_MODE,
  PLAYER_STATE,
  PLAYER_INPUT_BUTTONS,
  SpatialCollisionIndex,
  createPlayerKinematicState,
  stepPlayer,
  isProneMoveMode
} from '../shared/mapData.js';
import { resimulateFromServer } from '../shared/physics/reconcile.js';

const B = PLAYER_INPUT_BUTTONS;

function flatArena() {
  const ground = () => 30;
  return {
    colliders: new SpatialCollisionIndex(8),
    windows: [],
    getTerrainHeightAt: ground,
    getGroundHeightAt: ground,
    getFloorBelowY: ground,
    isInWater: () => false
  };
}

const step = (s, arena, buttons = 0, moveZ = 0, n = 1) => {
  for (let i = 0; i < n; i++) stepPlayer(s, { moveX: 0, moveZ, yaw: 0, pitch: 0, buttons }, SIM_DT, arena);
};
const lockSteps = Math.ceil(MOVEMENT_CONFIG.proneTransitionSec / SIM_DT) + 1;

function settledPlayer(arena) {
  const p = createPlayerKinematicState({ x: 0, y: 30, z: 0, onGround: true, state: PLAYER_STATE.GROUND });
  step(p, arena, 0, 0, 5);
  return p;
}

test('cuerpo a tierra: X tira al suelo, quieto durante la transición y luego se arrastra lento', () => {
  const arena = flatArena();
  const p = settledPlayer(arena);
  step(p, arena, B.PRONE, 1);
  assert.equal(p.isProne, true);
  assert.equal(p.moveMode, MOVE_MODE.PRONE_IDLE);
  // Mientras dura la transición no avanza
  const z0 = p.z;
  step(p, arena, 0, 1, Math.floor(MOVEMENT_CONFIG.proneTransitionSec / SIM_DT) - 2);
  assert.ok(Math.abs(p.z - z0) < 0.05, `avanzó ${p.z - z0} m durante la transición`);
  step(p, arena, 0, 1, 60);
  assert.equal(p.moveMode, MOVE_MODE.PRONE_CRAWL);
  const speed = Math.hypot(p.vx, p.vz);
  assert.ok(Math.abs(speed - MOVEMENT_CONFIG.proneSpeed) < 0.1, `velocidad arrastrándose ${speed}`);
  assert.ok(isProneMoveMode(p.moveMode));
});

test('cuerpo a tierra: Espacio no salta (levanta), C pasa a agachado y correr hacia delante lo levanta', () => {
  const arena = flatArena();
  const p = settledPlayer(arena);
  step(p, arena, B.PRONE);
  step(p, arena, 0, 0, lockSteps);
  step(p, arena, B.JUMP);
  assert.equal(p.isProne, false);
  assert.ok(p.vy <= 0.01, 'no debe saltar al levantarse');

  step(p, arena, 0, 0, lockSteps);
  step(p, arena, B.PRONE);
  step(p, arena, 0, 0, lockSteps);
  step(p, arena, B.CROUCH);
  assert.equal(p.isProne, false);
  assert.equal(p.isCrouching, true);

  step(p, arena, 0, 0, lockSteps);
  step(p, arena, B.PRONE);
  assert.equal(p.isCrouching, false, 'tirarse al suelo deja de estar agachado');
  step(p, arena, 0, 0, lockSteps);
  step(p, arena, B.SPRINT, 1);
  assert.equal(p.isProne, false);
});

test('cuerpo a tierra: se arrastra bajo un techo de 0.9 m y ahí no puede levantarse', () => {
  const arena = flatArena();
  // Losa de 0.9 m a 1.0 m sobre el suelo (y = 30.9..31.0): solo cabe la cápsula tendida (0.6 m)
  arena.colliders.addBox(-5, 5, 30.9, 31.0, -5, 5, false, 'ceiling');
  const p = createPlayerKinematicState({ x: -6.5, y: 30, z: 0, onGround: true, state: PLAYER_STATE.GROUND });
  step(p, arena, 0, 0, 5);
  step(p, arena, B.PRONE);
  step(p, arena, 0, 0, lockSteps);
  for (let i = 0; i < 240 && p.x < -3; i++) stepPlayer(p, { moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }, SIM_DT, arena);
  assert.ok(p.x >= -3, `no pasó bajo el techo (x = ${p.x})`);
  step(p, arena, B.PRONE);
  assert.equal(p.isProne, true, 'sin sitio ni para agacharse: sigue tendido');
  step(p, arena, B.JUMP);
  assert.equal(p.isProne, true);
});

test('reconciliación: el modo de movimiento del servidor reconstruye el cuerpo a tierra', () => {
  const arena = flatArena();
  const probe = {};
  const snap = { x: 0, y: 30, z: 0, vx: 0, vy: 0, vz: 0, onGround: true, state: PLAYER_STATE.GROUND, moveMode: MOVE_MODE.PRONE_IDLE };
  resimulateFromServer(probe, snap, null, createPlayerKinematicState({ y: 30, onGround: true }), [], arena);
  assert.equal(probe.isProne, true);
  resimulateFromServer(probe, { ...snap, moveMode: MOVE_MODE.IDLE }, null, createPlayerKinematicState({ y: 30, onGround: true }), [], arena);
  assert.equal(probe.isProne, false);
});
