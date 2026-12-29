// Bebidas (shared/drinks.js, server/room/drinks.js): se lleva una de cada una, se toma al instante la elegida y su efecto dura unos segundos.
// Agua de panela: la zona no quita vida. Chicha: menos daño. Lulada: cura poco a poco.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRINKS, DRINK_IDS, DRINK_LOOT_TYPE, activeDrink, drinkDamage, drinkOf, pickDrink } from '../shared/drinks.js';
import { LOOT_TYPES } from '../shared/mapData.js';
import { S2C, C2S } from '../shared/protocol.js';
import { PLAYER_PRIVATE_FIELDS } from '../shared/snapshotCodec.js';

const used = (sent) => sent.filter((m) => m.ev === S2C.DRINK_USED).map((m) => m.data);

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
  const fs = await import('node:fs');
  const input = fs.readFileSync(new URL('../client/js/core/input.js', import.meta.url), 'utf8');
  assert.match(input, /code === 'Digit6'[^\n]*cycleDrink/);
});
