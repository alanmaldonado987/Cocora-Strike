// Segundo salto, en el aire (shared/physics/playerController.js, MOVEMENT_CONFIG.airJumpVelocity): Espacio otra vez en
// pleno salto da un impulso más fuerte que el salto normal, una sola vez por vuelo; se recupera al tocar el suelo y no
// le quita su sitio al salto encadenado al aterrizar ni llega a hacer daño por caída.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateCocoraMap, createPlayerKinematicState, stepPlayer, SIM_DT, PLAYER_STATE, PLAYER_INPUT_BUTTONS, MOVEMENT_CONFIG,
  FALL_DAMAGE_CONFIG, FLAT_TEST_MAP_SEED
} from '../shared/mapData.js';
import { PREDICTION_CARRY_FIELDS } from '../shared/physics/reconcile.js';

const map = generateCocoraMap(FLAT_TEST_MAP_SEED);
const JUMP = PLAYER_INPUT_BUTTONS.JUMP;

/** Un jugador quieto en el suelo del mapa plano. */
function standing() {
  const p = createPlayerKinematicState({ x: 0, y: map.getTerrainHeightAt(0, 0) + 0.5, z: 0, onGround: false, state: PLAYER_STATE.GROUND });
  for (let i = 0; i < 60; i++) stepPlayer(p, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }, SIM_DT, map);
  assert.ok(p.onGround, 'empieza en el suelo');
  return p;
}
const step = (p, buttons = 0, moveZ = 0) => stepPlayer(p, { moveX: 0, moveZ, yaw: 0, pitch: 0, buttons }, SIM_DT, map);
/** Pulsa salto un paso y lo suelta. */
const tap = (p, moveZ = 0) => {
  const ev = { ...step(p, JUMP, moveZ) };
  return ev;
};
/** Avanza hasta que empieza a caer; devuelve la altura ganada desde `fromY`. */
function riseToApex(p, fromY, moveZ = 0) {
  for (let i = 0; i < 200 && p.vy > 0; i++) step(p, 0, moveZ);
  return p.y - fromY;
}

test('el segundo salto sube más que el normal y solo existe en el aire', () => {
  const p = standing();
  const floor = p.y;
  assert.equal(tap(p).jumped, true);
  const first = riseToApex(p, floor);
  // v²/2g: 7,6 m/s con 22 m/s² → 1,31 m
  assert.ok(Math.abs(first - MOVEMENT_CONFIG.jumpVelocity ** 2 / (2 * MOVEMENT_CONFIG.gravity)) < 0.12, `salto normal: ${first.toFixed(2)} m`);
  const apex = p.y;
  const ev = tap(p);
  assert.equal(ev.airJumped, true);
  assert.equal(ev.jumped, false, 'no es un salto desde el suelo');
  assert.equal(p.vy > MOVEMENT_CONFIG.jumpVelocity, true, 'sale con más fuerza que el salto normal');
  const second = riseToApex(p, apex);
  assert.ok(second > first * 1.4, `segundo salto: ${second.toFixed(2)} m; normal: ${first.toFixed(2)} m`);
  assert.ok(Math.abs(second - MOVEMENT_CONFIG.airJumpVelocity ** 2 / (2 * MOVEMENT_CONFIG.gravity)) < 0.15, `${second.toFixed(2)} m`);
  assert.ok(p.y - floor > 3 && p.y - floor < FALL_DAMAGE_CONFIG.safeFallHeight, `en total ${(p.y - floor).toFixed(2)} m sobre el suelo`);
});

test('una sola vez por vuelo; al tocar el suelo se recupera y la caída no quita vida', () => {
  const p = standing();
  tap(p);
  riseToApex(p, p.y);
  assert.equal(tap(p).airJumped, true);
  step(p);
  assert.equal(tap(p).airJumped, false, 'un tercer salto no existe');
  let landed = null;
  for (let i = 0; i < 400 && !landed; i++) {
    const ev = step(p);
    if (ev.landed) landed = { ...ev };
  }
  assert.ok(landed, 'aterriza');
  assert.ok(landed.fallDistance < FALL_DAMAGE_CONFIG.safeFallHeight, `cae ${landed.fallDistance.toFixed(2)} m`);
  for (let i = 0; i < 10; i++) step(p);
  tap(p);
  for (let i = 0; i < 8; i++) step(p);
  assert.equal(tap(p).airJumped, true, 'tras aterrizar vuelve a tenerlo');
});

test('cayendo a ras del suelo el pulso es el salto encadenado, no el segundo salto', () => {
  const p = standing();
  tap(p);
  // Baja hasta quedar a menos de airJumpMinClearance del suelo
  let near = false;
  for (let i = 0; i < 200 && !near; i++) {
    step(p);
    near = p.vy < 0 && p.currentGroundClearance < MOVEMENT_CONFIG.airJumpMinClearance && !p.onGround;
  }
  assert.ok(near, 'llega cerca del suelo cayendo');
  const ev = tap(p);
  assert.equal(ev.airJumped, false);
  assert.equal(p.airJumpUsed, false, 'no lo gasta');
  let hopped = false;
  for (let i = 0; i < 12 && !hopped; i++) hopped = step(p).jumped;
  assert.ok(hopped, 'salta de nuevo al tocar el suelo');
});

test('empuja hacia donde va la palanca sin pasar de la velocidad de esprint', () => {
  const p = standing();
  tap(p, 1);
  for (let i = 0; i < 10; i++) step(p, 0, 1);
  const before = Math.hypot(p.vx, p.vz);
  assert.equal(tap(p, 1).airJumped, true);
  const after = Math.hypot(p.vx, p.vz);
  assert.ok(after > before, `de ${before.toFixed(2)} a ${after.toFixed(2)} m/s`);
  assert.ok(after <= MOVEMENT_CONFIG.sprintSpeed + 0.3, `${after.toFixed(2)} m/s`);
  // Quieto en el aire: solo sube
  const q = standing();
  tap(q);
  for (let i = 0; i < 10; i++) step(q);
  tap(q);
  assert.ok(Math.hypot(q.vx, q.vz) < 0.2);
});

test('la predicción del cliente conserva si ya se gastó', () => {
  assert.ok(PREDICTION_CARRY_FIELDS.includes('airJumpUsed'));
  assert.equal(createPlayerKinematicState({}).airJumpUsed, false);
});
