// Sala: el cliente sabe su id antes de ver la sala, y la partida libre arranca con un solo humano
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';

function room() {
  const events = [];
  const io = { emit(ev, d) { events.push(['all', ev, d]); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  return { r, events };
}

test('sala: LOBBY_JOINED (id propio) llega antes que el estado de la sala', () => {
  const { r, events } = room();
  r.addHumanPlayer({ id: 'h1', emit(ev, d) { events.push(['h1', ev, d]); } }, 'Uno');
  const joined = events.findIndex(([to, ev]) => to === 'h1' && ev === S2C.LOBBY_JOINED);
  const state = events.findIndex(([, ev]) => ev === S2C.LOBBY_STATE);
  assert.ok(joined >= 0 && state >= 0);
  assert.ok(joined < state, 'primero el id, después la sala');
  assert.equal(events[joined][2].selfId, 'h1');
  assert.equal(r.hostId, 'h1');
});

test('partida libre: un humano solo, sin bots, sin daño de tormenta ni fin de partida', () => {
  const { r } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.startGame({ practice: true, botCount: 6 });
  assert.equal(r.phase, 'playing');
  assert.equal([...r.players.values()].filter((p) => p.isBot).length, 0);
  const me = r.players.get('h1');
  me.state = 'ground';
  r.storm.radius = 1;
  r.storm.centerX = 9999;
  const hp = me.hp;
  for (let i = 0; i < 60; i++) r.updateStorm(0.1);
  assert.equal(me.hp, hp, 'la tormenta no daña');
  r.checkWinCondition();
  assert.equal(r.phase, 'playing', 'un solo vivo no termina la partida libre');
  r.resetToLobby(true);
  assert.equal(r.practice, false);
});

test('sala: la partida usa el mapa anunciado (nextSeed) y al volver al lobby se anuncia otro', () => {
  const { r, events } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  const announced = events.filter(([, ev]) => ev === S2C.LOBBY_STATE).pop()[2].nextSeed;
  assert.ok(Number.isInteger(announced));
  r.startGame({ practice: true });
  assert.equal(r.seed, announced, 'el cliente ya tiene armado este mapa');
  let changed = false;
  for (let i = 0; i < 20 && !changed; i++) {
    r.resetToLobby(true);
    changed = r.nextSeed !== announced;
    r.startGame({ practice: true });
  }
  assert.ok(changed, 'después de una partida se elige otro mapa');
});
