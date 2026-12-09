// Hombro fuera de la vista en primera persona (client/js/player/boneIK.js keepShoulderBelow): con el puño alto (molotov
// cogido por el cuello) el hombro izquierdo del rig y la cúpula de su manga quedaban delante de la cámara y tapaban
// media pantalla al encender y al lanzar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { keepShoulderBelow, slideToReach } from '../client/js/player/boneIK.js';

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

test('keepShoulderBelow: con fade la corrección entra poco a poco detrás de la cámara, sin salto en z = 0', () => {
  const dropAt = (z) => { const r = rig([-0.03, 0.02, z]); return keepShoulderBelow(r.bones, 'Left', r.cam, -0.1, 0.6, 0.06); };
  assert.equal(dropAt(0.06), 0);
  assert.equal(dropAt(0.08), 0);
  assert.ok(Math.abs(dropAt(0.03) - 0.06) < 1e-6, `a medio camino, la mitad: ${dropAt(0.03)}`);
  assert.ok(Math.abs(dropAt(-0.001) - dropAt(0.001)) < 0.002, `continuo en z = 0: ${dropAt(-0.001)} ${dropAt(0.001)}`);
  assert.ok(Math.abs(dropAt(-0.05) - (0.12 + 0.03)) < 1e-6, `delante, entera: ${dropAt(-0.05)}`);
  for (let z = 0.06; z > -0.06; z -= 0.005) assert.ok(Math.abs(dropAt(z) - dropAt(z - 0.005)) < 0.02, `salto en ${z}`);
});

test('keepShoulderBelow: sin huesos no hace nada', () => {
  const { cam } = rig([0, 0, -0.1]);
  assert.equal(keepShoulderBelow(new Map(), 'Left', cam, -0.12), 0);
});

// Mano de apoyo en tercera persona (soldierAvatar): con el brazo estirado no llegaba al guardamanos de las armas largas
// (escopeta, M4, AK, AWM, M249: la muñeca se quedaba 6-20 cm corta, flotando bajo el arma); se desliza hacia atrás por el
// eje del cañón hasta donde llega el brazo, sobre el arma.
test('slideToReach: sin tocar si el brazo llega', () => {
  const out = new THREE.Vector3();
  const t = slideToReach(new THREE.Vector3(0, 0, 0.4), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1), 0.47, 0.2, out);
  assert.equal(t, 0);
  assert.deepEqual(out.toArray(), [0, 0, 0.4]);
});

test('slideToReach: atrás por el eje hasta el alcance justo', () => {
  const out = new THREE.Vector3();
  const sh = new THREE.Vector3(-0.15, 0.1, 0);
  const axis = new THREE.Vector3(0.1, 0, 1).normalize();
  const t = slideToReach(new THREE.Vector3(0, 0, 0.6), sh, axis, 0.47, 0.3, out);
  assert.ok(t < 0 && t > -0.3, `t ${t}`);
  assert.ok(Math.abs(out.distanceTo(sh) - 0.47) < 1e-6, `dist ${out.distanceTo(sh)}`);
  // sobre el eje
  const d = out.clone().sub(new THREE.Vector3(0, 0, 0.6));
  assert.ok(d.clone().cross(axis).length() < 1e-9);
});

test('slideToReach: como mucho maxBack, y sin alcance posible al punto más cercano del eje', () => {
  const out = new THREE.Vector3();
  const t = slideToReach(new THREE.Vector3(0, 0, 1.2), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1), 0.47, 0.2, out);
  assert.ok(Math.abs(t + 0.2) < 1e-9);
  assert.ok(Math.abs(out.z - 1.0) < 1e-9);
  // El eje pasa a 0.6 m del hombro: no llega nunca; va al punto más cercano (sin pasar de maxBack)
  const t2 = slideToReach(new THREE.Vector3(0.6, 0, 0.3), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1), 0.47, 1, out);
  assert.ok(Math.abs(t2 + 0.3) < 1e-9, `t2 ${t2}`);
  assert.ok(Math.abs(out.z) < 1e-9);
});
