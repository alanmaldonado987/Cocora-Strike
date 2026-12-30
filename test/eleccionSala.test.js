// Elegir sala desde el navegador (client/js/net/roomChoice.js): el número va en la dirección (?sala=N), la lista se ordena
// para quien busca dónde entrar y a quien cae en una sala en partida se le ofrecen las demás.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomFromSearch, roomNamespace, urlForRoom, roomStatusText, sortRoomsForJoining, shouldOfferOtherRoom } from '../client/js/net/roomChoice.js';
import fs from 'node:fs';

test('la sala sale de la dirección; sin número o con uno raro, la 1', () => {
  assert.equal(roomFromSearch(''), 1);
  assert.equal(roomFromSearch('?debug'), 1);
  assert.equal(roomFromSearch('?sala=3&debug'), 3);
  for (const bad of ['?sala=0', '?sala=-2', '?sala=abc', '?sala=2.5', '?sala=', '?sala=99999']) assert.equal(roomFromSearch(bad), 1, bad);
});

test('el espacio de cada sala es el mismo en el cliente y en el servidor', () => {
  assert.deepEqual([1, 2, 12].map((n) => roomNamespace(n)), ['/', '/s2', '/s12']);
  // (rust/cocora-server/src/salas.rs `espacio`)
  assert.match(fs.readFileSync(new URL('../rust/cocora-server/src/salas.rs', import.meta.url), 'utf8'), /format!\("\/s\{n\}"\)/);
});

test('la dirección de otra sala conserva lo demás', () => {
  assert.equal(urlForRoom({ pathname: '/', search: '' }, 2), '/?sala=2');
  assert.equal(urlForRoom({ pathname: '/', search: '?sala=2' }, 1), '/');
  assert.equal(urlForRoom({ pathname: '/', search: '?debug&sala=2' }, 3), '/?debug&sala=3');
  assert.equal(urlForRoom({ pathname: '/', search: '?perf=1&sala=4', hash: '#x' }, 1), '/?perf=1#x');
});

test('estado de cada sala, en palabras', () => {
  assert.equal(roomStatusText({ waiting: true, humans: 0, bots: 0, full: false }), 'En espera · vacía');
  assert.equal(roomStatusText({ waiting: true, humans: 1, bots: 6, full: false }), 'En espera · 1 jugador');
  assert.equal(roomStatusText({ waiting: false, humans: 3, bots: 20, full: false }), 'En partida · 3 jugadores y 20 bots');
  assert.equal(roomStatusText({ waiting: false, humans: 2, bots: 0, full: false }), 'En partida · 2 jugadores');
});

test('la lista pone primero donde ya esperan, luego las vacías y al final las que están jugando', () => {
  const rooms = [
    { id: 1, waiting: false, humans: 4 },
    { id: 2, waiting: true, humans: 0 },
    { id: 3, waiting: true, humans: 2 },
    { id: 4, waiting: true, humans: 1 }
  ];
  assert.deepEqual(sortRoomsForJoining(rooms).map((r) => r.id), [3, 4, 2, 1]);
  assert.equal(rooms[0].id, 1, 'no cambia la lista que recibe');
});

test('solo se ofrece otra sala a quien cae en una que está en partida', () => {
  const rooms = [{ id: 1, waiting: false }, { id: 2, waiting: true }];
  assert.equal(shouldOfferOtherRoom(rooms, 1), true);
  assert.equal(shouldOfferOtherRoom(rooms, 2), false);
  assert.equal(shouldOfferOtherRoom(rooms, 7), false, 'una sala que no está en la lista');
});
