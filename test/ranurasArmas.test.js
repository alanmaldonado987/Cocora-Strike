// Ranuras del personaje (shared/weaponGroups.js): un arma cuerpo a cuerpo, una de una mano, dos principales (dos manos /
// pesada) y bombas. Recoger a mano un arma de un grupo lleno suelta una de las que se llevaban; al pasar por encima no
// se cambia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weaponGroupOf } from '../shared/weaponGroups.js';

test('ranuras: grupos de cada arma (el subfusil va con las de dos manos)', () => {
  assert.equal(weaponGroupOf('fists'), 'melee');
  assert.equal(weaponGroupOf('pistol'), 'oneHand');
  assert.equal(weaponGroupOf('revolver'), 'oneHand');
  for (const id of ['shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'rocket_launcher', 'javelin']) {
    assert.equal(weaponGroupOf(id), 'twoHand', id);
  }
  assert.equal(weaponGroupOf('throwable'), 'throwable');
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
