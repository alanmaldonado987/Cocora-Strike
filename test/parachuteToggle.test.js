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
