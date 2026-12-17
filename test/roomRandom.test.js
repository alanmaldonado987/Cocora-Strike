// Azar de la sala (GameRoom.random): con semilla para grabar y repetir partidas; sin ella, Math.random como siempre
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { createRNG } from '../shared/math.js';
import { codeOnly, roomFiles } from './fixtures/roomSource.js';

const fakeIo = () => { const io = { emit() {}, to() { return io; } }; return io; };

test('room.random con semilla sigue la serie de createRNG', () => {
  const room = new GameRoom(fakeIo());
  clearTimeout(room.tickInterval);
  room.setRandomSeed(7);
  const ref = createRNG(7);
  for (let i = 0; i < 5; i++) assert.equal(room.random(), ref());
  assert.equal(room.randomSeed, 7);
});

test('room.random sin semilla usa Math.random (las pruebas que lo reemplazan siguen valiendo)', () => {
  const room = new GameRoom(fakeIo());
  clearTimeout(room.tickInterval);
  const real = Math.random;
  Math.random = () => 0.25;
  try {
    assert.equal(room.random(), 0.25);
    room.setRandomSeed(3);
    room.setRandomSeed(null);
    assert.equal(room.random(), 0.25);
  } finally {
    Math.random = real;
  }
});

test('la lógica de la sala no llama a Math.random (todo pasa por room.random)', () => {
  // La única llamada permitida es la de room.random() mismo, en gameRoom.js
  const allowed = (u) => (u.pathname.endsWith('/server/gameRoom.js') ? 1 : 0);
  const offenders = roomFiles().filter((u) => codeOnly(u).split('Math.random').length - 1 > allowed(u));
  assert.deepEqual(offenders.map((u) => u.pathname.split('/').slice(-2).join('/')), []);
});
