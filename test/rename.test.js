import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';

function createFakeIo() {
  const events = [];
  const io = { events, emit(name, data) { events.push({ name, data }); }, to() { return io; } };
  return io;
}

test('apodo: cambiarlo en la sala llega a todos sin recargar (misma conexión)', () => {
  const io = createFakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  const socket = { id: 'a', emit() {} };
  room.addHumanPlayer(socket, 'Ana');
  room.addHumanPlayer({ id: 'b', emit() {} }, 'Beto');

  room.addHumanPlayer(socket, '  Anita  ');
  assert.equal([...room.players.values()].filter((p) => !p.isBot).length, 2, 'no se duplica el jugador');
  assert.equal(room.players.get('a').name, 'Anita');
  const state = io.events.filter((e) => e.name === 'lobby_state').at(-1).data;
  assert.equal(state.players.find((p) => p.id === 'a').name, 'Anita', 'los demás ven el apodo nuevo');

  room.addHumanPlayer(socket, '   ');
  assert.equal(room.players.get('a').name, 'Anita', 'un apodo vacío no borra el actual');
});
