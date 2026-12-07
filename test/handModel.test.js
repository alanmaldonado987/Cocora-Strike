// test/handModel.test.js
// Manos de cinco dedos: se cuelgan de los huesos de mano, ocultan la manopla, son una sola malla con piel y se cierran
// con el agarre (en primera y tercera persona es el mismo código).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { attachFingerHands, releaseFingerHands, HAND_GEO_CACHE_MAX } from '../client/js/player/handModel.js';
import { createHandRig, applyHandGrip, GRIP_POSES } from '../client/js/player/handGrip.js';

/** Brazo de prueba: mano con los tres huesos de la manopla (marco: +Y hacia los dedos, +Z hacia la palma). */
function fakeBody() {
  const body = new THREE.Group();
  const bones = new Map();
  for (const side of ['Right', 'Left']) {
    const hand = new THREE.Bone();
    hand.name = `${side}Hand`;
    hand.position.set(side === 'Right' ? -0.3 : 0.3, 1.2, 0);
    body.add(hand);
    const f1 = new THREE.Bone();
    f1.name = `${side}HandFingers1`;
    f1.position.set(0, 0.1, 0);
    hand.add(f1);
    const f2 = new THREE.Bone();
    f2.name = `${side}HandFingers2`;
    f2.position.set(0, 0.04, 0);
    f1.add(f2);
    const th = new THREE.Bone();
    th.name = `${side}HandThumb1`;
    th.position.set(0.035, 0.04, 0.015);
    hand.add(th);
    for (const b of [hand, f1, f2, th]) bones.set(b.name, b);
  }
  return { body, bones };
}

/** Posición de la segunda articulación del dedo medio y distancia de la punta del dedo al nudillo (marco de la mano). */
const midFinger = (rig) => {
  const [b0, b1, b2] = rig.fingers[1].bones;
  const hand = b0.parent;
  b2.updateWorldMatrix(true, false);
  const joint = hand.worldToLocal(b1.getWorldPosition(new THREE.Vector3()));
  const tip = hand.worldToLocal(b2.localToWorld(new THREE.Vector3(0, 0.02, 0)));
  return { z: joint.z, reach: tip.distanceTo(b0.position) };
};

test('manos de cinco dedos: una malla con piel para las dos manos, cinco dedos y la manopla oculta', () => {
  const { body, bones } = fakeBody();
  const g = attachFingerHands(bones, body);
  assert.ok(g?.mesh?.isSkinnedMesh, 'malla con piel');
  assert.equal(g.mesh.parent, body);
  for (const side of ['Right', 'Left']) {
    assert.equal(g[side].fingers.length, 4, `${side}: cuatro dedos`);
    assert.ok(g[side].thumb, `${side}: pulgar`);
    for (const f of g[side].fingers) assert.equal(f.bones.length, 3, 'tres falanges');
    assert.ok(bones.get(`${side}HandFingers1`).scale.x < 0.01, 'manopla encogida');
  }
  // 2 manos × (4 dedos × 3 + pulgar × 2 + nudillos) huesos
  assert.equal(g.mesh.skeleton.bones.length, 2 * (12 + 2 + 1));
  // Sin textura legible (en node), color de guante por defecto
  assert.ok(g.material.color.r < 0.1);
});

test('agarre: los dedos se cierran hacia la palma y el índice queda más suelto en la empuñadura', () => {
  const { body, bones } = fakeBody();
  const g = attachFingerHands(bones, body);
  const rig = createHandRig(bones, 'Right');
  rig.five = g.Right;
  applyHandGrip(rig, GRIP_POSES.relaxed, 0);
  const open = midFinger(g.Right);
  applyHandGrip(rig, GRIP_POSES.fist, 0);
  const closed = midFinger(g.Right);
  assert.ok(closed.z > open.z + 0.01, `el dedo va hacia la palma (${open.z.toFixed(3)} -> ${closed.z.toFixed(3)})`);
  assert.ok(closed.reach < open.reach * 0.6, 'la punta vuelve hacia el nudillo (puño)');
  applyHandGrip(rig, GRIP_POSES.handle, 0);
  const idx = g.Right.fingers.find((f) => f.index).bones[0].quaternion;
  const mid = g.Right.fingers[1].bones[0].quaternion;
  assert.ok(idx.angleTo(g.Right.fingers[0].rest) < mid.angleTo(g.Right.fingers[1].rest), 'índice más suelto');
});

test('manos de cinco dedos: la geometría se arma una vez por medida de mano y la comparten los avatares iguales', () => {
  const a = fakeBody();
  const b = fakeBody();
  const ga = attachFingerHands(a.bones, a.body);
  const gb = attachFingerHands(b.bones, b.body);
  // Mismo cuerpo (mismas medidas): la misma geometría (crear 28 muñecos de práctica armaba 28 veces ~30 cápsulas)
  assert.equal(ga.mesh.geometry, gb.mesh.geometry);
  assert.equal(ga.shared, true);
  // ...pero cada uno con sus huesos, su esqueleto y su material (opacidad y destello por avatar)
  assert.notEqual(ga.mesh.skeleton, gb.mesh.skeleton);
  assert.notEqual(ga.material, gb.material);
  assert.equal(gb.mesh.skeleton.bones.length, ga.mesh.skeleton.bones.length);
  for (let i = 0; i < ga.mesh.skeleton.bones.length; i++) assert.equal(gb.mesh.skeleton.bones[i].name, ga.mesh.skeleton.bones[i].name);
  // Otra mano (más grande): otra geometría
  const c = fakeBody();
  for (const side of ['Right', 'Left']) c.bones.get(`${side}HandFingers1`).position.set(0, 0.13, 0);
  const gc = attachFingerHands(c.bones, c.body);
  assert.notEqual(gc.mesh.geometry, ga.mesh.geometry);
  assert.ok(gc.mesh.geometry.attributes.position.count === ga.mesh.geometry.attributes.position.count);
});

test('manos de cinco dedos: la caché libera la geometría que sale de ella cuando ya no la usa ningún avatar', () => {
  const make = (k) => {
    const b = fakeBody();
    for (const side of ['Right', 'Left']) b.bones.get(`${side}HandFingers1`).position.set(0, 0.2 + k * 0.001, 0);
    return attachFingerHands(b.bones, b.body);
  };
  const kept = make(0);
  let keptDisposed = false;
  kept.mesh.geometry.addEventListener('dispose', () => { keptDisposed = true; });
  const free = make(1);
  let freeDisposed = false;
  free.mesh.geometry.addEventListener('dispose', () => { freeDisposed = true; });
  releaseFingerHands(free); // su avatar ya se liberó
  // Llenar la caché con otras medidas: las dos primeras salen de ella
  for (let k = 2; k < HAND_GEO_CACHE_MAX + 4; k++) releaseFingerHands(make(k));
  assert.equal(freeDisposed, true, 'sin avatares que la usen: se libera al salir de la caché');
  assert.equal(keptDisposed, false, 'aún la usa un avatar: se queda');
  releaseFingerHands(kept);
  assert.equal(keptDisposed, true, 'fuera de la caché y sin usuarios: se libera al soltar el último');
  releaseFingerHands(kept); // dos veces no rompe nada
  releaseFingerHands(null);
});
