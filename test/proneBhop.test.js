// Cuerpo a tierra (prone) y bunny hop en la simulación compartida (idéntica en cliente y servidor).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAP_SEED,
  SIM_DT,
  MOVEMENT_CONFIG,
  MOVE_MODE,
  PLAYER_INPUT_BUTTONS,
  generateCocoraMap,
  createPlayerKinematicState,
  stepPlayer
} from '../shared/mapData.js';
import { findOpenField } from './helpers/mapSpots.js';
import { PREDICTION_CARRY_FIELDS, capturePredictionCarry, resimulateFromServer } from '../shared/physics/reconcile.js';

const map = generateCocoraMap(DEFAULT_MAP_SEED);
// Campo abierto, parejo y sin obstáculos hacia +Z (en el centro de la plaza de Salento está el árbol de Navidad)
const OPEN = findOpenField(map, { len: 14, halfW: 3, near: { x: 56, z: 4 } });
const PLAZA_X = OPEN.x;
const PLAZA_Z = OPEN.z;
const PLAZA_Y = map.getFloorBelowY(PLAZA_X, 40, PLAZA_Z);

function standing() {
  return createPlayerKinematicState({ x: PLAZA_X, y: PLAZA_Y, z: PLAZA_Z, onGround: true, state: 'ground' });
}

function step(st, buttons = 0, moveZ = 0, moveX = 0) {
  return stepPlayer(st, { moveX, moveZ, yaw: 0, pitch: 0, buttons }, SIM_DT, map);
}

test('prone: Z tumba, se arrastra despacio y Z otra vez se levanta', () => {
  const st = standing();
  step(st, PLAYER_INPUT_BUTTONS.PRONE);
  assert.equal(st.isProne, true);
  for (let i = 0; i < 60; i++) step(st, 0, 1);
  const speed = Math.hypot(st.vx, st.vz);
  assert.ok(speed <= MOVEMENT_CONFIG.proneSpeed * 1.05 + 1e-6, `arrastrándose a ${speed} m/s`);
  assert.equal(st.moveMode, MOVE_MODE.PRONE_CRAWL);
  for (let i = 0; i < 30; i++) step(st);
  assert.equal(st.moveMode, MOVE_MODE.PRONE_IDLE);
  step(st, PLAYER_INPUT_BUTTONS.PRONE);
  assert.equal(st.isProne, false);
  assert.equal(st.isCrouching, false, 'con sitio se levanta de pie');
});

/** Espera a que termine la transición de tumbarse/levantarse (proneLockTimer). */
function waitTransition(st) {
  const n = Math.ceil(MOVEMENT_CONFIG.proneTransitionSec / SIM_DT) + 2;
  for (let i = 0; i < n; i++) step(st);
}

test('prone: saltar desde tumbado levanta sin despegar; agacharse pasa a cuclillas', () => {
  const st = standing();
  step(st, PLAYER_INPUT_BUTTONS.PRONE);
  waitTransition(st);
  step(st, PLAYER_INPUT_BUTTONS.JUMP);
  assert.equal(st.isProne, false);
  assert.equal(st.isCrouching, false, 'con sitio se levanta de pie');
  assert.ok(st.onGround, 'no despegó');
  waitTransition(st);
  step(st, PLAYER_INPUT_BUTTONS.PRONE);
  waitTransition(st);
  step(st, PLAYER_INPUT_BUTTONS.CROUCH);
  assert.equal(st.isProne, false);
  assert.equal(st.isCrouching, true);
});

test('prone: correr desde tumbado lo levanta; no se puede deslizar tumbado', () => {
  const st = standing();
  step(st, PLAYER_INPUT_BUTTONS.PRONE);
  step(st, PLAYER_INPUT_BUTTONS.SLIDE, 1);
  assert.equal(st.isSliding, false);
  waitTransition(st);
  step(st, PLAYER_INPUT_BUTTONS.SPRINT, 1);
  assert.equal(st.isProne, false);
});

