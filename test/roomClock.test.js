// Reloj de la sala (GameRoom.now): fijable para grabar y repetir partidas; sin fijar, Date.now como siempre
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { codeOnly, roomFiles } from './fixtures/roomSource.js';

const fakeIo = () => { const io = { emit() {}, to() { return io; } }; return io; };
const fakeSocket = (id) => ({ id, emit() {}, join() {} });

test('room.now: el reloj fijado manda; sin reloj, Date.now (también si una prueba lo reemplaza)', () => {
  const room = new GameRoom(fakeIo());
  clearTimeout(room.tickInterval);
  room.setClock(() => 1234);
  assert.equal(room.now(), 1234);
  room.setClock(null);
  const real = Date.now;
  Date.now = () => 42;
  try {
    assert.equal(room.now(), 42);
  } finally {
    Date.now = real;
  }
});

test('la lógica de la sala no lee Date.now() (todo pasa por room.now), salvo el programador del tick', () => {
  // Permitidos en gameRoom.js: room.now() mismo, el reloj del programador al crear la sala y al resincronizar, y el
  // aviso de errores del tick (hora real, no de la partida). En vehicles.js, el valor por defecto de serializeVehicle (la
  // sala siempre le pasa su hora)
  const allowed = (u) => (u.pathname.endsWith('/server/gameRoom.js') ? 4 : u.pathname.endsWith('/server/room/vehicles.js') ? 1 : 0);
  const offenders = roomFiles()
    .map((u) => ({ u, n: codeOnly(u).split('Date.now()').length - 1 }))
    .filter(({ u, n }) => n > allowed(u))
    .map(({ u, n }) => `${u.pathname.split('/').slice(-2).join('/')} (${n})`);
  assert.deepEqual(offenders, []);
});

/** Partida corta con 2 humanos y 6 bots, con la misma semilla y el mismo reloj manual. */
function playScripted(seed) {
  const room = new GameRoom(fakeIo());
  clearTimeout(room.tickInterval);
  let t = 1_700_000_000_000;
  room.setClock(() => t);
  room.setRandomSeed(seed);
  room.pickNextSeed(); // la semilla del mapa se elige en la sala, antes de la partida: con el azar ya fijado
  room.addHumanPlayer(fakeSocket('h1'), 'Uno');
  room.addHumanPlayer(fakeSocket('h2'), 'Dos');
  room.startGame({ autoFillBots: false, botCount: 6 });
  for (let i = 0; i < 400; i++) {
    t += 50;
    room.tick();
  }
  return JSON.stringify(room.serializePlayers());
}

test('misma semilla y mismo reloj: dos salas terminan en el mismo estado', () => {
  const a = playScripted(99);
  const b = playScripted(99);
  assert.equal(a, b);
  assert.notEqual(playScripted(100), a, 'otra semilla, otra partida');
});
