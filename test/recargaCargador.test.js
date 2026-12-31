// Recarga en tercera persona de las cuatro clásicas (Makarov, MP5, M4, AK): la palma de la izquierda va al cargador de
// verdad, lo saca con él y se cierra sobre él; fuera de la recarga el arma sigue fundida con su cargador (una malla menos
// por soldado). Avatar del juego en Node (tools/lib/avatarNode.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';
import { reloadHandGrip } from '../client/js/player/reloadMotion.js';
import { MAG_RELOAD_PHASES } from '../shared/reloadPlan.js';

test('reloadHandGrip: cargador con la mano cerrada, la manija pellizcada, y en la táctica no se toca la manija', () => {
  const ph = MAG_RELOAD_PHASES.legacy;
  assert.equal(reloadHandGrip(0.05, ph), null);
  assert.equal(reloadHandGrip(0.4, ph), 'cup');
  assert.equal(reloadHandGrip(0.75, ph), 'pinch');
  assert.equal(reloadHandGrip(0.75, ph, true), null);
  assert.equal(reloadHandGrip(0.95, ph), null);
  assert.equal(reloadHandGrip(-1, ph), null);
});

const create = await loadAvatars({ weapons: true });
const shown = (o) => {
  for (let q = o; q; q = q.parent) if (!q.visible) return false;
  return true;
};

for (const who of ['comando', 'base']) {
  for (const id of ['pistol', 'smg', 'assault_rifle', 'rifle']) {
    test(`recarga: ${who} con ${id} saca el cargador con la palma`, () => {
      const a = create('T', 0, false, null, who);
      a.setWeapon(id);
      const run = (p, n) => {
        for (let i = 0; i < n; i++) a.animate(i * 0.2, 'ground', id, -0.05, 'idle', 1 / 30, false, false, false, 0, p, null);
      };
      const look = () => {
        a.root.updateMatrixWorld(true);
        const bones = new Map();
        let weapon = null;
        a.root.traverse((o) => {
          if (o.isBone) bones.set(o.name, o);
          if (!weapon && o.userData?.forendGripPos && shown(o)) weapon = o;
        });
        let mag = null;
        const noMag = [];
        weapon.traverse((o) => {
          if (!mag && o.name === 'magazine') mag = o;
          if (/_sinCargador$/.test(o.name) && shown(o)) noMag.push(o);
        });
        const wrist = bones.get('LeftHand').getWorldPosition(new THREE.Vector3());
        const palm = wrist.lerp(bones.get('LeftHandFingers1').getWorldPosition(new THREE.Vector3()), 0.6);
        return { magShown: shown(mag), noMag: noMag.length, palmCm: new THREE.Box3().setFromObject(mag).distanceToPoint(palm) * 100 };
      };
      run(-1, 30);
      const rest = look();
      run(0.3, 25); // la mano en el cargador
      const atMag = look();
      run(0.4, 8); // sacándolo
      const out = look();
      run(-1, 40);
      const after = look();
      a.dispose?.();
      // Antes la muñeca iba al brocal y la palma quedaba a 16-19 cm del cargador
      assert.ok(atMag.palmCm < 4, `palma a ${atMag.palmCm.toFixed(1)} cm del cargador al cogerlo`);
      assert.ok(out.palmCm < 4, `palma a ${out.palmCm.toFixed(1)} cm del cargador al sacarlo`);
      assert.ok(atMag.magShown && out.magShown, 'el cargador de verdad se ve mientras recarga');
      if (id !== 'smg') {
        // (el de la MP5 tiene su propio material y siempre fue una pieza aparte)
        assert.ok(!rest.magShown && rest.noMag === 0, 'fuera de la recarga, el arma fundida de siempre');
        assert.ok(out.noMag > 0, 'en la recarga, la versión sin cargador');
        assert.ok(!after.magShown && after.noMag === 0, 'al terminar, otra vez la de siempre');
      }
    });
  }
}
