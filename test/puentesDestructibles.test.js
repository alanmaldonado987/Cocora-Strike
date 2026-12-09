// Puentes destructibles (shared/map/bridges.js, server/room/bridges.js): cada puente tiene BRIDGE_SECTIONS tramos con
// vida; las explosiones los tumban y un tramo caído no tiene colisión, ni piso, ni malla para las balas.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { initPhysicsEngine, attachPhysicsWorld, raycastVoxels, SIM_DT, createPlayerKinematicState, stepPlayer } from '../shared/mapData.js';
import { BRIDGE_SECTIONS, bridgeSectionCuts } from '../shared/map/bridges.js';

before(async () => {
  await initPhysicsEngine({ loadAsset: (rel) => fs.readFile(path.join('client/assets/models', rel)) });
});

function room() {
  const events = [];
  const io = { emit: (ev, data) => events.push({ ev, data }), to: () => ({ emit() {} }) };
  const r = new GameRoom(io);
  r.addHumanPlayer({ id: 'p1', emit() {} }, 'Uno');
  r.startGame({ autoFillBots: false, botCount: 0 });
  clearInterval(r.tickInterval);
  attachPhysicsWorld(r.map);
  r.resetBridges();
  return { r, events };
}

/** Centro (x) del tramo k del puente. */
const sectionX = (br, k) => {
  const c = bridgeSectionCuts(br.x, br.sectionLen);
  return (c[k] + c[k + 1]) / 2;
};

test('puentes: dos puentes, cada uno en tramos con colisión y malla de balas propias', () => {
  const { r } = room();
  assert.equal(r.map.bridges.length, 2);
  for (let bi = 0; bi < 2; bi++) {
    const secs = new Set(r.map.colliders.allColliders.filter((c) => c.meta?.bridge === bi).map((c) => c.meta.section));
    assert.equal(secs.size, BRIDGE_SECTIONS, `puente ${bi}: cajas en cada tramo`);
    assert.equal(r.map.bridgeRapier.get(bi).filter(Boolean).length, BRIDGE_SECTIONS, `puente ${bi}: malla de balas por tramo`);
  }
});

test('puentes: una granada no lo tumba; tres cohetes sobre un tramo sí, y se avisa', () => {
  const { r, events } = room();
  const br = r.map.bridges[0];
  const x = sectionX(br, 1);
  r.applyBlast(x, br.deckY + 0.3, br.z, { kind: 'frag', radius: 6.5, damage: 110 }, null, Date.now());
  assert.equal(br.broken[1], false, 'una granada no basta');
  for (let i = 0; i < 3; i++) r.applyBlast(x, br.deckY + 0.3, br.z, { kind: 'frag', radius: 5.5, damage: 130 }, null, Date.now());
  assert.equal(br.broken[1], true);
  const ev = events.find((e) => e.ev === S2C.BRIDGE_DAMAGED);
  assert.ok(ev && ev.data.bridge === 0 && ev.data.sections.includes(1));
  assert.deepEqual(r.serializeBridgeDamage().find(([b]) => b === 0)[1].includes(1), true, 'viaja a quien entra');
});

test('puentes: un tramo caído no tiene piso, ni cajas, ni malla de balas; los demás siguen', () => {
  const { r } = room();
  const br = r.map.bridges[1];
  const x = sectionX(br, 2);
  const deck = r.map.getGroundHeightAt(x, br.z, br.deckY + 1);
  assert.ok(Math.abs(deck - br.deckY) < 1.2, 'hay tablero');
  // Una bala que baja sobre el tablero pega en el puente
  const from = { x, y: br.deckY + 6, z: br.z };
  const down = { x: 0, y: -1, z: 0 };
  const hitBefore = raycastVoxels(r.map, from, down, 20);
  assert.ok(hitBefore.hit && hitBefore.point.y > br.deckY - 1.5, 'la bala pega en el tablero');
  r.applyBlast(x, br.deckY, br.z, { kind: 'frag', radius: 16, damage: 260 }, null, Date.now()); // BT-500
  r.applyBlast(x, br.deckY, br.z, { kind: 'frag', radius: 16, damage: 260 }, null, Date.now());
  assert.equal(br.broken[2], true);
  assert.ok(r.map.getGroundHeightAt(x, br.z, br.deckY + 1) < br.deckY - 1.5, 'sin tablero: el piso es el río');
  assert.ok(r.map.colliders.allColliders.filter((c) => c.meta?.bridge === 1 && c.meta.section === 2).every((c) => c.enabled === false));
  const hitAfter = raycastVoxels(r.map, from, down, 20);
  assert.ok(!hitAfter.hit || hitAfter.point.y < br.deckY - 1.5, 'la bala pasa por el hueco');
  // Quien estaba parado en el tramo cae
  const st = createPlayerKinematicState({ x, y: br.deckY, z: br.z, onGround: true, state: 'ground' });
  for (let i = 0; i < 60; i++) stepPlayer(st, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }, SIM_DT, r.map);
  assert.ok(st.y < br.deckY - 1, `cayó (${(st.y - br.deckY).toFixed(2)} m)`);
});

test('puentes: al empezar otra partida vuelven enteros', () => {
  const { r } = room();
  const br = r.map.bridges[0];
  for (let i = 0; i < 4; i++) r.applyBlast(sectionX(br, 0), br.deckY, br.z, { kind: 'frag', radius: 5.5, damage: 130 }, null, Date.now());
  assert.equal(br.broken[0], true);
  r.resetBridges();
  assert.equal(br.broken.some(Boolean), false);
  assert.ok(r.map.colliders.allColliders.filter((c) => c.meta?.bridge === 0).every((c) => c.enabled !== false));
});
