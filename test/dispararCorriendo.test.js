// test/dispararCorriendo.test.js
// Disparar corta el esprint un momento: el arma sube y el personaje sigue al trote. El cliente lo marca en cada paso
// con el botón FIRE_HOLD, así que su predicción y el servidor simulan lo mismo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap, createPlayerKinematicState, stepPlayer, SIM_DT, PLAYER_STATE, MOVE_MODE, PLAYER_INPUT_BUTTONS, MOVEMENT_CONFIG } from '../shared/mapData.js';
import { C2S } from '../shared/protocol.js';
import { sanitizers } from '../server/validation.js';
import { selectCarryPose, CARRY_FIRE_HOLD_S } from '../client/js/player/tpCarry.js';

const B = PLAYER_INPUT_BUTTONS;

/** Corre `secs` segundos hacia +x en la calle de Salento (terreno plano) y devuelve la velocidad horizontal. */
function run(map, p, buttons, secs) {
  const input = { moveX: 1, moveZ: 0, yaw: Math.PI / 2, pitch: 0, buttons };
  for (let n = 0; n < secs / SIM_DT; n++) stepPlayer(p, input, SIM_DT, map);
  return Math.hypot(p.vx, p.vz);
}

test('disparar corriendo: con FIRE_HOLD se trota en vez de esprintar, y al soltarlo se vuelve a esprintar', () => {
  const map = generateCocoraMap(12345);
  const x = 60;
  const z = 16; // calzada de la calle de Salento
  const p = createPlayerKinematicState({ x, y: map.getTerrainHeightAt(x, z) + 0.05, z, onGround: true, state: PLAYER_STATE.GROUND });

  const sprint = run(map, p, B.SPRINT, 1.5);
  assert.ok(Math.abs(sprint - MOVEMENT_CONFIG.sprintSpeed) < 0.4, `esprint a ${sprint.toFixed(2)} m/s`);

  const firing = run(map, p, B.SPRINT | B.FIRE_HOLD, 1.0);
  assert.ok(Math.abs(firing - MOVEMENT_CONFIG.walkSpeed) < 0.4, `disparando va a ${firing.toFixed(2)} m/s (trote ${MOVEMENT_CONFIG.walkSpeed})`);
  assert.notEqual(p.moveMode, MOVE_MODE.SPRINT, 'el modo ya no es esprint');
  assert.ok(firing > 4, 'no se detiene: sigue avanzando');

  const again = run(map, p, B.SPRINT, 1.5);
  assert.ok(Math.abs(again - MOVEMENT_CONFIG.sprintSpeed) < 0.4, `vuelve a esprintar: ${again.toFixed(2)} m/s`);
});

test('disparar corriendo: sin esprintar, FIRE_HOLD no cambia la velocidad', () => {
  const map = generateCocoraMap(12345);
  const mk = () => createPlayerKinematicState({ x: 60, y: map.getTerrainHeightAt(60, 16) + 0.05, z: 16, onGround: true, state: PLAYER_STATE.GROUND });
  const a = mk();
  const b = mk();
  run(map, a, 0, 1);
  run(map, b, B.FIRE_HOLD, 1);
  assert.equal(a.x, b.x);
  assert.equal(a.z, b.z);
});

test('disparar corriendo: el servidor deja pasar el botón nuevo y recorta lo demás', () => {
  const clean = sanitizers[C2S.PLAYER_INPUT]({ steps: [{ seq: 1, moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: B.SPRINT | B.FIRE_HOLD | (1 << 12) }] });
  assert.equal(clean.steps[0].buttons, B.SPRINT | B.FIRE_HOLD);
  assert.ok(MOVEMENT_CONFIG.sprintFireHoldSec > 0.2 && MOVEMENT_CONFIG.sprintFireHoldSec < CARRY_FIRE_HOLD_S);
});

test('disparar corriendo: los demás ven el arma arriba desde el primer tiro, aunque el cuerpo aún no frene', () => {
  const sel = (o) => selectCarryPose({ cls: 'rifle', state: PLAYER_STATE.GROUND, moveMode: MOVE_MODE.SPRINT, speed: 8.2, ...o });
  assert.equal(sel({}), 'sprint');
  assert.equal(sel({ firing: true, justFired: true }), 'aim');
  assert.equal(sel({ firing: true, justFired: false }), 'sprint', 'pasado el momento, si vuelve a esprintar el arma vuelve a cruzarse');
});
