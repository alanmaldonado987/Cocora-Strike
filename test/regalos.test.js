// Regalos (evento de Navidad): todo el botín del mapa va en regalos que se abren con E; sus objetos caen dispersos
// alrededor (fuera de las piezas desarmadas) y se recogen uno por uno. Los bots también los abren.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { REGALOS } from '../shared/regalos.data.js';
import { findOpenField } from './helpers/mapSpots.js';

function room() {
  const events = [];
  const io = { emit: (ev, data) => events.push({ ev, data }), to: () => ({ emit() {} }) };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.phase = 'playing';
  return { r, events };
}

test('regalos: cuatro modelos, cada uno con su versión abierta (desarmada) más ancha que cerrada', () => {
  assert.equal(Object.keys(REGALOS).length, 4);
  for (const [key, m] of Object.entries(REGALOS)) {
    assert.ok(Math.abs(m.cerrado.dims[1] - 1) < 0.1, `${key}: el cerrado mide ~1 m de alto`);
    assert.ok(Math.max(m.abierto.dims[0], m.abierto.dims[2]) > Math.max(m.cerrado.dims[0], m.cerrado.dims[2]) * 2, `${key}: abierto`);
  }
});

test('regalos: se abre con E, sus objetos caen alrededor y no se abre dos veces', () => {
  const { r, events } = room();
  const spot = findOpenField(r.map, { len: 8, halfW: 4, near: { x: 100, z: -150 } });
  const y = r.map.getTerrainHeightAt(spot.x, spot.z + 4);
  const p = r.createFreshParticipant('p1', 'Uno');
  r.players.set('p1', p);
  Object.assign(p, { x: spot.x, y, z: spot.z + 2.5, state: 'ground', alive: true, onGround: true });
  const gift = r.createGiftItem([{ type: 'medkit' }, { type: 'bandage' }, { type: 'smg', variant: null, sight: 'holo' }], spot.x, y, spot.z + 4.5);
  r.handlePickup('p1', gift.id);
  assert.equal(gift.opened, true);
  assert.ok(events.some((e) => e.ev === S2C.GIFT_OPENED && e.data.lootId === gift.id));
  const spawned = events.find((e) => e.ev === S2C.LOOT_SPAWNED)?.data.items || [];
  assert.equal(spawned.length, 3);
  for (const it of spawned) {
    const d = Math.hypot(it.x - gift.x, it.z - gift.z);
    assert.ok(d > 1.2 && d < 3.1, `${it.type} a ${d.toFixed(2)} m del regalo`);
    assert.equal(it.fromGift, gift.id);
  }
  assert.equal(spawned.find((it) => it.type === 'smg').sight, 'holo', 'el arma conserva su mira');
  // Ya abierto: no se puede volver a abrir ni recoger (queda de decorado)
  events.length = 0;
  r.handlePickup('p1', gift.id);
  assert.equal(events.length, 0);
  assert.equal(r.canPlayerReachLoot(p, gift, true), false);
});

test('regalos: un bot que llega a un regalo lo abre solo', () => {
  const { r } = room();
  const spot = findOpenField(r.map, { len: 8, halfW: 4, near: { x: 100, z: -150 } });
  const y = r.map.getTerrainHeightAt(spot.x, spot.z + 4);
  const bot = r.createFreshParticipant('bot1', 'Bot', true);
  bot.isBot = true;
  r.players.set('bot1', bot);
  Object.assign(bot, { x: spot.x, y, z: spot.z + 3, state: 'ground', alive: true, onGround: true });
  const gift = r.createGiftItem([{ type: 'ammo' }], spot.x, y, spot.z + 4);
  assert.equal(r.canPlayerReachLoot(bot, gift, false), true);
  assert.equal(r.applyLootToPlayer(bot, gift), true);
  assert.equal(gift.opened, true);
});
