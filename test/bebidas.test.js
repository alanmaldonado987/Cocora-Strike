// Bebidas (shared/drinks.js, server/room/drinks.js): se lleva una, se toma al instante y su efecto dura unos segundos.
// Agua de panela: la zona no quita vida. Chicha: menos daño. Lulada: cura poco a poco.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { DRINKS, DRINK_IDS, DRINK_LOOT_TYPE, activeDrink, drinkDamage, drinkOf, pickDrink } from '../shared/drinks.js';
import { LOOT_TYPES } from '../shared/mapData.js';
import { S2C, C2S } from '../shared/protocol.js';
import { PLAYER_PRIVATE_FIELDS } from '../shared/snapshotCodec.js';
import { BLOCKED_WHILE_DOWNED } from '../server/connections.js';

function roomOnGround() {
  const sent = [];
  const io = { emit(ev, data) { sent.push({ ev, data }); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  r.startGame({ autoFillBots: false });
  const me = r.players.get('h1');
  const other = r.players.get('h2');
  const y = r.map.getGroundHeightAt(0, 0);
  for (const p of [me, other]) Object.assign(p, { state: 'ground', x: 0, y, z: 0, vx: 0, vz: 0, alive: true, hp: 100, armor: 0, shield: 0 });
  other.x = 30;
  return { r, me, other, sent };
}

const used = (sent) => sent.filter((m) => m.ev === S2C.DRINK_USED).map((m) => m.data);

test('catálogo: tres bebidas con su efecto, duración y color; el botín las conoce', () => {
  assert.deepEqual(DRINK_IDS, ['aguapanela', 'chicha', 'lulada']);
  for (const d of Object.values(DRINKS)) {
    assert.ok(d.durationMs >= 5000 && d.durationMs <= 30000, d.id);
    assert.match(d.color, /^#[0-9a-f]{6}$/);
    assert.ok(d.label && d.hint);
  }
  assert.equal(drinkOf('chicha').effect, 'resist');
  assert.equal(drinkOf('nada'), null);
  assert.equal(drinkOf('toString'), null);
  assert.ok(LOOT_TYPES[DRINK_LOOT_TYPE]);
  assert.ok(DRINK_IDS.includes(pickDrink(() => 0)) && DRINK_IDS.includes(pickDrink(() => 0.9999)));
  assert.ok(PLAYER_PRIVATE_FIELDS.includes('drink'), 'la bebida que lleva solo la ve su dueño');
  assert.ok(BLOCKED_WHILE_DOWNED.has(C2S.PLAYER_DRINK), 'abatido no se toma');
});

test('drinkDamage: la zona no quita con agua de panela, la chicha rebaja lo demás y nunca deja en cero', () => {
  const { aguapanela, chicha, lulada } = DRINKS;
  assert.equal(drinkDamage(8, 'storm', aguapanela), 0);
  assert.equal(drinkDamage(30, 'rifle', aguapanela), 30);
  assert.equal(drinkDamage(100, 'rifle', chicha), 65);
  assert.equal(drinkDamage(1, 'rifle', chicha), 1);
  assert.equal(drinkDamage(8, 'storm', chicha), 8, 'la chicha no protege de la zona');
  assert.equal(drinkDamage(40, 'rifle', lulada), 40);
  assert.equal(drinkDamage(40, 'rifle', null), 40);
  assert.equal(drinkDamage(9999, 'quit', chicha), 9999);
  assert.equal(drinkDamage(10, 'drown', chicha), 10);
});

test('recoger: se guarda una; con otra encima solo se cambia a mano y la vieja queda en el suelo', () => {
  const { r, me } = roomOnGround();
  const a = r.createLootItem(DRINK_LOOT_TYPE, me.x, me.y, me.z, false, 'chicha');
  assert.equal(r.applyLootToPlayer(me, a, false), true);
  assert.equal(me.drink, 'chicha');
  assert.ok(!r.loot.has(a.id));
  assert.equal(r.selfStateOf(me).drink, 'chicha');

  const b = r.createLootItem(DRINK_LOOT_TYPE, me.x, me.y, me.z, false, 'lulada');
  assert.equal(r.applyLootToPlayer(me, b, false), false, 'al pasar por encima no la cambia');
  assert.equal(me.drink, 'chicha');
  assert.equal(r.applyLootToPlayer(me, b, true), true);
  assert.equal(me.drink, 'lulada');
  const dropped = [...r.loot.values()].find((i) => i.type === DRINK_LOOT_TYPE && i.variant === 'chicha');
  assert.ok(dropped, 'la que llevaba queda en el suelo');
  assert.equal(dropped.droppedBy, me.id);

  const same = r.createLootItem(DRINK_LOOT_TYPE, me.x, me.y, me.z, false, 'lulada');
  assert.equal(r.applyLootToPlayer(me, same, true), false, 'la misma no se cambia');
  const bad = r.createLootItem(DRINK_LOOT_TYPE, me.x, me.y, me.z, false, 'gaseosa');
  assert.equal(r.applyLootToPlayer(me, bad, true), false);
});

test('tomar: gasta la bebida, avisa a la sala y sin bebida no pasa nada', () => {
  const { r, me, sent } = roomOnGround();
  r.handleDrink('h1');
  assert.equal(used(sent).length, 0);
  me.drink = 'chicha';
  r.handleDrink('h1');
  assert.equal(me.drink, '');
  assert.equal(me.drinkEffect, 'chicha');
  assert.deepEqual(used(sent), [{ playerId: 'h1', drink: 'chicha', durationMs: DRINKS.chicha.durationMs }]);
  assert.equal(activeDrink(me, Date.now()).id, 'chicha');
  assert.equal(activeDrink(me, Date.now() + DRINKS.chicha.durationMs + 1), null);
  // Abatido o en el aire no se toma
  me.drink = 'lulada';
  me.downed = true;
  r.handleDrink('h1');
  assert.equal(me.drink, 'lulada');
  me.downed = false;
  me.state = 'falling';
  r.handleDrink('h1');
  assert.equal(me.drink, 'lulada');
});

test('chicha: el daño recibido baja un 35 % mientras dura', () => {
  const { r, me, other } = roomOnGround();
  r.damagePlayer(me, 20, other, 'rifle');
  assert.equal(me.hp, 80);
  me.drink = 'chicha';
  r.handleDrink('h1');
  r.damagePlayer(me, 20, other, 'rifle');
  assert.equal(me.hp, 67);
  me.drinkUntil = Date.now() - 1;
  r.damagePlayer(me, 20, other, 'rifle');
  assert.equal(me.hp, 47, 'acabado el efecto, el daño es el de siempre');
});

test('agua de panela: la zona no quita vida, las balas sí', () => {
  const { r, me, other } = roomOnGround();
  me.drink = 'aguapanela';
  r.handleDrink('h1');
  r.damagePlayer(me, 10, null, 'storm');
  assert.equal(me.hp, 100);
  r.damagePlayer(other, 10, null, 'storm');
  assert.equal(other.hp, 90, 'a quien no la tomó, sí');
  r.damagePlayer(me, 10, other, 'rifle');
  assert.equal(me.hp, 90);
});

test('lulada: cura cada segundo hasta el tope y se apaga al acabar', () => {
  const { r, me } = roomOnGround();
  me.hp = 40;
  me.drink = 'lulada';
  r.handleDrink('h1');
  const t0 = me.drinkRegenAt - 1000;
  r.updateDrink(me, t0 + 500);
  assert.equal(me.hp, 40, 'aún no pasa el primer segundo');
  for (let s = 1; s <= 3; s++) r.updateDrink(me, t0 + s * 1000);
  assert.equal(me.hp, 40 + 3 * DRINKS.lulada.hpPerSec);
  me.hp = 98;
  r.updateDrink(me, t0 + 4000);
  assert.equal(me.hp, 100, 'no pasa de la vida máxima');
  r.updateDrink(me, me.drinkUntil + 1);
  assert.equal(me.drinkEffect, '');
});

test('morir apaga el efecto y la sala se entera', () => {
  const { r, me, other, sent } = roomOnGround();
  me.drink = 'chicha';
  r.handleDrink('h1');
  r.damagePlayer(me, 500, other, 'rifle');
  assert.equal(me.alive, false);
  assert.equal(me.drinkEffect, '');
  assert.deepEqual(used(sent).at(-1), { playerId: 'h1', drink: '', durationMs: 0 });
});

test('botín de la partida: salen las tres bebidas dentro de los regalos', () => {
  const { r } = roomOnGround();
  const found = new Set();
  for (const item of r.loot.values()) {
    for (const c of item.contents || []) if (c.type === DRINK_LOOT_TYPE) found.add(c.variant);
    if (item.type === DRINK_LOOT_TYPE) found.add(item.variant);
  }
  assert.deepEqual([...found].sort(), [...DRINK_IDS].sort());
});
