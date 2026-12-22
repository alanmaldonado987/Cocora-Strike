// test/viewmodelVisible.test.js
// Que la primera persona nunca se quede vacía (informe bug-fp-vacio): la cámara del arma con un aspecto válido aunque
// naciera con la ventana a 0 × 0.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FirstPersonWeaponRig, fakeRenderer, frame, readyRig, sleep, until } from './helpers/fpRigHarness.js';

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

/** Fotogramas durante `ms` (tiempo real: el vigilante mira el reloj) con `over` en el info. */
async function frames(rig, ms, over = {}) {
  const end = performance.now() + ms;
  let f;
  while (performance.now() < end) {
    f = frame(rig, over, 0.05);
    await sleep(40);
  }
  return f;
}
async function withWarns(fn) {
  const warns = [];
  const warn = console.warn;
  console.warn = (...a) => warns.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  try {
    await fn(warns);
  } finally {
    console.warn = warn;
  }
  return warns;
}

test('vigilante de la vista: capas de la cámara del arma rotas -> aviso (una vez) y se recuperan', async () => {
  const rig = await readyRig({ compileMs: 5 });
  const warns = await withWarns(async () => {
    rig.camera.layers.set(5); // como si algo la hubiera dejado en otra capa
    await frames(rig, 1600);
    rig.camera.layers.set(5);
    await frames(rig, 1600);
  });
  assert.equal(rig.camera.layers.mask, 1, 'capa 0 de nuevo');
  assert.equal(warns.filter((w) => /vigilante: capas/.test(w)).length, 1, warns.join('\n'));
  assert.ok(frame(rig).meshes > 0);
});

test('vigilante de la vista: un pack listo que no dibuja nada -> el arma de siempre', async () => {
  const rig = await readyRig({ compileMs: 5 });
  rig.syncPacks({ sniper: true });
  rig.setWeapon('sniper');
  assert.ok(await until(() => { frame(rig); return rig.activePack?.key === 'sniper'; }, 6000));
  rig.activePack.root.traverse((o) => {
    if (o.isMesh) o.visible = false; // listo pero invisible (p. ej. una GPU que no lo dibuja)
  });
  const warns = await withWarns(() => frames(rig, 1800));
  assert.ok(warns.some((w) => /vigilante: nada a la vista/.test(w)), warns.join('\n'));
  const f = await frames(rig, 300);
  assert.equal(f.view, 'legacy');
  assert.ok(f.meshes > 0, 'el arma de siempre a la vista');
  assert.equal(rig.packStatus('sniper'), 'failed');
});

test('vigilante de la vista: NaN en el arma -> resortes a cero y se ve otra vez', async () => {
  const rig = await readyRig({ compileMs: 5 });
  const warns = await withWarns(async () => {
    // El retroceso vive en sus resortes (gameFeel.stepBounce): recoilZ/recoilPitch se reescriben desde ellos
    rig.ensureRecoilSprings();
    rig._rcZ.x = NaN;
    rig._rcP.x = NaN;
    await frames(rig, 1600);
  });
  assert.ok(warns.some((w) => /vigilante: NaN en el arma/.test(w)), warns.join('\n'));
  frame(rig);
  assert.ok(rig.pivot.matrixWorld.elements.every(Number.isFinite));
  assert.ok(frame(rig).meshes > 0);
});

test('vigilante de la vista: con la vista en el dron, nadando, conduciendo o en tercera persona no actúa', async () => {
  const rig = await readyRig({ compileMs: 5 });
  for (const over of [{ drone: true }, { swimming: true }, { driving: null, visible: false }, { mount: null, visible: false }]) {
    rig.camera.layers.set(5);
    const warns = await withWarns(() => frames(rig, 1400, over));
    assert.equal(rig.camera.layers.mask, 1 << 5, `${JSON.stringify(over)}: no toca nada`);
    assert.deepEqual(warns, []);
  }
  rig.camera.layers.set(0);
});

test('el vigilante de la vista sigue mirando aunque stepView falle en cada fotograma; avisos con tope', () => {
  const rig = Object.create(FirstPersonWeaponRig.prototype);
  let i = 0;
  let watched = 0;
  rig.stepView = () => {
    throw new TypeError(`roto ${i++}`);
  };
  rig.watchView = () => watched++;
  const warns = [];
  const warn = console.warn;
  console.warn = (...a) => warns.push(a);
  try {
    for (let k = 0; k < 30; k++) rig.update(1 / 60, {});
  } finally {
    console.warn = warn;
  }
  assert.equal(watched, 30);
  assert.equal(warns.length, 20, 'como mucho 20 mensajes distintos');
});

test('vigilante de la vista: la mano dada por lenta es la de esa arma; otra que carga después espera sus 3 s', () => {
  const rig = Object.create(FirstPersonWeaponRig.prototype);
  Object.assign(rig, { skins: {}, currentWeapon: 'smg', _waitMs: 0, waitFallbackMs: 3000, _waitForcedKey: 'smg' });
  assert.equal(rig.handWaitedTooLong(), true);
  rig.currentWeapon = 'pistol';
  assert.equal(rig.handWaitedTooLong(), false);
});
