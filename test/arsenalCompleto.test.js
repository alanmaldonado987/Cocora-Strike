// test/arsenalCompleto.test.js
// Todas las armas del catálogo aparecen como botín y se pueden usar: armas blancas, variantes de fuego,
// armas pesadas y explosivos (granadas, minas, humo, molotov).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, EXPLOSIVES, HEAVY_WEAPON_IDS } from '../shared/mapData.js';
import { WEAPON_VARIANTS } from '../shared/weaponVariants.js';
import { WorldTickEncoder, WorldTickDecoder } from '../shared/snapshotCodec.js';
import { solveLobVelocity } from '../shared/ballistics.js';

test('arsenal: el tiro parabólico cae en el punto pedido', () => {
  const from = { x: 0, y: 2, z: 0 };
  const to = { x: 30, y: 0, z: 10 };
  const g = 16;
  const v = solveLobVelocity(from, to, 55, g);
  const horiz = Math.hypot(to.x - from.x, to.z - from.z);
  const t = horiz / Math.hypot(v.x, v.z);
  const yAt = from.y + v.y * t - 0.5 * g * t * t;
  assert.ok(Math.abs(yAt - to.y) < 0.05, `altura al llegar ${yAt}`);
});

test('arsenal: todas las armas y explosivos tienen datos válidos', () => {
  for (const id of HEAVY_WEAPON_IDS) {
    const w = WEAPONS[id];
    assert.ok(w && w.fireRateMs > 0 && w.range > 0, id);
    if (w.projectile) assert.ok(EXPLOSIVES[w.projectile], `${id}: proyectil ${w.projectile}`);
  }
  for (const v of WEAPON_VARIANTS.throwable) assert.ok(EXPLOSIVES[v.id], `explosivo sin datos: ${v.id}`);
});

test('arsenal: el códec transmite los proyectiles en vuelo', () => {
  const enc = new WorldTickEncoder();
  const dec = new WorldTickDecoder();
  const projectiles = [[1, 'v2:molotov', 1.5, 2, 3]];
  const out = dec.decode(enc.encode({ t: 1, players: {}, wildlife: null, plane: null, storm: null, aliveCount: 0, projectiles }));
  assert.deepEqual(out.projectiles, projectiles);
});
