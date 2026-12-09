// test/viewmodelVisible.test.js
// Que la primera persona nunca se quede vacía (informe bug-fp-vacio): la cámara del arma con un aspecto válido aunque
// naciera con la ventana a 0 × 0.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FirstPersonWeaponRig, fakeRenderer, frame, sleep, until } from './helpers/fpRigHarness.js';

const mainSrc = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');

test('aspecto: la cámara del arma nacida con la ventana a 0 × 0 se arregla al dibujar y con cada cambio de tamaño', () => {
  const { innerWidth, innerHeight } = globalThis.window;
  globalThis.window.innerWidth = 0;
  globalThis.window.innerHeight = 0; // minimizada justo cuando main.js crea el jugador
  let rig;
  try {
    rig = new FirstPersonWeaponRig();
  } finally {
    globalThis.window.innerWidth = innerWidth;
    globalThis.window.innerHeight = innerHeight;
  }
  assert.ok(Number.isNaN(rig.camera.aspect), 'nace con NaN (0 / 0)');
  rig.setAspect(NaN);
  rig.setAspect(0);
  rig.setAspect(Infinity);
  assert.ok(Number.isNaN(rig.camera.aspect), 'un aspecto no válido no se aplica');
  frame(rig);
  rig.render(fakeRenderer());
  assert.equal(rig.camera.aspect, 1280 / 720, 'al dibujar, el del lienzo');
  assert.ok(rig.camera.projectionMatrix.elements.every(Number.isFinite));
  rig.setAspect(16 / 10);
  assert.equal(rig.camera.aspect, 16 / 10);
  // main.js: la cámara del arma recibe el tamaño aunque el del lienzo no haya cambiado (antes salía sin tocarla)
  const fn = mainSrc.slice(mainSrc.indexOf('function applyViewportSize()'), mainSrc.indexOf('let onViewportResized'));
  assert.ok(fn.indexOf('localPlayer.onResize(w / h);') > 0);
  assert.ok(fn.indexOf('localPlayer.onResize(w / h);') < fn.indexOf('if (size.x === w && size.y === h) return;'));
});

test('recarga de M249, RPG-7 y Javelin con su modelo v1 de respaldo (con cargador): sin error y a la vista', async () => {
  const rig = new FirstPersonWeaponRig();
  rig._renderer = fakeRenderer({ compileMs: 5 });
  frame(rig);
  await rig.ensurePackArms();
  const warns = [];
  const warn = console.warn;
  console.warn = (...a) => warns.push(a.map(String).join(' '));
  try {
    for (const w of ['lmg_m60', 'rocket_launcher', 'javelin']) {
      assert.ok(rig.models[w].userData.weaponMesh.userData.magGroup, `${w}: en Node es el v1 de respaldo, con cargador`);
      rig.setWeapon(w);
      let f;
      for (let i = 0; i < 40; i++) f = frame(rig, { reloading: true, reloadProgress: i / 40 });
      for (let i = 0; i < 20; i++) frame(rig);
      assert.ok(f.meshes > 0, `${w} a la vista recargando`);
    }
    assert.deepEqual(warns, [], 'ni un error en el fotograma');
  } finally {
    console.warn = warn;
  }
});

test('un error en el fotograma del arma no se lleva el fotograma: se avisa una vez y se sigue', () => {
  const rig = Object.create(FirstPersonWeaponRig.prototype);
  let calls = 0;
  rig.stepView = () => {
    calls++;
    throw new TypeError('roto');
  };
  const warns = [];
  const warn = console.warn;
  console.warn = (...a) => warns.push(a);
  try {
    for (let i = 0; i < 3; i++) assert.doesNotThrow(() => rig.update(1 / 60, {}));
  } finally {
    console.warn = warn;
  }
  assert.equal(calls, 3);
  assert.equal(warns.length, 1, 'un aviso por mensaje, no uno por fotograma');
});

test('programas que no enlazan (otra GPU): al dibujar el pack la primera vez se ve el arma de siempre, sin reconstruirlo', async () => {
  // Esta "GPU" no enlaza el programa de los brazos de los packs
  const r = fakeRenderer({ compileMs: 5, linked: (m) => !String(m.name).startsWith('fp_arms') });
  const rig = new FirstPersonWeaponRig();
  rig._renderer = r;
  const warns = [];
  const warn = console.warn;
  console.warn = (...a) => warns.push(a.map(String).join(' '));
  try {
    rig.syncPacks({ smg: true });
    rig.setWeapon('smg');
    assert.ok(await until(() => { frame(rig); return rig.packStatus('smg') === 'ready'; }, 6000));
    frame(rig);
    rig.render(r); // primer dibujo con el pack
    assert.equal(rig.packStatus('smg'), 'failed');
    assert.ok(warns.some((w) => /el pack smg no enlaza en esta GPU/.test(w)), warns.join('\n'));
    for (let i = 0; i < 4; i++) frame(rig);
    const f = frame(rig);
    assert.equal(f.view, 'legacy');
    assert.ok(f.meshes > 0, 'el arma de siempre a la vista');
    await sleep(300);
    frame(rig);
    assert.equal(rig._building.size + rig._buildQueue.length, 0, 'no se vuelve a construir');
    const before = warns.length;
    for (let i = 0; i < 5; i++) rig.render(r);
    assert.equal(warns.length, before, 'una sola comprobación');
  } finally {
    console.warn = warn;
  }
});

test('programas enlazados: el pack se queda y se comprueba una sola vez', async () => {
  const r = fakeRenderer({ compileMs: 5 });
  const rig = new FirstPersonWeaponRig();
  rig._renderer = r;
  rig.syncPacks({ pistol: true });
  rig.setWeapon('pistol');
  assert.ok(await until(() => { frame(rig); return rig.packStatus('pistol') === 'ready'; }, 6000));
  frame(rig);
  rig.render(r);
  assert.equal(rig.activePack?.linkChecked, true);
  assert.equal(rig.packStatus('pistol'), 'ready');
  assert.equal(frame(rig).view, 'pack');
});
