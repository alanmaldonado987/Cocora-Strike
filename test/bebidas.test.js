// Bebidas (shared/drinks.js, server/room/drinks.js): se lleva una de cada una, se toma al instante la elegida y su efecto dura unos segundos.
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
  assert.ok(PLAYER_PRIVATE_FIELDS.includes('drinks'), 'las bebidas que lleva solo las ve su dueño');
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

test('recoger: se lleva una de cada una, al pasar; la que ya lleva se queda en el suelo', () => {
  const { r, me } = roomOnGround();
  const a = r.createLootItem(DRINK_LOOT_TYPE, me.x, me.y, me.z, false, 'chicha');
  assert.equal(r.applyLootToPlayer(me, a, false), true);
  assert.deepEqual(me.drinks, ['chicha']);
  assert.ok(!r.loot.has(a.id));
  assert.deepEqual(r.selfStateOf(me).drinks, ['chicha']);

  const b = r.createLootItem(DRINK_LOOT_TYPE, me.x, me.y, me.z, false, 'lulada');
  assert.equal(r.applyLootToPlayer(me, b, false), true, 'otra distinta se recoge sola, sin soltar la que llevaba');
  assert.deepEqual(me.drinks, ['chicha', 'lulada']);
  const c = r.createLootItem(DRINK_LOOT_TYPE, me.x, me.y, me.z, false, 'aguapanela');
  assert.equal(r.applyLootToPlayer(me, c, false), true);
  assert.deepEqual(me.drinks, ['chicha', 'lulada', 'aguapanela']);
  assert.ok(![...r.loot.values()].some((i) => i.droppedBy === me.id), 'no suelta ninguna');

  const same = r.createLootItem(DRINK_LOOT_TYPE, me.x, me.y, me.z, false, 'lulada');
  assert.equal(r.applyLootToPlayer(me, same, true), false, 'la que ya lleva no se recoge, ni a mano');
  assert.ok(r.loot.has(same.id));
  const bad = r.createLootItem(DRINK_LOOT_TYPE, me.x, me.y, me.z, false, 'gaseosa');
  assert.equal(r.applyLootToPlayer(me, bad, true), false);
  assert.deepEqual(me.drinks, ['chicha', 'lulada', 'aguapanela']);
});

test('tomar: gasta solo la pedida, avisa a la sala y sin bebida no pasa nada', () => {
  const { r, me, sent } = roomOnGround();
  r.handleDrink('h1');
  assert.equal(used(sent).length, 0);
  me.drinks = ['chicha', 'lulada'];
  r.handleDrink('h1', 'lulada');
  assert.deepEqual(me.drinks, ['chicha'], 'las demás siguen en la mochila');
  assert.equal(me.drinkEffect, 'lulada');
  assert.deepEqual(used(sent), [{ playerId: 'h1', drink: 'lulada', durationMs: DRINKS.lulada.durationMs }]);
  // Pedir una que no lleva (o no decir cuál) toma la primera que lleve
  r.handleDrink('h1', 'aguapanela');
  assert.deepEqual(me.drinks, []);
  assert.equal(me.drinkEffect, 'chicha', 'la nueva reemplaza al efecto anterior');
  assert.equal(activeDrink(me, Date.now()).id, 'chicha');
  assert.equal(activeDrink(me, Date.now() + DRINKS.chicha.durationMs + 1), null);
  // Abatido o en el aire no se toma
  me.drinks = ['lulada'];
  me.downed = true;
  r.handleDrink('h1');
  assert.deepEqual(me.drinks, ['lulada']);
  me.downed = false;
  me.state = 'falling';
  r.handleDrink('h1');
  assert.deepEqual(me.drinks, ['lulada']);
});

test('elegir: la 6 da la vuelta por las que lleva y la L pide la elegida', async () => {
  const { carriedDrinks, drinkToTake, nextDrink } = await import('../shared/drinks.js');
  assert.deepEqual(carriedDrinks(['chicha', 'nada', 'chicha', 'lulada']), ['chicha', 'lulada']);
  assert.deepEqual(carriedDrinks('chicha'), []);
  assert.equal(drinkToTake(['chicha', 'lulada'], 'lulada'), 'lulada');
  assert.equal(drinkToTake(['chicha', 'lulada'], 'aguapanela'), 'chicha');
  assert.equal(drinkToTake([], 'chicha'), '');
  assert.equal(nextDrink(['chicha', 'lulada', 'aguapanela'], 'chicha'), 'lulada');
  assert.equal(nextDrink(['chicha', 'lulada', 'aguapanela'], 'aguapanela'), 'chicha');
  assert.equal(nextDrink(['chicha'], 'chicha'), 'chicha');
  assert.equal(nextDrink([], ''), '');
  // El mensaje llega saneado: solo un texto corto
  const { sanitizers } = await import('../server/validation.js');
  assert.deepEqual(sanitizers[C2S.PLAYER_DRINK]({ drink: 'lulada' }), { drink: 'lulada' });
  assert.deepEqual(sanitizers[C2S.PLAYER_DRINK](undefined), { drink: '' });
  assert.deepEqual(sanitizers[C2S.PLAYER_DRINK]({ drink: { a: 1 } }), { drink: '' });
  const fs = await import('node:fs');
  const input = fs.readFileSync(new URL('../client/js/core/input.js', import.meta.url), 'utf8');
  assert.match(input, /code === 'Digit6'[^\n]*cycleDrink/);
});

test('chicha: el daño recibido baja un 35 % mientras dura', () => {
  const { r, me, other } = roomOnGround();
  r.damagePlayer(me, 20, other, 'rifle');
  assert.equal(me.hp, 80);
  me.drinks = ['chicha'];
  r.handleDrink('h1');
  r.damagePlayer(me, 20, other, 'rifle');
  assert.equal(me.hp, 67);
  me.drinkUntil = Date.now() - 1;
  r.damagePlayer(me, 20, other, 'rifle');
  assert.equal(me.hp, 47, 'acabado el efecto, el daño es el de siempre');
});

test('agua de panela: la zona no quita vida, las balas sí', () => {
  const { r, me, other } = roomOnGround();
  me.drinks = ['aguapanela'];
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
  me.drinks = ['lulada'];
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
  me.drinks = ['chicha'];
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

test('aviso al ir por una bebida: recoger o «ya la llevas»', async () => {
  const { drinkPickupCase } = await import('../shared/drinks.js');
  assert.equal(drinkPickupCase([], 'chicha'), 'take');
  assert.equal(drinkPickupCase(null, 'lulada'), 'take');
  assert.equal(drinkPickupCase(['chicha'], 'lulada'), 'take');
  assert.equal(drinkPickupCase(['chicha', 'lulada'], 'chicha'), 'same');
  assert.equal(drinkPickupCase(['chicha'], 'nada'), null);
  // Lo mismo que decide el servidor al recogerla
  const { r, me } = roomOnGround();
  const put = (variant) => r.createLootItem(DRINK_LOOT_TYPE, me.x + 0.5, me.y, me.z, false, variant);
  for (const [carried, floor] of [[[], 'chicha'], [['chicha'], 'lulada'], [['chicha'], 'chicha']]) {
    me.drinks = [...carried];
    const how = drinkPickupCase(carried, floor);
    assert.equal(r.takeDrinkItem(me, put(floor)), how === 'take', `${carried.join() || 'nada'} + ${floor}`);
  }
  // El aviso del cliente usa esos dos casos
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../client/js/world/loot.js', import.meta.url), 'utf8');
  assert.match(src, /YA LLEVAS \$\{label\}/);
  assert.match(src, /drinkPickupCase\(this\.lootHolder\?\.drinks/);
});
