// Varias salas en un servidor (server/rooms.js): cada una es una partida aparte en su espacio de Socket.IO; quien entra a
// una no ve ni recibe nada de la otra, y la lista dice en cuál se espera y en cuál hay partida.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { Server } from 'socket.io';
import { attachConnections, createRoomIo } from '../server/connections.js';
import { GameRoom } from '../server/gameRoom.js';
import { createRoomHub, roomNamespace, parseRoomNumber, maxRoomsFrom, roomSummary, DEFAULT_MAX_ROOMS, MAX_ROOMS_LIMIT } from '../server/rooms.js';
import { GAME_PHASE } from '../shared/config.js';

const src = fs.readFileSync(new URL('../node_modules/socket.io/client-dist/socket.io.esm.min.js', import.meta.url));
const { io: connect } = await import(`data:text/javascript;base64,${src.toString('base64')}`);

test('números de sala y espacios', () => {
  assert.equal(roomNamespace(1), '/');
  assert.equal(roomNamespace(3), '/s3');
  assert.equal(parseRoomNumber('2'), 2);
  assert.equal(parseRoomNumber(4), 4);
  for (const bad of ['0', '-1', '2.5', 'abc', '', null, undefined, '1e3', '9999', {}]) assert.equal(parseRoomNumber(bad), 0, String(bad));
  assert.equal(maxRoomsFrom(undefined), DEFAULT_MAX_ROOMS);
  assert.equal(maxRoomsFrom('2'), 2);
  assert.equal(maxRoomsFrom('0'), DEFAULT_MAX_ROOMS);
  assert.equal(maxRoomsFrom('500'), MAX_ROOMS_LIMIT);
});

test('el registro abre salas en el primer número libre y no pasa del tope', () => {
  const opened = [];
  const fake = () => ({ players: new Map(), phase: GAME_PHASE.LOBBY, nextMapId: 'cocora' });
  const hub = createRoomHub({ maxRooms: 3, maxHumans: 24, open: (n) => { opened.push(n); return { room: fake(), connections: {} }; } });
  hub.add(1, fake(), {});
  assert.equal(hub.create(), 2);
  assert.equal(hub.create(), 3);
  assert.equal(hub.create(), 0, 'ya no caben más');
  assert.deepEqual(opened, [2, 3]);
  assert.deepEqual(hub.list().map((r) => r.id), [1, 2, 3]);
  assert.equal(hub.get(2).room.nextMapId, 'cocora');
  assert.equal(hub.get(9), null);
});

test('el resumen de una sala cuenta personas y bots y dice si se espera', () => {
  const room = {
    phase: GAME_PHASE.LOBBY,
    nextMapId: 'malecon_rio',
    lobbyChosenMapId: () => 'cocora',
    mapId: 'carguero',
    players: new Map([['a', { isBot: false }], ['b', { isBot: true }], ['c', { isBot: false }], ['d', { isDummy: true }]])
  };
  assert.deepEqual(roomSummary(2, room, 2), { id: 2, phase: GAME_PHASE.LOBBY, waiting: true, humans: 2, bots: 2, maxHumans: 2, full: true, mapId: 'cocora' });
  room.phase = 'playing';
  const playing = roomSummary(2, room, 24);
  assert.equal(playing.waiting, false);
  assert.equal(playing.full, false);
  assert.equal(playing.mapId, 'carguero', 'en partida, el mapa que se está jugando');
});

test('dos salas de verdad: cada jugador entra a la suya y no recibe nada de la otra', async () => {
  const server = http.createServer();
  const io = new Server(server, { transports: ['websocket'] });
  const made = [];
  const build = (target) => {
    const room = new GameRoom(createRoomIo(target));
    const conns = attachConnections(target, room, {});
    made.push({ room, conns });
    return { room, connections: conns };
  };
  const first = build(io);
  const hub = createRoomHub({ maxHumans: 24, open: (n) => build(io.of(roomNamespace(n))) });
  hub.add(1, first.room, first.connections);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const clients = [];
  const client = async (n) => {
    const s = connect(`http://127.0.0.1:${server.address().port}${roomNamespace(n) === '/' ? '' : roomNamespace(n)}`, { transports: ['websocket'], reconnection: false, forceNew: true });
    s.log = [];
    s.onAny((ev, data) => s.log.push({ ev, data }));
    clients.push(s);
    await new Promise((res, rej) => { s.on('connect', res); s.on('connect_error', rej); });
    return s;
  };
  const join = (s, name) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('sin lobby_joined')), 8000);
    s.once('lobby_joined', (d) => { clearTimeout(t); res(d); });
    s.emit('join_lobby', { name });
  });
  try {
    assert.equal(hub.create(), 2);
    const a = await client(1);
    const b = await client(2);
    await join(a, 'Ana');
    await join(b, 'Beto');
    await new Promise((r) => setTimeout(r, 80));
    const room1 = hub.get(1).room;
    const room2 = hub.get(2).room;
    assert.notEqual(room1, room2);
    const humans = (room) => [...room.players.values()].filter((p) => !p.isBot).map((p) => p.name);
    assert.deepEqual(humans(room1), ['Ana']);
    assert.deepEqual(humans(room2), ['Beto']);
    assert.equal(hub.humans(), 2);
    // El estado de sala que recibe cada uno solo trae a los suyos
    const lastState = (s) => s.log.filter((m) => m.ev === 'lobby_state').pop().data;
    assert.deepEqual(lastState(a).players.filter((p) => !p.isBot).map((p) => p.name), ['Ana']);
    assert.deepEqual(lastState(b).players.filter((p) => !p.isBot).map((p) => p.name), ['Beto']);
    // Un mensaje a toda la sala 2 no llega a la sala 1
    const before = a.log.length;
    room2.io.emit('aviso_de_prueba', { hola: 2 });
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(b.log.some((m) => m.ev === 'aviso_de_prueba'));
    assert.ok(!a.log.slice(before).some((m) => m.ev === 'aviso_de_prueba'));
    // La lista: las dos en espera, con una persona cada una
    assert.deepEqual(hub.list().map((r) => [r.id, r.waiting, r.humans]), [[1, true, 1], [2, true, 1]]);
    // Un espacio que no es una sala abierta no deja entrar
    const lost = connect(`http://127.0.0.1:${server.address().port}/s7`, { transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(lost);
    const err = await new Promise((res) => { lost.on('connect_error', (e) => res(e.message)); lost.on('connect', () => res('entró')); });
    assert.match(err, /Invalid namespace/i);
  } finally {
    for (const s of clients) s.disconnect();
    for (const { room, conns } of made) {
      conns.dispose();
      clearTimeout(room.tickInterval);
      room.tickInterval = null;
      room.runScheduledTicks = () => {};
    }
    await new Promise((r) => io.close(r));
    for (const { room } of made) clearTimeout(room.tickInterval);
  }
});
