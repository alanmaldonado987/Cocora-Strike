// test/m2Mount.test.js
// M2 emplazada en primera persona (tarea 18, opción b del usuario): cuándo se entra a la vista por el alza, la mezcla de
// entrada y salida sin saltos (montar, soltar el clic derecho, morir), los límites de elevación de la cuna y las manos en
// las empuñaduras de pala (también durante la recarga).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { M2_MOUNT, clampMountPitch, mountWanted, createMountState, stepMount, mountHandTargets } from '../client/js/player/m2Mount.js';
import { sampleTripodReload } from '../client/js/player/deployHands.js';
import { MOVE_MODE, DEPLOY_CONFIG } from '../shared/config.js';

const base = { alive: true, cameraMode: 'first', moveMode: MOVE_MODE.DEPLOYED, deploy: 'tripod', deployTimer: DEPLOY_CONFIG.setupSec, setupSec: DEPLOY_CONFIG.setupSec };

test('se entra a la vista por el alza solo con la M2 emplazada en primera persona (no el mortero, ni en tercera, ni muerto)', () => {
  assert.equal(mountWanted(base), true);
  assert.equal(mountWanted({ ...base, deploy: 'mortar' }), false, 'el mortero sigue en tercera persona');
  assert.equal(mountWanted({ ...base, deploy: undefined }), false);
  assert.equal(mountWanted({ ...base, cameraMode: 'third' }), false);
  assert.equal(mountWanted({ ...base, alive: false }), false);
  assert.equal(mountWanted({ ...base, moveMode: MOVE_MODE.IDLE }), false, 'recogida o derribado');
  assert.equal(mountWanted({ ...base, deployTimer: 0.1 }), false, 'al empezar el montaje aún no');
  assert.equal(mountWanted({ ...base, deployTimer: M2_MOUNT.enterAt * DEPLOY_CONFIG.setupSec + 0.01 }), true, 'cuando el arma ya baja al suelo');
});

test('elevación: la cuna (y la vista) no pasa de sus topes', () => {
  assert.equal(clampMountPitch(1), M2_MOUNT.pitchMax);
  assert.equal(clampMountPitch(-1), M2_MOUNT.pitchMin);
  assert.equal(clampMountPitch(0.1), 0.1);
  assert.ok(M2_MOUNT.pitchMin < 0 && M2_MOUNT.pitchMax > 0);
});

test('máquina de estados: entra, queda montada, sale al soltar; la mezcla nunca salta', () => {
  const st = createMountState();
  assert.equal(st.phase, 'off');
  const dt = 1 / 60;
  const seq = [];
  const run = (wanted, n) => {
    for (let i = 0; i < n; i++) {
      stepMount(st, dt, wanted);
      seq.push({ ...st });
    }
  };
  run(true, 2);
  assert.equal(st.phase, 'entering');
  run(true, Math.ceil(M2_MOUNT.enterSec / dt) + 2);
  assert.equal(st.phase, 'mounted');
  assert.equal(st.blend, 1);
  run(false, 2);
  assert.equal(st.phase, 'leaving');
  run(false, Math.ceil(M2_MOUNT.leaveSec / dt) + 2);
  assert.equal(st.phase, 'off');
  assert.equal(st.blend, 0);
  // Volver a montar a medio salir (o morir a medio entrar): continúa desde donde estaba
  run(true, 8);
  const mid = st.blend;
  run(false, 3);
  assert.ok(st.blend < mid && st.phase === 'leaving');
  let worst = 0;
  for (let i = 1; i < seq.length; i++) worst = Math.max(worst, Math.abs(seq[i].blend - seq[i - 1].blend));
  assert.ok(worst <= dt / Math.min(M2_MOUNT.enterSec, M2_MOUNT.leaveSec) + 1e-9, `salto de ${worst}`);
  // eased: la cámara usa la mezcla suavizada (0 y 1 en los extremos)
  assert.ok(seq.every((s) => s.eased >= 0 && s.eased <= 1));
});

test('manos: en las empuñaduras de pala; recargando, las del plan de la recarga; acaban otra vez en las empuñaduras', () => {
  const gripR = { x: -0.09, y: 0.02, z: -0.62 };
  const gripL = { x: 0.09, y: 0.02, z: -0.62 };
  const out = { right: { x: 0, y: 0, z: 0 }, left: { x: 0, y: 0, z: 0 }, cover: 0, belt: false };
  mountHandTargets(gripR, gripL, -1, out);
  assert.deepEqual(out.right, gripR);
  assert.deepEqual(out.left, gripL);
  const ref = { right: { x: 0, y: 0, z: 0 }, left: { x: 0, y: 0, z: 0 }, cover: 0, belt: false };
  for (const p of [0.1, 0.35, 0.6, 0.85]) {
    mountHandTargets(gripR, gripL, p, out);
    sampleTripodReload(p, gripR, gripL, ref);
    assert.deepEqual(out.right, ref.right);
    assert.deepEqual(out.left, ref.left);
  }
  mountHandTargets(gripR, gripL, 1, out);
  assert.ok(Math.hypot(out.right.x - gripR.x, out.right.y - gripR.y, out.right.z - gripR.z) < 1e-9);
  assert.ok(Math.hypot(out.left.x - gripL.x, out.left.y - gripL.y, out.left.z - gripL.z) < 1e-9);
});