test('prone: la reconciliación lo reconstruye desde moveMode y prevProneHeld viaja en el carry', () => {
  assert.ok(PREDICTION_CARRY_FIELDS.includes('prevProneHeld'));
  const st = standing();
  step(st, PLAYER_INPUT_BUTTONS.PRONE);
  step(st);
  const carry = capturePredictionCarry(st);
  const probe = {};
  const snap = { ...st, animWalk: st.walkPhase };
  delete snap.isProne;
  resimulateFromServer(probe, snap, carry, st, [], map);
  assert.equal(probe.isProne, true);
});

test('bunny hop: saltar justo al aterrizar conserva e incrementa la velocidad, con tope', () => {
  const st = standing();
  // Coger carrera
  for (let i = 0; i < 40; i++) step(st, PLAYER_INPUT_BUTTONS.SPRINT, 1);
  const runSpeed = Math.hypot(st.vx, st.vz);
  let maxSpeed = runSpeed;
  // 8 saltos encadenados pulsando Espacio poco antes de tocar el suelo (jump buffer)
  let held = false;
  for (let i = 0; i < 60 * 8; i++) {
    const floor = map.getFloorBelowY(st.x, st.y + 0.5, st.z);
    const nearLanding = !st.onGround && st.vy < 0 && st.y - floor < 0.35;
    const press = (st.onGround && i === 0) || nearLanding;
    const buttons = PLAYER_INPUT_BUTTONS.SPRINT | (press && !held ? PLAYER_INPUT_BUTTONS.JUMP : 0);
    held = press && !held;
    step(st, buttons, 1);
    maxSpeed = Math.max(maxSpeed, Math.hypot(st.vx, st.vz));
  }
  assert.ok(maxSpeed > runSpeed * 1.04, `el bunny hop gana velocidad (${runSpeed.toFixed(2)} -> ${maxSpeed.toFixed(2)})`);
  assert.ok(maxSpeed <= MOVEMENT_CONFIG.bhopMaxSpeed + 1e-6, `con tope (${maxSpeed.toFixed(2)})`);
});

test('bunny hop: el strafe aéreo no supera el tope aunque se mantenga mucho tiempo', () => {
  const st = createPlayerKinematicState({ x: PLAZA_X, y: PLAZA_Y + 400, z: PLAZA_Z, onGround: false, state: 'ground' });
  st.vx = 0;
  st.vz = 9;
  st.coyoteTimer = 0;
  for (let i = 0; i < 240; i++) {
    // Girando la entrada lateral respecto a la velocidad (strafe clásico)
    const sp = Math.hypot(st.vx, st.vz) || 1;
    stepPlayer(st, { moveX: st.vz / sp, moveZ: -st.vx / sp, yaw: 0, pitch: 0, buttons: 0 }, SIM_DT, map);
    if (st.onGround) break;
  }
  assert.ok(Math.hypot(st.vx, st.vz) <= MOVEMENT_CONFIG.bhopMaxSpeed + 1e-6);
});

test('plancha: corriendo + Z se lanza de frente y cae cuerpo a tierra', () => {
  const st = standing();
  for (let i = 0; i < 40; i++) step(st, PLAYER_INPUT_BUTTONS.SPRINT, 1);
  const runSpeed = Math.hypot(st.vx, st.vz);
  step(st, PLAYER_INPUT_BUTTONS.SPRINT | PLAYER_INPUT_BUTTONS.PRONE, 1);
  assert.equal(st.isDiving, true, 'despega en plancha');
  assert.equal(st.onGround, false);
  assert.ok(Math.hypot(st.vx, st.vz) >= Math.min(runSpeed, MOVEMENT_CONFIG.diveForwardSpeed) - 0.2);
  let landed = false;
  for (let i = 0; i < 120 && !landed; i++) {
    const ev = step(st, PLAYER_INPUT_BUTTONS.SPRINT, 1);
    if (st.moveMode === MOVE_MODE.DIVE) assert.equal(st.isDiving, true);
    landed = Boolean(ev.diveLanded);
  }
  assert.ok(landed, 'aterriza');
  assert.equal(st.isProne, true, 'queda tumbado');
  assert.equal(st.isDiving, false);
});
