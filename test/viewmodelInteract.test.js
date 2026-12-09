// test/viewmodelInteract.test.js
// Los gestos de las manos dentro del viewmodel (client/js/player/viewmodel.js): el arma baja con la mayor de las dos
// bajadas (curarse o el gesto), el arma y el pack se ocultan con las manos del gesto, solveArms pasa a las manos del
// gesto, disparar corta el gesto y cambiar de arma lo deja seguir solo si es un gesto de coger.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { FirstPersonWeaponRig } = await import('../client/js/player/viewmodel.js');
const src = fs.readFileSync(new URL('../client/js/player/viewmodel.js', import.meta.url), 'utf8');

test('la bajada del arma es la mayor de curarse y del gesto; el arma y el pack se ocultan con las manos del gesto', () => {
  assert.match(src, /const lowerK = this\.healLower > this\.interactLower \? this\.healLower : this\.interactLower;/);
  assert.match(src, /- lowerK \* 0\.3 \+ rp\[1\]/);
  assert.match(src, /- lowerK \* 0\.6;/);
  assert.match(src, /wMesh\.visible = !grenadeHidden && !this\.healHide && !this\.interactHide;/);
  assert.match(src, /pack\.root\.visible = !this\.healHide && !this\.interactHide;/);
  // El paso del gesto va justo tras el de curarse, antes de la M2 y de conducir (que lo cortan)
  assert.ok(src.indexOf('this.stepInteract(dt, info);') > src.indexOf('this.stepHeal(dt, info);'));
  assert.ok(src.indexOf('this.stepInteract(dt, info);') < src.indexOf('if (info.visible && info.mount)'));
});

test('solveArms: con las manos del gesto a la vista resuelve el gesto (y no las del arma)', () => {
  const calls = [];
  const rig = Object.assign(Object.create(FirstPersonWeaponRig.prototype), {
    healHide: false,
    interactHide: true,
    pivot: { visible: true },
    currentWeapon: 'assault_rifle',
    _packArmsMode: null,
    arms: null,
    packArms: null,
    hideFlames: () => calls.push('flames'),
    hideHealProps: () => calls.push('healProps'),
    solveInteractView: () => calls.push('interact'),
    solvePackArms: () => calls.push('packArms')
  });
  rig.solveArms(null, null, {});
  assert.deepEqual(calls, ['flames', 'healProps', 'interact']);
  calls.length = 0;
  rig.interactHide = false;
  rig.hideInteractProps = () => calls.push('hideInteract');
  rig._fpView = 'wait';
  rig.solveArms(null, null, {});
  assert.ok(!calls.includes('interact'));
});

test('disparar corta el gesto; cambiar de arma pasa por weaponChangedInteract', () => {
  let cut = 0;
  const rig = Object.assign(Object.create(FirstPersonWeaponRig.prototype), {
    interruptInteract: () => cut++,
    activePack: null,
    recoilZ: 0,
    recoilPitch: 0
  });
  rig.triggerFire('assault_rifle', true);
  assert.equal(cut, 1);
  assert.match(src, /this\.resetThrow\(\);\s*\n\s*this\.weaponChangedInteract\(\);/);
});

test('playInteractGesture: sin gesto de primera persona (tercera, o en primera nadando) suenan los sonidos del gesto', async () => {
  const { viewmodelMethods } = await import('../client/js/player/viewmodel.js');
  const run = (over) => {
    const cues = [];
    const pl = {
      alive: true, viewMode: 'first', isSwimming: false, avatar: null,
      fpRig: { playInteract: () => 0.8 },
      audio: { playInteractCues: (kind, push) => cues.push([kind, push]) },
      ...over
    };
    const fp = viewmodelMethods.playInteractGesture.call(pl, 'door', { x: 0, y: 0, z: 0, push: false });
    return { fp, cues };
  };
  let r = run({});
  assert.equal(r.fp, 0.8);
  assert.deepEqual(r.cues, [], 'primera persona con gesto: suenan los del gesto (fpInteract)');
  r = run({ isSwimming: true });
  assert.equal(r.fp, 0);
  assert.deepEqual(r.cues, [['door', false]], 'nadando en primera persona: también suena');
  r = run({ viewMode: 'third' });
  assert.deepEqual(r.cues, [['door', false]], 'tercera persona');
  r = run({ alive: false });
  assert.deepEqual(r.cues, [], 'muerto, nada');
  r = run({ fpRig: { playInteract: () => 0 } });
  assert.equal(r.fp, 0);
  assert.deepEqual(r.cues, [], 'primera persona con las manos ocupadas (granada, detonador): sin gesto ni sonido');
});
