// test/airdrop.test.js
// Paquete de suministros: el C-130 sale cuando ya hay jugadores en tierra, anuncia la ruta una vez y, al tocar
// suelo, la caja pasa a ser botín con armas, munición y curación, dentro de la zona segura.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAirdropContents } from '../shared/crate.js';
import { WEAPONS } from '../shared/config.js';

test('contenido del paquete: un arma rara y una principal con el cargador lleno, munición y curación', () => {
  for (let i = 0; i < 20; i++) {
    const c = buildAirdropContents(() => (i * 0.137) % 1);
    const weapons = c.filter((e) => e.kind === 'weapon');
    assert.equal(weapons.length, 2);
    for (const w of weapons) assert.equal(w.mag, WEAPONS[w.type].magSize);
    assert.ok(c.some((e) => e.kind === 'ammo' && e.amount > 0));
    assert.ok(c.some((e) => e.kind === 'bandage'));
    assert.ok(c.some((e) => e.kind === 'medkit'));
  }
});
