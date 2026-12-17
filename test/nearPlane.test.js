// test/nearPlane.test.js
// Plano cercano según la altura (client/js/core/nearPlane.js): desde lo alto no parpadea lo lejano y de cerca no se
// cortan paredes, cabinas ni el piso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearPlaneFor, depthStepAt, applyNearPlane, NEAR_BASE } from '../client/js/core/nearPlane.js';

test('plano cercano: a ras del suelo es el de siempre y en lo alto distingue superficies a pocos centímetros', () => {
  for (const view of ['cabin', 'first', 'third', 'open']) {
    assert.equal(nearPlaneFor(1.7, view), NEAR_BASE);
    assert.equal(nearPlaneFor(-3, view), NEAR_BASE);
    assert.equal(nearPlaneFor(NaN, view), NEAR_BASE, 'sin altura, el de siempre');
    let last = 0;
    for (let h = 0; h <= 300; h += 2) {
      const n = nearPlaneFor(h, view);
      assert.ok(n >= last && n - last < 0.12, 'sube sin brincos');
      last = n;
    }
  }
  // Agua y vías van a 6 cm o más de lo que tienen debajo
  assert.ok(depthStepAt(300, NEAR_BASE) > 0.08, 'antes a 300 m no se distinguían');
  assert.ok(depthStepAt(600, nearPlaneFor(280, 'open')) < 0.03, 'cayendo, a 600 m');
  assert.ok(depthStepAt(300, nearPlaneFor(60, 'first')) < 0.04, 'en una azotea, a 300 m');
});

test('plano cercano: no corta una pared pegada al jugador ni lo que sigue la cámara', () => {
  // Hasta la esquina de la pantalla, con la mira, la vista de fábrica y el campo de visión más abierto, también en ultra ancho
  for (const fov of [8, 60, 78, 110]) {
    for (const aspect of [0.5, 16 / 9, 21 / 9]) {
      const t = Math.tan((fov * Math.PI) / 360);
      const corner = Math.hypot(1, t, t * aspect);
      assert.ok(nearPlaneFor(200, 'first', Infinity, fov, aspect) * corner < 0.35, `fov ${fov}, ${aspect.toFixed(2)}: el jugador mide 0.35 m de radio`);
    }
  }
  assert.ok(nearPlaneFor(200, 'open', 1.2) <= 0.3, 'con el personaje cerca de la cámara no lo corta');
});

test('plano cercano: la proyección solo se rehace si cambia lo suficiente', () => {
  let n = 0;
  const cam = { near: NEAR_BASE, updateProjectionMatrix: () => n++ };
  assert.equal(applyNearPlane(cam, NEAR_BASE * 1.01), false);
  assert.equal(applyNearPlane(cam, 0.8), true);
  assert.equal(cam.near, 0.8);
  assert.equal(n, 1);
});
