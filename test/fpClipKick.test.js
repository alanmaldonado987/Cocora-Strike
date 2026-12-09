// test/fpClipKick.test.js
// Golpe del disparo de los packs de pistola y revólver (client/js/player/fpClipKick.js): el clip `fire` mueve brazos y
// arma enteros hacia la cámara; se acerca a la pose de reposo en la fracción `kick` sin tocar las piezas del arma
// (corredera, martillo, vaina), que siguen haciendo su recorrido entero.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { dampClipKick } from '../client/js/player/fpClipKick.js';

function rig() {
  const root = new THREE.Group();
  const hand = new THREE.Object3D();
  hand.name = 'R_wrist';
  hand.position.set(0.1, -0.2, -0.3);
  hand.quaternion.setFromEuler(new THREE.Euler(0.1, 0.2, 0));
  const gun = new THREE.Object3D();
  gun.name = 'pistol';
  const slide = new THREE.Object3D();
  slide.name = 'slide';
  slide.position.set(0, 0.03, 0);
  root.add(hand);
  hand.add(gun);
  gun.add(slide);
  return { root, hand, gun, slide };
}

test('golpe del disparo: brazos y arma a `kick` de su recorrido desde el reposo; las piezas del arma enteras', () => {
  const { root, hand, gun, slide } = rig();
  const kickQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0.2, 0.3));
  const clip = new THREE.AnimationClip('fire', 0.4, [
    new THREE.VectorKeyframeTrack('R_wrist.position', [0, 0.1, 0.4], [0.1, -0.2, -0.3, 0.1, -0.1, -0.2, 0.1, -0.2, -0.3]),
    new THREE.QuaternionKeyframeTrack('R_wrist.quaternion', [0, 0.1], [...hand.quaternion.toArray(), ...kickQ.toArray()]),
    new THREE.QuaternionKeyframeTrack('pistol.quaternion', [0, 0.1], [0, 0, 0, 1, ...new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0, 0)).toArray()]),
    new THREE.VectorKeyframeTrack('slide.position', [0, 0.1], [0, 0.03, 0, 0, 0.03, -0.04])
  ]);
  const restQ = hand.quaternion.clone();
  assert.equal(dampClipKick(clip, root, gun, 0.5), clip);
  const [pos, quat, gunQ, slidePos] = clip.tracks;
  // Posición: a mitad de camino entre el reposo y la del clip
  assert.deepEqual([...pos.values].map((v) => +v.toFixed(6)), [0.1, -0.2, -0.3, 0.1, -0.15, -0.25, 0.1, -0.2, -0.3]);
  // Giro: slerp desde el reposo
  const got = new THREE.Quaternion().fromArray(quat.values, 4);
  const want = restQ.clone().slerp(kickQ, 0.5);
  assert.ok(got.angleTo(want) < 1e-3, `giro ${got.angleTo(want)}`); // valores en Float32
  assert.ok(new THREE.Quaternion().fromArray(quat.values, 0).angleTo(restQ) < 1e-3);
  // El nodo del arma también es "cuerpo" (sigue a la mano); su pieza (corredera) no se toca
  assert.ok(Math.abs(new THREE.Quaternion().fromArray(gunQ.values, 4).angleTo(new THREE.Quaternion()) - 0.2) < 1e-3);
  assert.deepEqual([...slidePos.values], [0, 0.03, 0, 0, 0.03, -0.04].map(Math.fround));
  // El reposo de los nodos no cambia
  assert.ok(hand.quaternion.equals(restQ));
  assert.equal(slide.position.z, 0);
});

test('golpe del disparo: kick 1 (o sin dato) deja el clip tal cual; pistas de nodos que no existen, intactas', () => {
  const { root, gun } = rig();
  const values = [0.1, -0.2, -0.3, 0.3, 0.3, 0.3];
  const clip = new THREE.AnimationClip('fire', 0.1, [
    new THREE.VectorKeyframeTrack('R_wrist.position', [0, 0.1], values),
    new THREE.VectorKeyframeTrack('nadie.position', [0, 0.1], values)
  ]);
  dampClipKick(clip, root, gun, 1);
  assert.deepEqual([...clip.tracks[0].values], values.map(Math.fround));
  dampClipKick(clip, root, gun, 0.5);
  assert.deepEqual([...clip.tracks[1].values], values.map(Math.fround));
  assert.notDeepEqual([...clip.tracks[0].values], values.map(Math.fround));
});

test('golpe del disparo: solo pistas lineales o por pasos; las de curva (CUBICSPLINE de glTF, suave) quedan intactas', () => {
  const { root, gun } = rig();
  // glTF CUBICSPLINE: 3 valores por clave (tangente de entrada, vértice, tangente de salida); amortiguar las
  // tangentes como si fueran posiciones las rompería
  const cubic = new THREE.VectorKeyframeTrack('R_wrist.position', [0, 0.1], [0, 0, 0, 0.1, -0.2, -0.3, 0, 0, 0, 0, 0, 0, 0.3, 0.3, 0.3, 0, 0, 0]);
  const factory = function InterpolantFactoryMethodGLTFCubicSpline() {};
  factory.isInterpolantFactoryMethodGLTFCubicSpline = true;
  cubic.createInterpolant = factory;
  const smooth = new THREE.VectorKeyframeTrack('R_wrist.position', [0, 0.1], [0.1, -0.2, -0.3, 0.3, 0.3, 0.3], THREE.InterpolateSmooth);
  const step = new THREE.VectorKeyframeTrack('R_wrist.position', [0, 0.1], [0.1, -0.2, -0.3, 0.3, 0.3, 0.3], THREE.InterpolateDiscrete);
  const before = [cubic, smooth].map((t) => [...t.values]);
  dampClipKick(new THREE.AnimationClip('fire', 0.1, [cubic, smooth, step]), root, gun, 0.5);
  assert.deepEqual([...cubic.values], before[0]);
  assert.deepEqual([...smooth.values], before[1]);
  assert.notDeepEqual([...step.values], [0.1, -0.2, -0.3, 0.3, 0.3, 0.3].map(Math.fround), 'por pasos: valores de pose, se amortiguan');
});
