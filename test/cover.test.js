// test/cover.test.js
// Cobertura táctica (shared/physics/cover.js): detectar un obstáculo bajo o una pared con las colisiones del mapa,
// agacharse pegado a él con una caja de impacto menor, asomarse por encima o por la esquina al apuntar (la cabeza queda
// expuesta) y salir al saltar o pulsar otra vez la tecla. También viaja en el snapshot y en la reconciliación.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIM_DT, PLAYER_STATE, PLAYER_INPUT_BUTTONS, SpatialCollisionIndex, createPlayerKinematicState, stepPlayer } from '../shared/mapData.js';
import { COVER_MODE, COVER_PEEK, detectCover, packCover, unpackCover } from '../shared/physics/cover.js';
import { PREDICTION_CARRY_FIELDS } from '../shared/physics/reconcile.js';
import { PLAYER_HOT_FIELDS } from '../shared/snapshotCodec.js';
import { PLAYER_HOT_COLUMNS } from '../shared/snapshotBinary.js';

const B = PLAYER_INPUT_BUTTONS;
const G = 30; // alto del suelo

function arena() {
  const ground = () => G;
  return {
    colliders: new SpatialCollisionIndex(8),
    windows: [],
    getTerrainHeightAt: ground,
    getGroundHeightAt: ground,
    getFloorBelowY: ground,
    isInWater: () => false
  };
}

const step = (s, map, buttons = 0, n = 1, moveX = 0, moveZ = 0) => {
  for (let i = 0; i < n; i++) stepPlayer(s, { moveX, moveZ, yaw: 0, pitch: 0, buttons }, SIM_DT, map);
};

function playerAt(map, x, z) {
  const p = createPlayerKinematicState({ x, y: G, z, onGround: true, state: PLAYER_STATE.GROUND });
  step(p, map, 0, 5);
  return p;
}

test('cobertura baja: junto a un muro de 1 m la tecla agacha al jugador pegado a él', () => {
  const map = arena();
  map.colliders.addBox(-3, 3, G, G + 1.0, 1.0, 1.4, false, 'low_wall');
  const p = playerAt(map, 0, 0.5);
  const hit = detectCover(map, p.x, p.y, p.z, 0);
  assert.equal(hit.mode, COVER_MODE.LOW);
  assert.ok(Math.abs(hit.nz + 1) < 1e-6, 'la normal apunta del muro al jugador');
  assert.equal(hit.side, 0, 'muro largo: sin esquina');
  step(p, map, B.COVER);
  step(p, map, 0, 3);
  assert.equal(p.coverMode, COVER_MODE.LOW);
  assert.equal(p.isCrouching, true);
  assert.equal(p.coverPeek, COVER_PEEK.NONE);
});

test('muro curvo de bloques sueltos (Gran Malecón): los huecos entre bloques no son esquinas', () => {
  const map = arena();
  // Bloques de 0.5 m cada ~0.68 m en diagonal, como los muros bajos del malecón
  for (let i = -6; i <= 6; i++) {
    const cx = i * 0.4;
    const cz = 1.2 + i * 0.55;
    map.colliders.addBox(cx - 0.25, cx + 0.25, G, G + 1.04, cz - 0.25, cz + 0.25, false, 'malecon_static');
  }
  // Delante del bloque central, del lado de -x/-z... junto a él
  const p = playerAt(map, 0.55, 0.75);
  const hit = detectCover(map, p.x, p.y, p.z, 0);
  assert.equal(hit.mode, COVER_MODE.LOW);
  assert.equal(hit.side, 0, 'a mitad del muro no hay esquina');
});

test('columna: se apoya y se asoma hacia donde mira', () => {
  const map = arena();
  map.colliders.addCylinder(0, 1.2, 0.35, G, G + 4);
  const p = playerAt(map, 0, 0.4);
  step(p, map, B.COVER);
  assert.equal(p.coverMode, COVER_MODE.WALL);
  assert.notEqual(p.coverSide, 0);
});

test('sin nada cerca la tecla no hace nada; saltar o pulsarla otra vez sale de la cobertura', () => {
  const map = arena();
  const lone = playerAt(map, 0, 0);
  step(lone, map, B.COVER);
  assert.equal(lone.coverMode, 0);

  map.colliders.addBox(-3, 3, G, G + 1.0, 1.0, 1.4, false, 'low_wall');
  const p = playerAt(map, 0, 0.5);
  step(p, map, B.COVER);
  step(p, map, 0);
  step(p, map, B.COVER);
  assert.equal(p.coverMode, 0, 'la tecla otra vez sale');
  step(p, map, 0);
  step(p, map, B.COVER);
  assert.equal(p.coverMode, COVER_MODE.LOW);
  step(p, map, B.JUMP);
  assert.equal(p.coverMode, 0, 'saltar sale');
});

test('alejarse del obstáculo sale de la cobertura', () => {
  const map = arena();
  map.colliders.addBox(-3, 3, G, G + 1.0, 1.0, 1.4, false, 'low_wall');
  const p = playerAt(map, 0, 0.5);
  step(p, map, B.COVER);
  step(p, map, 0, 60, 0, -1);
  assert.equal(p.coverMode, 0);
});

test('la cobertura viaja empaquetada en el snapshot y en la reconciliación', () => {
  const p = { coverMode: COVER_MODE.LOW, coverPeek: COVER_PEEK.SIDE, coverSide: -1, coverNx: 0.6, coverNz: -0.8 };
  const u = unpackCover(packCover(p));
  assert.equal(u.mode, COVER_MODE.LOW);
  assert.equal(u.peek, COVER_PEEK.SIDE);
  assert.equal(u.side, -1);
  assert.ok(Math.abs(u.nx - 0.6) < 0.03 && Math.abs(u.nz + 0.8) < 0.03);
  assert.ok(packCover(p) < 65536);
  assert.equal(packCover({ coverMode: 0 }), 0);
  assert.ok(PLAYER_HOT_FIELDS.includes('cover'));
  assert.ok(PLAYER_HOT_COLUMNS.cover);
  for (const k of ['coverMode', 'coverPeek', 'coverSide', 'prevCoverHeld']) assert.ok(PREDICTION_CARRY_FIELDS.includes(k), k);
});
