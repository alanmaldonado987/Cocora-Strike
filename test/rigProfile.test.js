// Perfil de esqueleto para animar cualquier personaje (client/js/player/rigProfile.js) y su uso en el retarget
// (clipRetarget.js): alias de huesos, dedos opcionales, familia de pose, cadera anclada al reposo de cada cuerpo y
// cobertura alta en espejo (parkourClips.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildRigProfile, normalizeBodyForAnim, UNUSED_CLIPS } from '../client/js/player/rigProfile.js';
import { readRestPose, retargetClipsToBody, neutralPoseFor } from '../client/js/player/clipRetarget.js';
import { mirrorClip } from '../client/js/player/parkourClips.js';

const bone = (name, parent, [x, y, z] = [0, 0, 0]) => {
  const b = new THREE.Bone();
  b.name = name;
  b.position.set(x, y, z);
  parent?.add(b);
  return b;
};

/** Esqueleto mínimo de Meshy: columna, brazos (en T o en A) y piernas; dedos opcionales; nombres con o sin alias. */
function makeRig({ aPose = false, fingers = true, hipsZ = 0, alias = false } = {}) {
  const scene = new THREE.Group();
  const hips = bone(alias ? 'mixamorig:Hips' : 'Hips', scene, [0, 100, hipsZ]);
  const s2 = bone('Spine02', hips, [0, 10, 0]);
  const s1 = bone('Spine01', s2, [0, 10, 0]);
  const s0 = bone('Spine', s1, [0, 10, 0]);
  const neck = bone(alias ? 'Neck' : 'neck', s0, [0, 10, 0]);
  bone('Head', neck, [0, 8, 0]);
  for (const [side, sx] of [['Left', 1], ['Right', -1]]) {
    const sh = bone(`${side}Shoulder`, s0, [sx * 4, 8, 0]);
    const arm = bone(`${side}Arm`, sh, [0, 6, 0]);
    sh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(sx, aPose ? -1.2 : 0, 0).normalize());
    const fore = bone(`${side}ForeArm`, arm, [0, 25, 0]);
    const hand = bone(`${side}Hand`, fore, [0, 25, 0]);
    if (fingers) {
      bone(`${side}HandFingers2`, bone(`${side}HandFingers1`, hand, [0, 6, 0]), [0, 3, 0]);
      bone(`${side}HandThumb1`, hand, [2, 3, 0]);
    }
    const up = bone(`${side}UpLeg`, hips, [sx * 9, -5, 0]);
    up.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
    bone(`${side}ToeBase`, bone(`${side}Foot`, bone(`${side}Leg`, up, [0, 45, 0]), [0, 45, 0]), [0, 10, 0]);
  }
  scene.updateMatrixWorld(true);
  return scene;
}

test('perfil de rig: pose T o A, dedos opcionales (La Garra) y nada obligatorio que falte', () => {
  const t = buildRigProfile(makeRig());
  assert.equal(t.poseFamily, 'T');
  assert.equal(t.hasFingers, true);
  assert.deepEqual(t.missing, []);
  const a = buildRigProfile(makeRig({ aPose: true, fingers: false }));
  assert.equal(a.poseFamily, 'A');
  assert.equal(a.hasFingers, false, 'sin dedos: se usa la mano rígida');
  assert.equal(a.bones.LeftHandFingers1, null);
  assert.deepEqual(a.missing, [], 'los dedos no son obligatorios');
});

test('perfil de rig: un .glb con alias (mixamorig:Hips, Neck) queda con los nombres de los clips', () => {
  const scene = makeRig({ alias: true });
  const p = normalizeBodyForAnim(scene, 'prueba');
  assert.equal(p.bones.Hips, 'Hips');
  assert.equal(p.bones.neck, 'neck');
  assert.ok(scene.getObjectByName('Hips') && scene.getObjectByName('neck'), 'renombrados en la escena');
});

test('retarget: la cadera de los clips va al reposo de cada cuerpo (sin tirón entre paquetes ni cuerpos corridos)', () => {
  const base = makeRig({ hipsZ: -5.5 });
  const novia = makeRig({ aPose: true, hipsZ: 11.9 });
  const baseRest = readRestPose(base);
  // Clip en el sitio con la cadera 2 cm por delante de su reposo y bajando 10
  const clip = new THREE.AnimationClip('c', 1, [new THREE.VectorKeyframeTrack('Hips.position', [0], [0, 90, -3.5])]);
  const out = retargetClipsToBody(new Map([['c', clip]]), novia, baseRest).get('c').tracks[0].values;
  assert.ok(Math.abs(out[2] - (11.9 + 2)) < 1e-6, `z del cuerpo + lo que el clip se aparta: ${out[2]}`);
  assert.ok(Math.abs(out[1] - 90) < 1e-6);
});

test('retarget: un clip roto no tumba los demás; la pose neutra del aire es la misma para cuerpos T y A', () => {
  const base = makeRig();
  const rest = readRestPose(base);
  const bad = new THREE.AnimationClip('malo', 1, [{ name: 'Hips.position', clone() { throw new Error('rota'); }, values: [] }]);
  const good = new THREE.AnimationClip('bueno', 1, [new THREE.QuaternionKeyframeTrack('Hips.quaternion', [0], [0, 0, 0, 1])]);
  const warn = console.warn;
  console.warn = () => {};
  const out = retargetClipsToBody(new Map([['malo', bad], ['bueno', good]]), makeRig({ aPose: true, hipsZ: 3 }), rest);
  console.warn = warn;
  assert.ok(out.has('bueno') && !out.has('malo'));
  // Pose neutra: en el cuerpo en A, los brazos quedan como los del soldado en T
  const a = makeRig({ aPose: true });
  for (const [name, q] of neutralPoseFor(rest, a)) a.getObjectByName(name)?.quaternion.copy(q);
  a.updateMatrixWorld(true);
  const dir = (s) => s.getObjectByName('LeftForeArm').getWorldPosition(new THREE.Vector3()).sub(s.getObjectByName('LeftArm').getWorldPosition(new THREE.Vector3())).normalize();
  assert.ok(dir(a).angleTo(dir(base)) < 0.02, `brazo en T: ${dir(a).toArray()}`);
});

test('clips sin uso: no se adaptan a los cuerpos; la cobertura alta en espejo se asoma por el otro lado', () => {
  for (const name of ['Kung_Fu_Punch', 'kneel_reload', 'carry_heavy', 'Rifle_Charge_inplace']) assert.ok(UNUSED_CLIPS.has(name), name);
  const scene = makeRig();
  const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.3); // la columna hacia +X (izquierda)
  const clip = new THREE.AnimationClip('asomarse', 1, [new THREE.QuaternionKeyframeTrack('Spine02.quaternion', [0, 1], [...lean.toArray(), ...lean.toArray()])]);
  const mir = mirrorClip(clip, scene, 'espejo');
  const headX = (c) => {
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(c).play();
    mixer.setTime(0.5);
    scene.updateMatrixWorld(true);
    const x = scene.getObjectByName('Head').getWorldPosition(new THREE.Vector3()).x;
    mixer.stopAllAction();
    return x;
  };
  const a = headX(clip);
  const b = headX(mir);
  assert.ok(a > 5 && Math.abs(a + b) < 1e-3, `izquierda ${a.toFixed(2)}, espejo ${b.toFixed(2)}`);
});
