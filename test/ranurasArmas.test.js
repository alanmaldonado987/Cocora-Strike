// Ranuras del personaje (shared/weaponGroups.js): un arma cuerpo a cuerpo, una de una mano, dos principales (dos manos /
// pesada) y bombas. Recoger a mano un arma de un grupo lleno suelta una de las que se llevaban; al pasar por encima no
// se cambia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { weaponGroupOf, weaponHeldInGroup, syncPrimaries, primaryInSlot } from '../shared/weaponGroups.js';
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
  for (const id of ['shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'rocket_launcher', 'javelin']) {
    assert.equal(weaponGroupOf(id), 'twoHand', id);
  }
  assert.equal(weaponGroupOf('throwable'), 'throwable');
});

test('ranuras: dos principales; una tercera a mano cambia la de la mano y entra en su misma tecla', () => {
  const { r, p } = room();
  assert.equal(r.applyLootToPlayer(p, r.createLootItem('assault_rifle', 0, p.y, 0)), true);
  assert.equal(r.applyLootToPlayer(p, r.createLootItem('pistol', 0, p.y, 0)), true, 'una de cada grupo sí');
  // La segunda principal entra sin soltar nada, en la tecla 4
  assert.equal(r.applyLootToPlayer(p, r.createLootItem('shotgun', 0, p.y, 0)), true);
  assert.deepEqual(syncPrimaries(p), ['assault_rifle', 'shotgun']);
  // Con las dos llenas, al pasar por encima (no a mano) no se cambia
  assert.equal(r.applyLootToPlayer(p, r.createLootItem('sniper', 0, p.y, 0), false), false);
  assert.equal(p.weapons.sniper.unlocked, false);
  // A mano, con el fusil en la mano: el fusil cae al suelo y el francotirador queda en su tecla (la 3)
  p.equipped = 'assault_rifle';
  const sniper = r.createLootItem('sniper', 0, p.y, 0);
  const before = r.loot.size;
  assert.equal(r.applyLootToPlayer(p, sniper, true), true);
  assert.equal(p.weapons.sniper.unlocked, true);
  assert.equal(p.weapons.assault_rifle.unlocked, false);
  assert.equal(p.weapons.shotgun.unlocked, true, 'la otra principal se queda');
  assert.equal(p.weapons.pistol.unlocked, true, 'la de una mano se queda');
  assert.equal(p.equipped, 'sniper');
  assert.deepEqual(syncPrimaries(p), ['sniper', 'shotgun']);
  const dropped = [...r.loot.values()].find((it) => it.type === 'assault_rifle' && it.dropped);
  assert.ok(dropped, 'el fusil quedó en el suelo');
  assert.equal(r.loot.size, before, 'se recogió el francotirador y quedó el fusil en el suelo');
  // Con la pistola en la mano se cambia la de la tecla 3
  p.equipped = 'pistol';
  assert.equal(weaponHeldInGroup(p, 'smg'), 'sniper');
  p.equipped = 'shotgun';
  assert.equal(weaponHeldInGroup(p, 'smg'), 'shotgun');
});

test('ranuras: la principal soltada deja su hueco y la siguiente entra ahí; el estado privado las lleva', () => {
  const { r, p } = room();
  r.applyLootToPlayer(p, r.createLootItem('smg', 0, p.y, 0));
  r.applyLootToPlayer(p, r.createLootItem('rifle', 0, p.y, 0));
  assert.deepEqual(syncPrimaries(p), ['smg', 'rifle']);
  r.dropWeaponSlot(p, 'smg');
  assert.deepEqual(syncPrimaries(p), [null, 'rifle']);
  r.applyLootToPlayer(p, r.createLootItem('lmg_m60', 0, p.y, 0));
  assert.deepEqual(r.selfStateOf(p).primaries, ['lmg_m60', 'rifle'], 'la nueva va a la tecla 3, la libre');
  assert.equal(primaryInSlot(p, 0), 'lmg_m60');
  assert.equal(primaryInSlot(p, 1), 'rifle');
});

test('ranuras: en las cajas el arma se cambia solo si se elige en el panel (la suya queda en la caja)', () => {
  const { r, p } = room();
  r.applyLootToPlayer(p, r.createLootItem('shotgun', 0, p.y, 0));
  r.applyLootToPlayer(p, r.createLootItem('smg', 0, p.y, 0));
  p.equipped = 'shotgun';
  const entry = { kind: 'weapon', type: 'rifle', mag: 30, reserve: 0 };
  assert.deepEqual(applyCrateEntry(p, entry, false), { taken: false, rest: entry }, 'tomar todo no la cambia');
  const res = applyCrateEntry(p, entry, true);
  assert.equal(res.taken, true);
  assert.equal(res.rest.type, 'shotgun');
  assert.equal(p.weapons.rifle.unlocked, true);
  assert.equal(p.weapons.shotgun.unlocked, false);
  assert.equal(p.weapons.smg.unlocked, true, 'la otra principal se queda');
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
  const KEY = { melee: 1, oneHand: 2, twoHand: 3, throwable: 5 };
  for (const [id, spec] of Object.entries(WEAPONS)) {
    const group = weaponGroupOf(id);
    assert.ok(group, `${id}: tiene ranura`);
    assert.equal(spec.slot, KEY[group], `${id}: tecla ${KEY[group]}`);
  }
  // La barra de ranuras (client/index.html) lleva esas teclas
  const html = await fs.readFile(new URL('../client/index.html', import.meta.url), 'utf8');
  const keyOf = (elId) => html.match(new RegExp(`id="${elId}"[^>]*>\\s*<span class="slot-key">(\\d)<`))?.[1];
  assert.deepEqual(
    ['slot-fists', 'slot-one-hand', 'slot-two-hand', 'slot-two-hand-b', 'slot-throwable'].map(keyOf),
    ['1', '2', '3', '4', '5']
  );
  // Y el HUD (hud.js SLOT_SHORT) nombra justo las armas de las ranuras 2, 3 y 4
  const hud = await fs.readFile(new URL('../client/js/ui/hud.js', import.meta.url), 'utf8');
  const short = hud.match(/const SLOT_SHORT = \{([^}]*)\}/)?.[1] || '';
  const named = [...short.matchAll(/(\w+):/g)].map((m) => m[1]).sort();
  assert.deepEqual(named, [...ONE_HAND_WEAPON_IDS, ...TWO_HAND_WEAPON_IDS].sort());
  for (const id of named) assert.ok(WEAPONS[id].slot === 2 || WEAPONS[id].slot === 3, id);
});
