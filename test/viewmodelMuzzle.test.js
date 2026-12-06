// test/viewmodelMuzzle.test.js
// La boca del arma de primera persona (escena y cámara propias, otro FOV) se reproyecta al mundo sin perder dónde se ve.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { muzzleBeforeImpact, projectViewmodelPoint } from '../client/js/player/muzzleProject.js';

function cams() {
  const vm = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 6);
  const world = new THREE.PerspectiveCamera(90, 16 / 9, 0.05, 500);
  world.position.set(10, 2, -5);
  world.rotation.set(0.3, 1.1, 0);
  world.updateMatrixWorld(true);
  return { vm, world };
}

test('boca: un punto en el centro de la vista del viewmodel cae en el eje de la cámara del mundo', () => {
  const { vm, world } = cams();
  const out = new THREE.Vector3();
  projectViewmodelPoint({ x: 0, y: 0, z: -0.7 }, vm, world, 0.7, out);
  const fwd = new THREE.Vector3(0, 0, -1).transformDirection(world.matrixWorld);
  const expected = world.position.clone().addScaledVector(fwd, 0.7);
  assert.ok(out.distanceTo(expected) < 1e-6, `${out.toArray()} vs ${expected.toArray()}`);
});

test('boca: un punto abajo a la derecha sigue abajo a la derecha tras proyectar', () => {
  const { vm, world } = cams();
  const out = new THREE.Vector3();
  projectViewmodelPoint({ x: 0.2, y: -0.15, z: -0.6 }, vm, world, 0.8, out);
  const ndcVm = new THREE.Vector3(0.2, -0.15, -0.6).applyMatrix4(vm.projectionMatrix);
  const ndcW = out.clone().project(world);
  assert.ok(ndcW.x > 0 && ndcW.y < 0, `abajo a la derecha: ${ndcW.toArray()}`);
  // Misma posición en pantalla pese a FOV distintos
  assert.ok(Math.abs(ndcW.x - ndcVm.x) < 1e-5 && Math.abs(ndcW.y - ndcVm.y) < 1e-5);
});

test('boca: detrás de la cámara del arma no hay proyección', () => {
  const { vm, world } = cams();
  assert.equal(projectViewmodelPoint({ x: 0, y: 0, z: 0.5 }, vm, world, 1, new THREE.Vector3()), null);
});

test('trazadora: pared pegada al ojo (impacto antes que la boca) conserva el origen; impacto lejano usa la boca', () => {
  const eye = { x: 0, y: 1.6, z: 0 };
  const fwd = { x: 0, y: 0, z: -1 };
  const muzzle = { x: 0.1, y: 1.5, z: -0.6 };
  assert.equal(muzzleBeforeImpact(eye, fwd, muzzle, { x: 0, y: 1.6, z: -0.4 }), false);
  assert.equal(muzzleBeforeImpact(eye, fwd, muzzle, { x: 0, y: 1.6, z: -0.62 }), false, 'dentro de la holgura');
  assert.equal(muzzleBeforeImpact(eye, fwd, muzzle, { x: 0, y: 1.6, z: -20 }), true);
});
