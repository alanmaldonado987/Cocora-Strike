// Gesto «Echarse un porro»: con el avatar de verdad de cada personaje, en las caladas la boquilla queda en los labios
// (client/js/player/tpSmoke.js) y al botar el humo la mano se aparta de la cara.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';
import * as THREE from 'three';
import { CHARACTER_VARIANTS } from '../client/js/player/characterModels.js';
import { spanWeight } from '../client/js/player/tpSmoke.js';
import { getEmote } from '../shared/emotes.js';

const create = await loadAvatars({ weapons: false });
const def = getEmote('porro');

test('porro: las caladas van tras prenderlo y no se cruzan con las bocanadas', () => {
  assert.ok(def.propFrom < def.litFrom);
  def.drags.forEach(([from, to], i) => {
    assert.ok(to > def.litFrom && to > from);
    assert.ok(def.exhales[i][0] > to, 'primero aspira y después bota el humo');
  });
  assert.equal(spanWeight(def.drags, 3.5), 1);
  assert.equal(spanWeight(def.drags, 6), 0);
});

for (const id of ['base', ...CHARACTER_VARIANTS.map((v) => v.id)]) {
  test(`porro: ${id} se lo lleva a la boca prendido y lo aparta al exhalar`, () => {
    const a = create('T', 0, false, null, id);
    const parent = new THREE.Group();
    parent.add(a.root);
    const step = () => a.animate(4, 'ground', 'fists', 0, 'idle', 1 / 60, false, false, false, 0, -1, null);
    for (let i = 0; i < 30; i++) step();
    a.setEmote('porro#1');
    const cigar = a.root.getObjectByName('cigarProp');
    let head = null;
    a.root.traverse((o) => { if (o.isBone && o.name === 'Head') head = o; });
    assert.equal(cigar.visible, false, 'aún no lo ha sacado');
    const tipToHead = () => {
      a.root.updateMatrixWorld(true);
      const tip = cigar.localToWorld(new THREE.Vector3(0, 0, -0.055));
      return tip.distanceTo(head.getWorldPosition(new THREE.Vector3()));
    };
    const at = {};
    for (let i = 1; i <= 10.6 * 60; i++) {
      step();
      for (const t of [3.5, 6, 8.6, 10.5]) if (i === Math.round(t * 60)) at[t] = { d: tipToHead(), lit: cigar.visible && cigar.userData.ember.visible, puffs: parent.getObjectByName('smokeFx')?.children.filter((s) => s.visible).length || 0 };
    }
    for (const t of [3.5, 8.6]) {
      assert.ok(at[t].lit, `prendido a los ${t} s`);
      // Igual en las dos caladas: la pone la boca del cuerpo, no el clip
      assert.ok(at[t].d < 0.34, `${t} s: boquilla a ${at[t].d.toFixed(2)} m del hueso de la cabeza`);
    }
    assert.ok(Math.abs(at[3.5].d - at[8.6].d) < 0.03, `en las dos caladas en el mismo sitio (${at[3.5].d.toFixed(3)} y ${at[8.6].d.toFixed(3)})`);
    assert.ok(at[6].d > at[3.5].d + 0.08, 'al botar el humo la mano se aparta');
    assert.ok(at[6].puffs > 15 && at[10.5].puffs > 15, `sale humo (${at[6].puffs}, ${at[10.5].puffs})`);
    a.dispose?.();
  });
}
