// Gestos (bailes): el servidor los guarda como "id#n", los corta al moverse, disparar o recibir daño, y viajan en el
// snapshot como campo frío
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { C2S } from '../shared/protocol.js';
import { sanitizers } from '../server/validation.js';
import { EMOTES, getEmote, parseEmoteField } from '../shared/emotes.js';
import { PLAYER_COLD_FIELDS } from '../shared/snapshotCodec.js';

function roomOnGround() {
  const io = { emit() {}, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  r.startGame({ practice: true });
  const me = r.players.get('h1');
  Object.assign(me, { state: 'ground', x: 0, y: 0, z: 0, vx: 0, vz: 0, alive: true });
  return { r, me, other: r.players.get('h2') };
}

test('gestos: lista válida y lectura del campo de red', () => {
  assert.equal(EMOTES.length, 5);
  for (const e of EMOTES) {
    assert.ok(e.clip.startsWith('emote_'));
    assert.ok(e.seconds > 0);
  }
  assert.equal(parseEmoteField('salsa#3')?.id, 'salsa');
  assert.equal(parseEmoteField(''), null);
  assert.equal(parseEmoteField('baile_inventado#1'), null);
  assert.equal(getEmote('raya')?.loop, false);
  assert.ok(PLAYER_COLD_FIELDS.includes('emote'), 'viaja en el snapshot');
});

test('gestos: el validador acepta un id corto o null y rechaza lo demás', () => {
  const s = sanitizers[C2S.PLAYER_EMOTE];
  assert.deepEqual(s({ id: 'salsa' }), { id: 'salsa' });
  assert.deepEqual(s({ id: null }), { id: null });
  assert.equal(s({ id: 5 }), null);
  assert.equal(s({ id: 'x'.repeat(40) }), null);
  assert.equal(s('salsa'), null);
});

test('gestos: empezar uno lo publica y repetirlo cambia el valor', () => {
  const { r, me } = roomOnGround();
  r.handleEmote('h1', 'salsa');
  const first = r.serializePlayers().h1.emote;
  assert.match(first, /^salsa#\d+$/);
  r.handleEmote('h1', 'salsa');
  assert.notEqual(r.serializePlayers().h1.emote, first, 'el mismo gesto otra vez se reinicia');
  r.handleEmote('h1', 'no_existe');
  assert.match(me.emote, /^salsa#/, 'un id desconocido no cambia nada');
  r.handleEmote('h1', null);
  assert.equal(r.serializePlayers().h1.emote, '');
});

test('gestos: no se puede bailar en el aire ni nadando', () => {
  const { r, me } = roomOnGround();
  me.state = 'skydiving';
  r.handleEmote('h1', 'vallenato');
  assert.equal(me.emote || '', '');
  me.state = 'ground';
  me.isSwimming = true;
  r.handleEmote('h1', 'vallenato');
  assert.equal(me.emote || '', '');
});

test('gestos: moverse, recibir daño o disparar lo cortan; los de una vez terminan solos', () => {
  const { r, me, other } = roomOnGround();
  r.handleEmote('h1', 'caballito');
  me.vx = 4;
  r.updateEmote(me, Date.now());
  assert.equal(me.emote, '', 'moverse lo corta');

  me.vx = 0;
  r.handleEmote('h1', 'caballito');
  r.damagePlayer(me, 5, other, 'gun');
  assert.equal(me.emote, '', 'un golpe lo corta');

  r.handleEmote('h1', 'porro');
  r.updateEmote(me, Date.now() + 1000);
  assert.match(me.emote, /^porro#/);
  r.updateEmote(me, Date.now() + getEmote('porro').seconds * 1000 + 50);
  assert.equal(me.emote, '', 'termina solo');

  r.handleEmote('h1', 'salsa');
  r.handleShoot('h1', { origin: { x: 0, y: 1.6, z: 0 }, dir: { x: 0, y: 0, z: 1 } });
  assert.equal(me.emote, '', 'disparar lo corta');
});

test('gestos: el campo viaja por el códec del tick y llega al cambiar', async () => {
  const { WorldTickEncoder, WorldTickDecoder } = await import('../shared/snapshotCodec.js');
  const { r } = roomOnGround();
  const enc = new WorldTickEncoder();
  const dec = new WorldTickDecoder();
  const tick = (i) => dec.decode(enc.encode({ t: i * 50, interest: [], players: r.serializePlayers(), wildlife: null, vehicles: [], plane: r.plane, storm: {}, aliveCount: 1, projectiles: [] }));
  assert.equal(tick(0).players.h1.emote, '');
  r.handleEmote('h1', 'vallenato');
  assert.match(tick(1).players.h1.emote, /^vallenato#/);
  assert.match(tick(2).players.h1.emote, /^vallenato#/, 'se conserva entre fotogramas clave');
  r.handleEmote('h1', null);
  assert.equal(tick(3).players.h1.emote, '');
});

test('gestos: en la sala de espera se baila y toda la sala lo recibe; al empezar la partida se limpia', () => {
  const events = [];
  const io = { emit(ev, d) { events.push([ev, d]); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  events.length = 0;
  r.handleEmote('h1', 'salsa');
  const state = events.filter(([ev]) => ev === 'lobby_state').pop()?.[1];
  assert.ok(state, 'se reenvía el estado de la sala a todos');
  assert.match(state.players.find((p) => p.id === 'h1').emote, /^salsa#/);
  assert.equal(state.players.find((p) => p.id === 'h2').emote, '');
  r.startGame({ practice: true });
  assert.equal(r.players.get('h1').emote, '', 'el baile de la sala no sigue en la partida');
});
