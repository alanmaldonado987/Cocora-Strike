// Cola de envío del servidor (server/room/sendGate.js): una conexión congestionada no acumula world_tick viejos
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCongested, SendGate } from '../server/room/sendGate.js';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';

test('isCongested: paquetes en cola de engine.io o bytes en el WebSocket por encima del tope', () => {
  assert.equal(isCongested({ conn: { writeBuffer: new Array(9) } }), true);
  assert.equal(isCongested({ conn: { writeBuffer: new Array(8) } }), false);
  assert.equal(isCongested({ conn: { writeBuffer: [], transport: { socket: { bufferedAmount: 70000 } } } }), true);
  assert.equal(isCongested({ conn: { writeBuffer: [], transport: { socket: { bufferedAmount: 1000 } } } }), false);
  assert.equal(isCongested(null), false);
  assert.equal(isCongested({}), false);
});

test('SendGate: se salta los ticks mientras dura la congestión y avisa una sola vez al recuperarse', () => {
  let busy = true;
  const gate = new SendGate({ isCongested: () => busy });
  const socketOf = () => ({});
  for (let i = 0; i < 3; i++) {
    const r = gate.split(['a'], socketOf);
    assert.deepEqual(r.skip, ['a']);
    assert.deepEqual(r.recovered, []);
  }
  busy = false;
  assert.deepEqual(gate.split(['a'], socketOf), { skip: [], recovered: ['a'] });
  assert.deepEqual(gate.split(['a'], socketOf), { skip: [], recovered: [] });
  assert.equal(gate.stats().skippedTicks, 3);
  assert.equal(gate.stats().congested, 0);
});

test('SendGate: quien se va congestionado se olvida (no recibe un fotograma clave al aire)', () => {
  let busy = true;
  const gate = new SendGate({ isCongested: () => busy });
  gate.split(['a'], () => ({}));
  assert.equal(gate.stats().congested, 1);
  gate.forget('a');
  busy = false;
  assert.deepEqual(gate.split(['b'], () => ({})), { skip: [], recovered: [] });
  assert.equal(gate.stats().congested, 0);
});

function recordingIo() {
  const sent = [];
  const io = {
    sent,
    emit(ev, d) { sent.push({ ev, d, all: true }); },
    to(target) { return { emit: (ev, d) => sent.push({ ev, d, to: [].concat(target) }) }; },
    except(target) { return { emit: (ev, d) => sent.push({ ev, d, except: [].concat(target) }) }; }
  };
  return io;
}

test('GameRoom: el humano congestionado no recibe world_tick y al recuperarse recibe un fotograma clave', () => {
  const io = recordingIo();
  const room = new GameRoom(io);
  clearTimeout(room.tickInterval);
  room.addHumanPlayer({ id: 'h1', emit() {}, join() {} }, 'Uno');
  room.addHumanPlayer({ id: 'h2', emit() {}, join() {} }, 'Dos');
  room.startGame({ autoFillBots: false, botCount: 0 });
  const sockets = { h1: { conn: { writeBuffer: new Array(20) } }, h2: { conn: { writeBuffer: [] } } };
  room.setSocketLookup((id) => sockets[id] ?? null);

  const ticksFor = (id) => io.sent.filter((m) => m.ev === S2C.WORLD_TICK && (m.all || m.to?.includes(id) || (m.except && !m.except.includes(id))));
  room.tick();
  room.tick();
  io.sent.length = 0;
  room.tick();
  assert.equal(ticksFor('h1').length, 0, 'h1 congestionado no recibe nada');
  assert.equal(ticksFor('h2').length, 1, 'h2 sigue recibiendo');

  sockets.h1.conn.writeBuffer = [];
  io.sent.length = 0;
  room.tick();
  const got = ticksFor('h1');
  assert.equal(got.length, 1);
  assert.ok(got[0].to?.includes('h1') && got[0].d.k, 'al recuperarse le llega un fotograma clave solo a él');
  assert.equal(room.sendGate.stats().skippedTicks >= 1, true);
});
