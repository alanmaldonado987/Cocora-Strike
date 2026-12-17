// Huellas en la arena de los otros jugadores y bots (client/js/world/remoteFootprints.js): con las posiciones
// interpoladas de sus avatares, un pie cada ~0.7 m, solo caminando en el suelo y cerca de la cámara.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRemoteFootprints } from '../client/js/world/remoteFootprints.js';
import { PLAYER_STATE } from '../shared/config.js';

const flatMap = { getGroundHeightAt: () => 0 };
const entry = (x, z, extra = {}) => ({ alive: true, state: PLAYER_STATE.GROUND, horizSpeed: 3, avatar: { root: { visible: true, position: { x, y: 0, z } } }, ...extra });

function walk(e, players, rf, cam, steps, dx, dz, map = flatMap) {
  for (let i = 0; i < steps; i++) {
    e.avatar.root.position.x += dx;
    e.avatar.root.position.z += dz;
    rf.update(players, cam, map);
  }
}

test('un bot caminando deja huellas alternando el pie, mirando hacia donde va', () => {
  const marks = [];
  const rf = createRemoteFootprints({ addFootprint: (x, z, yaw, left) => (marks.push({ x, z, yaw, left }), true) });
  const bot = entry(0, 0);
  const players = new Map([['bot1', bot]]);
  rf.update(players, { x: 0, z: 0 }, flatMap);
  walk(bot, players, rf, { x: 0, z: 0 }, 70, 0, 0.1); // 7 m hacia +z
  assert.ok(marks.length >= 9 && marks.length <= 10, `huellas: ${marks.length}`);
  assert.ok(marks.every((m) => Math.abs(m.yaw) < 1e-9));
  for (let i = 1; i < marks.length; i++) assert.notEqual(marks[i].left, marks[i - 1].left);
});

test('sin huellas: en el aire, en vehículo, nadando, muerto, lejos de la cámara o al reaparecer', () => {
  let n = 0;
  const rf = createRemoteFootprints({ addFootprint: () => (n++, true) });
  const cases = [
    [entry(0, 0), { x: 0, z: 0 }, { getGroundHeightAt: () => -1 }], // 1 m sobre el piso (saltando)
    [entry(0, 0, { vehicleId: 'veh_1' }), { x: 0, z: 0 }, flatMap],
    [entry(0, 0, { isSwimming: true }), { x: 0, z: 0 }, flatMap],
    [entry(0, 0, { alive: false }), { x: 0, z: 0 }, flatMap],
    [entry(0, 0, { state: PLAYER_STATE.PARACHUTING }), { x: 0, z: 0 }, flatMap],
    [entry(0, 0), { x: 500, z: 0 }, flatMap]
  ];
  for (const [e, cam, map] of cases) {
    const players = new Map([['p', e]]);
    rf.update(players, cam, map);
    walk(e, players, rf, cam, 50, 0.1, 0, map);
    rf.clear();
  }
  // Un salto de 50 m entre fotogramas (reaparecer) no cuenta como pasos
  const e = entry(0, 0);
  const players = new Map([['p', e]]);
  rf.update(players, { x: 0, z: 0 }, flatMap);
  walk(e, players, rf, { x: 0, z: 0 }, 1, 50, 0);
  assert.equal(n, 0);
});
