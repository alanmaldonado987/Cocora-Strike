// El mapa (valle o escenario) viaja junto a la semilla: sala, inicio, entrada a mitad y navegación de bots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';

function createFakeIo() {
  const events = [];
  const io = {
    events,
    emit(name, data) {
      events.push({ name, data });
    },
    to() {
      return io;
    }
  };
  return io;
}

function room() {
  const io = createFakeIo();
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  return { io, r };
}

test('mapIdFlow: la sala anuncia el próximo mapa y la partida lo usa', () => {
  const { r } = room();
  assert.equal(r.lobbyState().nextMapId, 'cocora');
  r.setNextMapId('pueblo_atomico');
  assert.equal(r.lobbyState().nextMapId, 'pueblo_atomico');
  r.beginMatchMap();
  assert.equal(r.mapId, 'pueblo_atomico');
  assert.equal(r.map.mapId, 'pueblo_atomico');
  r.setNextMapId('nada');
  assert.equal(r.nextMapId, 'cocora', 'un id desconocido es el valle');
});

test('mapIdFlow: quien entra a mitad recibe el mapa', () => {
  const { r } = room();
  r.setNextMapId('pueblo_atomico');
  r.beginMatchMap();
  const sent = [];
  r.addHumanPlayer({ id: 'tarde', emit: (name, data) => sent.push({ name, data }) }, 'Tarde');
  const joined = sent.find((e) => e.name === S2C.JOINED_MIDGAME);
  assert.ok(joined, 'no recibió JOINED_MIDGAME');
  assert.equal(joined.data.mapId, 'pueblo_atomico');
});

test('mapIdFlow: volver a Battle Royale vuelve al valle', () => {
  const { io, r } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  r.setNextMapId('pueblo_atomico');
  r.startGame({ botCount: 0 });
  assert.equal(r.map.mapId, 'cocora');
  const started = io.events.find((e) => e.name === S2C.GAME_STARTED);
  assert.equal(started.data.mapId, 'cocora');
});

test('mapIdFlow: un escenario no cambia el mapa elegido en la sala', () => {
  const { r } = room();
  r.configureBots({ mapId: 'malecon_rio' });
  r.setNextMapId('carguero');
  assert.equal(r.lobbyState().mapId, 'malecon_rio', 'el selector conserva el Malecón');
  assert.equal(r.lobbyState().nextMapId, 'carguero');
  assert.equal(r.lobbyChosenMapId(), 'malecon_rio');
  r.configureBots({ mapId: 'cocora' });
  assert.equal(r.nextMapId, 'cocora');
});

test('mapIdFlow: la navegación se pide por mapa', () => {
  const { r } = room();
  const asked = [];
  r.enableNavigation({ request: (seed, mapId) => asked.push([seed, mapId]), getNav: () => null });
  r.setNextMapId('pueblo_atomico');
  r.beginMatchMap();
  assert.ok(asked.some(([seed, id]) => seed === r.seed && id === 'pueblo_atomico'), JSON.stringify(asked));
});
