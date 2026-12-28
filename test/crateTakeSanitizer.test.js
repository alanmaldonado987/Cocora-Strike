// Saquear cajas de jugadores caídos: el mensaje crate_take necesita su saneador (sin él llegaba sin datos)
import test from 'node:test';
import assert from 'node:assert/strict';

test('caja: elegir un arma de la misma ranura con otra variante la cambia por la tuya (y "todo" solo da munición)', async () => {
  const { takeFromCrate } = await import('../shared/crate.js');
  const mk = () => ({
    equipped: 'smg',
    reserveAmmo: 0,
    weaponSkins: { rifle: 'glb:akm' },
    weapons: { rifle: { unlocked: true, mag: 5 }, smg: { unlocked: true, mag: 30 } }
  });
  const entry = { kind: 'weapon', type: 'rifle', variant: 'glb:fal', mag: 20, reserve: 0 };
  const p = mk();
  const r = takeFromCrate(p, [entry], 0);
  assert.ok(r.tookAny);
  assert.equal(p.weaponSkins.rifle, 'glb:fal');
  assert.equal(p.weapons.rifle.mag, 20);
  assert.equal(p.equipped, 'rifle');
  assert.deepEqual(r.contents.map((e) => [e.type, e.variant, e.mag]), [['rifle', 'glb:akm', 5]]);
  const q = mk();
  const all = takeFromCrate(q, [entry], 'all');
  assert.equal(q.weaponSkins.rifle, 'glb:akm');
  assert.equal(q.reserveAmmo, 20);
  assert.equal(all.contents.length, 0);
});
