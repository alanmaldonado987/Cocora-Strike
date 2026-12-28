// test/accesoriosCampo.test.js
// Accesorios desde la consola del campo de pruebas (ui/testFieldPanel.js «Accesorios»): montar una mira en cualquier
// arma, aunque no esté en la mano, y poner o quitar el silenciador (player/weapons.js selectSightFor, setSuppressorOn).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { weaponMethods } = await import('../client/js/player/weapons.js');
const { compatibleSights } = await import('../shared/sights.js');

function fakePlayer() {
  const p = Object.create(weaponMethods);
  p.equipped = 'pistol';
  p.changes = [];
  p.onSightChange = (w, s) => p.changes.push(['sight', w, s]);
  p.onSuppressorChange = (on) => p.changes.push(['sup', on]);
  p.grantAllSights();
  return p;
}

test('accesorios: mira en un arma que no está en la mano, sin tocar la de la mano', () => {
  const p = fakePlayer();
  const target = compatibleSights('assault_rifle').find((id) => id !== p.getSightFor('assault_rifle'));
  assert.ok(target, 'el fusil admite más de una mira');
  const handBefore = p.getActiveSightId();
  assert.equal(p.selectSightFor('assault_rifle', target), true);
  assert.equal(p.getSightFor('assault_rifle'), target);
  assert.equal(p.getActiveSightId(), handBefore);
  assert.deepEqual(p.changes.at(-1), ['sight', 'assault_rifle', target]);
  // Sin mira y otra vez la misma: no cambia nada
  assert.equal(p.selectSightFor('assault_rifle', 'iron'), true);
  assert.equal(p.getSightFor('assault_rifle'), 'iron');
  assert.equal(p.selectSightFor('assault_rifle', 'iron'), false);
  // Una mira que el arma no admite: no
  const wrong = Object.keys(p.sights).find((id) => !compatibleSights('pistol').includes(id));
  if (wrong) assert.equal(p.selectSightFor('pistol', wrong), false);
});

test('accesorios: silenciador puesto o quitado sin depender del arma en mano', () => {
  const p = fakePlayer();
  p.equipped = 'sniper';
  assert.equal(p.suppressorOn, true);
  assert.equal(p.setSuppressorOn(true), false);
  assert.equal(p.setSuppressorOn(false), true);
  assert.equal(p.isSuppressorActive('smg'), false);
  assert.equal(p.setSuppressorOn(true), true);
  assert.equal(p.isSuppressorActive('smg'), true);
  // Sin silenciador recogido no se puede
  p.suppressorOwned = false;
  assert.equal(p.setSuppressorOn(false), false);
});

test('accesorios: la consola de recepción y la del polígono los ofrecen', async () => {
  const src = fs.readFileSync(new URL('../client/js/ui/testFieldPanel.js', import.meta.url), 'utf8');
  assert.match(src, /recepcion: \[[^\]]*'accesorios'/);
  assert.match(src, /tiro: \[[^\]]*'accesorios'/);
  const main = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');
  assert.match(main, /setSight: \(weaponId, sightId\) => localPlayer\.selectSightFor/);
  assert.match(main, /setSuppressor: \(on\) => localPlayer\.setSuppressorOn/);
});
