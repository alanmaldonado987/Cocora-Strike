// Grabador de partidas (server/recording): entradas y ticks de la sala en un NDJSON comprimido, para repetirlas
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { GameRoom } from '../server/gameRoom.js';
import { stateDigest } from '../server/recording/stateDigest.js';
import { applyRoomInput, ROOM_OP } from '../server/roomInputs.js';
import { C2S } from '../shared/protocol.js';

const fakeIo = () => { const io = { emit() {}, to() { return io; } }; return io; };

function readRecording(path) {
  return gunzipSync(readFileSync(path)).toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
}

/** Entrada como la manda server/connections.js. */
const send = (room, ev, id, data) => room.input(ev, id, data, () => applyRoomInput(room, ev, id, data));

test('stateDigest: cambia con la vida de un jugador y no con el orden de la lista', () => {
  const room = new GameRoom(fakeIo(), { randomSeed: 1 });
  clearTimeout(room.tickInterval);
  send(room, ROOM_OP.JOIN, 'b', { name: 'Be' });
  send(room, ROOM_OP.JOIN, 'a', { name: 'A' });
  const d0 = stateDigest(room);
  const reordered = new Map([...room.players.entries()].reverse());
  assert.equal(stateDigest({ ...room, players: reordered, getAliveCount: () => room.getAliveCount() }), d0);
  room.players.get('a').hp -= 1;
  assert.notEqual(stateDigest(room), d0);
});

test('grabador: cabecera con las semillas, entradas y ticks en orden', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const room = new GameRoom(fakeIo(), { randomSeed: 5 });
  clearTimeout(room.tickInterval);
  room.startRecording(dir, { header: { physics: 'legacy' } });
  send(room, ROOM_OP.JOIN, 'h1', { name: 'Uno' });
  send(room, C2S.START_GAME, 'h1', { autoFillBots: false, botCount: 2 });
  for (let i = 0; i < 10; i++) room.tick();
  const path = await room.stopRecording();
  const lines = readRecording(path);
  assert.equal(lines[0].k, 'h');
  assert.equal(lines[0].seed, 5);
  assert.equal(lines[0].nextSeed, room.seed, 'la semilla del mapa jugado');
  assert.equal(lines[0].physics, 'legacy');
  assert.deepEqual(lines.slice(1, 3).map((l) => [l.k, l.ev, l.id, l.t]), [['i', ROOM_OP.JOIN, 'h1', 0], ['i', C2S.START_GAME, 'h1', 0]]);
  const ticks = lines.filter((l) => l.k === 't');
  assert.deepEqual(ticks.map((l) => l.t), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.match(ticks[9].dg, /^[0-9a-f]{16}$/);
  assert.equal(ticks[9].dg, stateDigest(room));
  assert.equal(room.recorder, null);
});

test('grabador: sin activarlo no hay grabador ni archivos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const room = new GameRoom(fakeIo());
  clearTimeout(room.tickInterval);
  send(room, ROOM_OP.JOIN, 'h1', { name: 'Uno' });
  room.tick();
  assert.equal(room.recorder, null);
  assert.deepEqual(readdirSync(dir), []);
});

test('grabador: una carpeta donde no se puede escribir no detiene la partida', () => {
  const base = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const file = join(base, 'soy-un-archivo');
  writeFileSync(file, 'x');
  const room = new GameRoom(fakeIo(), { randomSeed: 2 });
  clearTimeout(room.tickInterval);
  let errors = 0;
  room.startRecording(join(file, 'grabaciones'), { onError: () => errors++ });
  assert.equal(room.recorder, null);
  send(room, ROOM_OP.JOIN, 'h1', { name: 'Uno' });
  for (let i = 0; i < 3; i++) room.tick();
  assert.equal(errors, 1);
  assert.ok(room.players.has('h1'), 'la sala siguió atendiendo');
});

test('reloj fijo mientras dura una entrada: todas las lecturas de la hora dan lo mismo', () => {
  const room = new GameRoom(fakeIo());
  clearTimeout(room.tickInterval);
  let t = 1000;
  room.setClock(() => (t += 7));
  const seen = room.input('prueba', 'x', null, () => [room.now(), room.now(), room.now()]);
  assert.equal(new Set(seen).size, 1);
  assert.notEqual(room.now(), seen[0], 'fuera de la entrada, el reloj sigue');
});
