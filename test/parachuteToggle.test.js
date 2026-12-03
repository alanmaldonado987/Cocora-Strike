// test/parachuteToggle.test.js
// El paracaídas se abre y se cierra con la misma tecla (y se puede volver a abrir), solo con altura suficiente.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAP_SEED,
  SIM_DT,
  PARACHUTE_CONFIG,
  PLAYER_INPUT_BUTTONS,
  PLAYER_STATE,
  generateCocoraMap,
  createPlayerKinematicState,
  stepPlayer
} from '../shared/mapData.js';

const map = generateCocoraMap(DEFAULT_MAP_SEED);
const X = 56;
const Z = 4;
const FLOOR = map.getFloorBelowY(X, 260, Z);

const idle = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };
const pressF = { ...idle, buttons: PLAYER_INPUT_BUTTONS.PARACHUTE };

function steps(st, n, input = idle) {
  const events = [];
  for (let i = 0; i < n; i++) events.push({ ...stepPlayer(st, input, SIM_DT, map) });
  return events;
}

function skydiver(height) {
  return createPlayerKinematicState({ x: X, y: FLOOR + height, z: Z, onGround: false, state: PLAYER_STATE.SKYDIVING });
}

test('paracaídas: abrir, cerrar y volver a abrir con la misma tecla', () => {
  const st = skydiver(170);
  assert.equal(st.state, PLAYER_STATE.SKYDIVING);
  const [open] = steps(st, 1, pressF);
  assert.equal(st.state, PLAYER_STATE.PARACHUTING);
  assert.equal(open.parachuteOpened, true);

  steps(st, Math.ceil(PARACHUTE_CONFIG.toggleCooldownSec / SIM_DT) + 2);
  const [close] = steps(st, 1, pressF);
  assert.equal(st.state, PLAYER_STATE.SKYDIVING, 'la segunda pulsación lo cierra');
  assert.equal(close.parachuteClosed, true);

  steps(st, Math.ceil(PARACHUTE_CONFIG.toggleCooldownSec / SIM_DT) + 2);
  steps(st, 1, pressF);
  assert.equal(st.state, PLAYER_STATE.PARACHUTING, 'y la tercera lo abre otra vez');
});

test('paracaídas: mantener la tecla no lo abre y cierra en bucle', () => {
  const st = skydiver(170);
  steps(st, 120, pressF); // 2 s con F apretada
  assert.equal(st.state, PLAYER_STATE.PARACHUTING);
});

test('paracaídas: entre un cambio y otro hay una pausa', () => {
  const st = skydiver(170);
  steps(st, 1, pressF);
  steps(st, 1); // suelta
  steps(st, 1, pressF); // vuelve a pulsar enseguida
  assert.equal(st.state, PLAYER_STATE.PARACHUTING);
});

test('paracaídas: cerca del suelo no se puede cerrar', () => {
  const low = PARACHUTE_CONFIG.minClearanceToClose - 12;
  const st = createPlayerKinematicState({ x: X, y: FLOOR + low, z: Z, onGround: false, state: PLAYER_STATE.PARACHUTING });
  steps(st, 1);
  steps(st, 1, pressF);
  assert.equal(st.state, PLAYER_STATE.PARACHUTING);
});

test('paracaídas (servidor): el paso con la misma pulsación que lo abrió no lo cierra', async () => {
  const { GameRoom } = await import('../server/gameRoom.js');
  const room = new GameRoom({ emit() {}, to() { return { emit() {} }; } });
  try {
    room.addHumanPlayer({ id: 'p1', emit() {} }, 'Tester');
    room.startGame({ autoFillBots: false, botCount: 0, botDifficulty: 'easy' });
    clearInterval(room.tickInterval);
    const p = room.players.get('p1');
    const floor = room.map.getFloorBelowY(X, 260, Z);
    Object.assign(p, { x: X, y: floor + 150, z: Z, state: PLAYER_STATE.SKYDIVING, onGround: false, vy: -15 });
    // 1) El cliente abre con Espacio y avisa (PLAYER_JUMP): el servidor lo abre al instante
    room.handlePlayerJump('p1');
    assert.equal(p.state, PLAYER_STATE.PARACHUTING);
    // 2) Llega el paso de movimiento con esa misma pulsación de Espacio
    const seq0 = (p.lastProcessedSeq || p.lastSeq || 0) + 1;
    const steps = [];
    for (let i = 0; i < 6; i++) steps.push({ seq: seq0 + i, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: i < 3 ? PLAYER_INPUT_BUTTONS.JUMP : 0 });
    room.handlePlayerInput('p1', { steps });
    room.runQueuedInputSteps(p);
    room.runQueuedInputSteps(p);
    assert.equal(p.inputQueue.length, 0, 'el tick consumió los pasos encolados');
    assert.equal(p.state, PLAYER_STATE.PARACHUTING, 'sigue abierto');
  } finally {
    clearInterval(room.tickInterval);
  }
});

function fallingFrom(height, vy = -6) {
  const st = createPlayerKinematicState({ x: X, y: FLOOR + height, z: Z, onGround: false, state: PLAYER_STATE.GROUND });
  st.vy = vy;
  st.coyoteTimer = 0;
  st.airPeakY = FLOOR + height + 1;
  return st;
}

test('paracaídas: al caer de un sitio alto se abre solo', () => {
  const st = fallingFrom(PARACHUTE_CONFIG.groundAutoOpenClearance + 8);
  steps(st, 3);
  assert.equal(st.state, PLAYER_STATE.PARACHUTING);
});

test('paracaídas: en una caída media se abre a mano (y no solo)', () => {
  const h = PARACHUTE_CONFIG.groundAutoOpenClearance - 2;
  const solo = fallingFrom(h);
  steps(solo, 2);
  assert.equal(solo.state, PLAYER_STATE.GROUND, 'sin pulsar no se abre');
  const manual = fallingFrom(h);
  steps(manual, 1);
  steps(manual, 1, pressF);
  assert.equal(manual.state, PLAYER_STATE.PARACHUTING);
});

test('paracaídas: un salto normal en el suelo nunca lo abre', () => {
  const st = createPlayerKinematicState({ x: X, y: FLOOR, z: Z, onGround: true, state: PLAYER_STATE.GROUND });
  const jump = { ...idle, buttons: PLAYER_INPUT_BUTTONS.JUMP };
  steps(st, 1, jump);
  steps(st, 60, jump);
  assert.equal(st.state, PLAYER_STATE.GROUND);
});
