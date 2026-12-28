// Gesto del segundo salto en tercera persona (client/js/player/airBoost.js): arranca solo cuando la velocidad vertical
// sube de golpe en el aire, recoge las piernas y luego patea hacia abajo, y dura medio segundo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';

const { AIR_BOOST, createAirBoostState, isAirBoost, stepAirBoost, airBoostWeights, applyAirBoost } = await import('../client/js/player/airBoost.js');
const { generateCocoraMap, createPlayerKinematicState, stepPlayer, SIM_DT, PLAYER_STATE, PLAYER_INPUT_BUTTONS, MOVEMENT_CONFIG, FLAT_TEST_MAP_SEED } = await import('../shared/mapData.js');
const create = await loadAvatars({ weapons: true });

test('solo lo arranca una subida brusca de la velocidad vertical en pleno aire', () => {
  // El segundo salto: de caer a subir con fuerza
  assert.equal(isAirBoost(-1.5, MOVEMENT_CONFIG.airJumpVelocity, true, true), true);
  assert.equal(isAirBoost(2, MOVEMENT_CONFIG.airJumpVelocity, true, true), true);
  // El salto normal nace en el suelo: no cuenta
  assert.equal(isAirBoost(0, MOVEMENT_CONFIG.jumpVelocity, false, true), false);
  // Caer, frenar un poco o aterrizar: tampoco
  assert.equal(isAirBoost(-6, -5.5, true, true), false);
  assert.equal(isAirBoost(-6, 0, true, false), false);
  assert.equal(isAirBoost(-9, -6, true, true), false, 'sube mucho, pero sigue cayendo');
});

test('el gesto se recoge primero, patea después y se acaba solo', () => {
  const w = { tuck: 0, kick: 0 };
  assert.deepEqual({ ...airBoostWeights(-1, w) }, { tuck: 0, kick: 0 });
  airBoostWeights(0.1, w);
  assert.ok(w.tuck > 0.9 && w.kick < 0.05, 'a los 0,1 s: recogido');
  airBoostWeights(AIR_BOOST.kickPeak, w);
  assert.ok(w.kick > 0.9 && w.tuck < 0.15, 'a los 0,3 s: la patada');
  assert.deepEqual({ ...airBoostWeights(AIR_BOOST.duration, w) }, { tuck: 0, kick: 0 });
  // El estado: arranca, avanza y termina; en el suelo se corta
  const s = createAirBoostState();
  stepAirBoost(s, 1 / 60, -1, true);
  assert.equal(stepAirBoost(s, 1 / 60, 9.4, true), true);
  assert.equal(s.t, 0);
  for (let i = 0; i < 12; i++) stepAirBoost(s, 1 / 60, 9, true);
  assert.ok(s.t > 0.15 && s.t < 0.25);
  stepAirBoost(s, 1 / 60, 0, false);
  assert.equal(s.t, -1, 'al aterrizar manda el aterrizaje');
  // La velocidad de otro jugador llega suavizada: sube en cuatro fotogramas, no en uno, y arranca igual (una vez)
  const r = createAirBoostState();
  let starts = 0;
  for (const vy of [-1.2, -1.5, 1.2, 3.9, 6.6, 9.3, 9, 8.6]) if (stepAirBoost(r, 1 / 60, vy, true)) starts++;
  assert.equal(starts, 1);
  // Y una caída que solo se frena despacio, no
  const slow = createAirBoostState();
  for (let vy = -8; vy < 6; vy += 0.3) assert.equal(stepAirBoost(slow, 1 / 60, vy, true), false);
  let calls = 0;
  assert.equal(applyAirBoost(new Map(), () => calls++, {}, s), false);
  assert.equal(calls, 0);
});

/** Salta con la física de verdad y devuelve, paso a paso, lo recogidas que van las piernas (m del pie a la cadera). */
function legsDuringJump(doubleJump) {
  const map = generateCocoraMap(FLAT_TEST_MAP_SEED);
  const p = createPlayerKinematicState({ x: 0, y: map.getTerrainHeightAt(0, 0) + 0.5, z: 0, onGround: false, state: PLAYER_STATE.GROUND });
  const a = create('T', 0, false, null, 'base');
  const b = {};
  a.root.traverse((o) => {
    if (o.isBone && (o.name === 'Hips' || o.name === 'LeftFoot' || o.name === 'RightFoot')) b[o.name] ??= o;
  });
  const v = new THREE.Vector3();
  const frame = (i, buttons) => {
    stepPlayer(p, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons }, SIM_DT, map);
    a.root.position.set(p.x, p.y, p.z);
    a.animate(i * 0.1, p.state, 'assault_rifle', 0, p.moveMode, SIM_DT, false, false, false, 0, -1, { vy: p.vy, moveFwd: 0, moveSide: 0 });
    a.root.updateMatrixWorld(true);
    const hip = b.Hips.getWorldPosition(v).y;
    return hip - (b.LeftFoot.getWorldPosition(v).y + b.RightFoot.getWorldPosition(v).y) / 2;
  };
  let i = 0;
  for (; i < 60; i++) frame(i, 0);
  frame(i++, PLAYER_INPUT_BUTTONS.JUMP);
  while (p.vy > 0) frame(i++, 0);
  const out = [];
  out.push(frame(i++, doubleJump ? PLAYER_INPUT_BUTTONS.JUMP : 0));
  for (let k = 0; k < 40; k++) out.push(frame(i++, 0));
  a.dispose?.();
  return { legs: out, vyAfter: p.vy };
}

test('con el avatar de verdad: al dar el segundo salto las piernas se recogen y luego se estiran', () => {
  const plain = legsDuringJump(false).legs;
  const boosted = legsDuringJump(true).legs;
  // A los 0,1 s (6 pasos): recogido. La cadera queda mucho más cerca de los pies que en la caída normal
  const at = (list, sec) => list[Math.round(sec * 60)];
  assert.ok(at(plain, 0.1) - at(boosted, 0.1) > 0.18, `a 0,1 s: ${at(boosted, 0.1).toFixed(2)} m con impulso, ${at(plain, 0.1).toFixed(2)} m sin él`);
  // A los 0,3 s: la patada, piernas estiradas (al menos tanto como sin impulso, menos un margen)
  assert.ok(at(boosted, 0.3) > at(boosted, 0.1) + 0.15, 'se estira tras recogerse');
  // Pasado el gesto, la pose es otra vez la del salto
  assert.ok(Math.abs(at(boosted, 0.62) - at(plain, 0.62)) < 0.2);
});
