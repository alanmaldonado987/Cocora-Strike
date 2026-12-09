// test/viewmodelVisible.test.js
// Que la primera persona nunca se quede vacía (informe bug-fp-vacio): la cámara del arma con un aspecto válido aunque
// naciera con la ventana a 0 × 0.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FirstPersonWeaponRig, fakeRenderer, frame } from './helpers/fpRigHarness.js';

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
