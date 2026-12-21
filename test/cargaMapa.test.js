// Espera de carga del mapa al empezar la partida (server/room/mapLoad.js): el avión no despega mientras un jugador
// que avisó que carga no termina; quien no avisa (o se va) no retiene a nadie, y hay un tope.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { MAP_LOAD_WAIT_MS } from '../server/room/mapLoad.js';
import { GAME_PHASE, PLAYER_STATE, DEFAULT_MAP_SEED } from '../shared/mapData.js';

function startedRoom() {
  const io = { emit() {}, to() { return io; }, except() { return io; } };
  const room = new GameRoom(io);
  clearTimeout(room.tickInterval);
  room.addHumanPlayer({ id: 'H', emit() {} }, 'Humano');
  room.nextSeed = DEFAULT_MAP_SEED;
  room.startGame({ practice: true, botCount: 0, mapId: 'cocora' });
  assert.equal(room.phase, GAME_PHASE.PLAYING);
  return room;
}

test('quien avisa que carga el mapa deja el avión quieto hasta su MAP_READY', () => {
  const room = startedRoom();
  room.handleMapLoading('H');
  const x0 = room.plane.x;
  for (let i = 0; i < 20; i++) room.tick();
  assert.equal(room.plane.x, x0, 'el avión no avanza mientras carga');
  room.handlePlayerJump('H');
  assert.equal(room.players.get('H').state, PLAYER_STATE.PLANE, 'nadie salta mientras alguien carga');
  room.handleMapReady('H');
  for (let i = 0; i < 20; i++) room.tick();
  assert.notEqual(room.plane.x, x0, 'listo: el avión despega');
});

test('sin aviso de carga (cliente viejo, pruebas) la partida no espera; quien se va o tarda de más tampoco retiene', () => {
  const room = startedRoom();
  const x0 = room.plane.x;
  room.tick();
  assert.notEqual(room.plane.x, x0);

  const r2 = startedRoom();
  r2.handleMapLoading('H');
  r2.players.delete('H');
  assert.equal(r2.mapLoadHolding(), false, 'se fue: no se le espera');

  const r3 = startedRoom();
  r3.handleMapLoading('H');
  assert.equal(r3.mapLoadHolding(), true);
  assert.equal(r3.mapLoadHolding(Date.now() + MAP_LOAD_WAIT_MS + 1), false, 'tope de espera');
  // Pasada la ventana, un aviso tardío no vuelve a detener la partida
  r3.handleMapLoading('H', Date.now() + MAP_LOAD_WAIT_MS + 2);
  assert.equal(r3.mapLoadHolding(), false);
});
