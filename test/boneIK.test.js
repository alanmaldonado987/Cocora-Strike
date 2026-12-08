// Hombro fuera de la vista en primera persona (client/js/player/boneIK.js keepShoulderBelow): con el puño alto (molotov
// cogido por el cuello) el hombro izquierdo del rig y la cúpula de su manga quedaban delante de la cámara y tapaban
// media pantalla al encender y al lanzar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { keepShoulderBelow } from '../client/js/player/boneIK.js';

/** Cámara girada y movida, un padre común (el rig) y el grupo del hombro con el brazo colgando de él. */
function rig(armCam) {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  cam.position.set(3, 1.6, -2);
  cam.rotation.set(-0.3, 0.8, 0.05);
  scene.add(cam);
  const root = new THREE.Group();
  root.position.set(0.1, 0.25, -0.16);
  root.rotation.set(0.2, -0.4, 0.1);
  cam.add(root);
  const shoulder = new THREE.Group();
  root.add(shoulder);
  const arm = new THREE.Group();
  shoulder.add(arm);
  scene.updateMatrixWorld(true);
  // El brazo donde se pide (espacio de la cámara)
  const w = cam.localToWorld(new THREE.Vector3(...armCam));
  arm.position.copy(shoulder.worldToLocal(w));
  scene.updateMatrixWorld(true);
  const bones = new Map([['LeftShoulder', shoulder], ['LeftArm', arm]]);
  const at = () => cam.worldToLocal(arm.getWorldPosition(new THREE.Vector3()));
  return { cam, bones, at };
}

test('keepShoulderBelow: baja el hombro visible hasta el límite, solo en vertical de la cámara', () => {
  const { cam, bones, at } = rig([-0.036, -0.035, -0.094]);
  const drop = keepShoulderBelow(bones, 'Left', cam, -0.12);
  const p = at();
  assert.ok(Math.abs(drop - 0.085) < 1e-6, `bajó ${drop}`);
  assert.ok(Math.abs(p.y + 0.12) < 1e-6, `y ${p.y}`);
  assert.ok(Math.abs(p.x + 0.036) < 1e-6 && Math.abs(p.z + 0.094) < 1e-6, `x/z cambiaron: ${p.x} ${p.z}`);
});

test('keepShoulderBelow: no toca el hombro ya bajo ni el que queda detrás de la cámara', () => {
  const low = rig([-0.04, -0.15, -0.08]);
  assert.equal(keepShoulderBelow(low.bones, 'Left', low.cam, -0.12), 0);
  assert.ok(Math.abs(low.at().y + 0.15) < 1e-6);
  const behind = rig([0.2, 0.12, 0.21]);
  assert.equal(keepShoulderBelow(behind.bones, 'Left', behind.cam, -0.12), 0);
  assert.ok(Math.abs(behind.at().y - 0.12) < 1e-6);
});

test('keepShoulderBelow: con pendiente, el límite baja con la distancia (borde inferior de la vista)', () => {
  const { cam, bones, at } = rig([0.159, -0.16, -0.25]);
  const drop = keepShoulderBelow(bones, 'Left', cam, -0.1, 0.6);
  assert.ok(Math.abs(at().y + 0.25) < 1e-6, `y ${at().y}`);
  assert.ok(Math.abs(drop - 0.09) < 1e-6, `bajó ${drop}`);
  const far = rig([0.07, -0.44, -0.355]);
  assert.equal(keepShoulderBelow(far.bones, 'Left', far.cam, -0.1, 0.6), 0);
});

test('keepShoulderBelow: sin huesos no hace nada', () => {
  const { cam } = rig([0, 0, -0.1]);
  assert.equal(keepShoulderBelow(new Map(), 'Left', cam, -0.12), 0);
});
