// Ranuras del personaje (shared/weaponGroups.js): un arma cuerpo a cuerpo, una de una mano, una de dos manos / pesada
// y bombas. Recoger a mano un arma de un grupo ocupado suelta la que se llevaba; al pasar por encima no se cambia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { weaponGroupOf, weaponHeldInGroup } from '../shared/weaponGroups.js';
import { applyCrateEntry } from '../shared/crate.js';

function room() {
  const io = { emit() {}, to: () => ({ emit() {} }) };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.phase = 'playing';
  const p = r.createFreshParticipant('p1', 'Uno');
  r.players.set('p1', p);
  Object.assign(p, { x: 0, y: r.map.getTerrainHeightAt(0, 0), z: 0, state: 'ground', alive: true });
  return { r, p };
}

test('ranuras: grupos de cada arma (el subfusil va con las de dos manos)', () => {
  assert.equal(weaponGroupOf('fists'), 'melee');
  assert.equal(weaponGroupOf('pistol'), 'oneHand');
  assert.equal(weaponGroupOf('revolver'), 'oneHand');
  for (const id of ['shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'rocket_launcher', 'javelin', 'tatuco']) {
    assert.equal(weaponGroupOf(id), 'twoHand', id);
  }
  assert.equal(weaponGroupOf('throwable'), 'throwable');
});

test('ranuras: recoger a mano otra de dos manos suelta la que se llevaba y queda la nueva en la mano', () => {
  const { r, p } = room();
  assert.equal(r.applyLootToPlayer(p, r.createLootItem('assault_rifle', 0, p.y, 0)), true);
  assert.equal(r.applyLootToPlayer(p, r.createLootItem('pistol', 0, p.y, 0)), true, 'una de cada grupo sí');
  // Al pasar por encima (no a mano) no se cambia
  assert.equal(r.applyLootToPlayer(p, r.createLootItem('sniper', 0, p.y, 0), false), false);
  assert.equal(p.weapons.sniper.unlocked, false);
  // A mano: el fusil cae al suelo con su cargador y se lleva el francotirador
  const sniper = r.createLootItem('sniper', 0, p.y, 0);
  const before = r.loot.size;
  assert.equal(r.applyLootToPlayer(p, sniper, true), true);
  assert.equal(p.weapons.sniper.unlocked, true);
  assert.equal(p.weapons.assault_rifle.unlocked, false);
  assert.equal(p.weapons.pistol.unlocked, true, 'la de una mano se queda');
  assert.equal(p.equipped, 'sniper');
  const dropped = [...r.loot.values()].find((it) => it.type === 'assault_rifle' && it.dropped);
  assert.ok(dropped, 'el fusil quedó en el suelo');
  assert.equal(r.loot.size, before, 'se recogió el francotirador y quedó el fusil en el suelo');
  assert.equal(weaponHeldInGroup(p, 'smg'), 'sniper');
});

test('ranuras: en las cajas el arma se cambia solo si se elige en el panel (la suya queda en la caja)', () => {
  const { r, p } = room();
  r.applyLootToPlayer(p, r.createLootItem('shotgun', 0, p.y, 0));
  const entry = { kind: 'weapon', type: 'rifle', mag: 30, reserve: 0 };
  assert.deepEqual(applyCrateEntry(p, entry, false), { taken: false, rest: entry }, 'tomar todo no la cambia');
  const res = applyCrateEntry(p, entry, true);
  assert.equal(res.taken, true);
  assert.equal(res.rest.type, 'shotgun');
  assert.equal(p.weapons.rifle.unlocked, true);
  assert.equal(p.weapons.shotgun.unlocked, false);
});

test('ranuras: la práctica tiene todo el arsenal (sin la regla)', () => {
  const { r, p } = room();
  r.givePracticeArsenal(p);
  assert.equal(p.weapons.pistol.unlocked && p.weapons.revolver.unlocked && p.weapons.sniper.unlocked, true);
  assert.equal(weaponHeldInGroup(p, 'smg'), null);
});

test('ranuras: el `slot` de cada arma es la tecla de su ranura (la barra del HUD y la ayuda de teclas)', async () => {
  const fs = await import('node:fs/promises');
  const { WEAPONS } = await import('../shared/config.js');
  const { ONE_HAND_WEAPON_IDS, TWO_HAND_WEAPON_IDS } = await import('../shared/weaponGroups.js');
  const KEY = { melee: 1, oneHand: 2, twoHand: 3, throwable: 4 };
  for (const [id, spec] of Object.entries(WEAPONS)) {
    const group = weaponGroupOf(id);
    assert.ok(group, `${id}: tiene ranura`);
    assert.equal(spec.slot, KEY[group], `${id}: tecla ${KEY[group]}`);
  }
  // La barra de ranuras (client/index.html) lleva esas teclas
  const html = await fs.readFile(new URL('../client/index.html', import.meta.url), 'utf8');
  const keyOf = (elId) => html.match(new RegExp(`id="${elId}"[^>]*>\\s*<span class="slot-key">(\\d)<`))?.[1];
  assert.deepEqual(
    ['slot-fists', 'slot-one-hand', 'slot-two-hand', 'slot-throwable'].map(keyOf),
    ['1', '2', '3', '4']
  );
  // Y el HUD (hud.js SLOT_SHORT) nombra justo las armas de las ranuras 2 y 3
  const hud = await fs.readFile(new URL('../client/js/ui/hud.js', import.meta.url), 'utf8');
  const short = hud.match(/const SLOT_SHORT = \{([^}]*)\}/)?.[1] || '';
  const named = [...short.matchAll(/(\w+):/g)].map((m) => m[1]).sort();
  assert.deepEqual(named, [...ONE_HAND_WEAPON_IDS, ...TWO_HAND_WEAPON_IDS].sort());
  for (const id of named) assert.ok(WEAPONS[id].slot === 2 || WEAPONS[id].slot === 3, id);
});
