// Huesos de torsión de la plantilla de personaje (client/js/player/twistBones.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTwistRig, twistAbout, TWIST_SHARE } from '../client/js/player/twistBones.js';

const X = new THREE.Vector3(1, 0, 0);

test('twistAbout saca solo el giro alrededor del eje', () => {
  const twist = new THREE.Quaternion().setFromAxisAngle(X, 0.9);
  const swing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.5);
  const out = twistAbout(swing.clone().multiply(twist), X, new THREE.Quaternion());
  assert.ok(out.angleTo(twist) < 1e-6, `giro ${out.angleTo(twist)}`);
  // Un balanceo puro no tiene giro
  assert.ok(twistAbout(swing, X, new THREE.Quaternion()).angleTo(new THREE.Quaternion()) < 1e-6);
});

/** Brazo de prueba a lo largo de +X: Arm -> ForeArm -> Hand, con ArmTwist y ForeArmTwist. */
function arm(withTwist = true) {
  const root = new THREE.Bone(); root.name = 'Spine';
  const a = new THREE.Bone(); a.name = 'LeftArm'; root.add(a);
  const f = new THREE.Bone(); f.name = 'LeftForeArm'; f.position.set(0.3, 0, 0); a.add(f);
  const h = new THREE.Bone(); h.name = 'LeftHand'; h.position.set(0.25, 0, 0); f.add(h);
  const list = [root, a, f, h];
  if (withTwist) {
    const at = new THREE.Bone(); at.name = 'LeftArmTwist'; at.position.set(0.075, 0, 0); a.add(at);
    const ft = new THREE.Bone(); ft.name = 'LeftForeArmTwist'; ft.position.set(0.125, 0, 0); f.add(ft);
    list.push(at, ft);
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(list);
  skeleton.calculateInverses();
  return { bones: new Map(list.map((b) => [b.name, b])), skeleton };
}

test('sin huesos de torsión no hay nada que mover', () => {
  const { bones, skeleton } = arm(false);
  assert.equal(createTwistRig(bones, skeleton), null);
});

test('el antebrazo toma la mitad del giro de la muñeca y el brazo deshace la mitad del suyo', () => {
  const { bones, skeleton } = arm();
  const rig = createTwistRig(bones, skeleton);
  assert.deepEqual(rig.bones.map((b) => b.name).sort(), ['LeftArmTwist', 'LeftForeArmTwist']);
  // Muñeca girada 90° sobre el antebrazo y doblada; brazo girado 60° sobre sí mismo
  const wrist = new THREE.Quaternion().setFromAxisAngle(X, Math.PI / 2);
  bones.get('LeftHand').quaternion.copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.4).multiply(wrist));
  bones.get('LeftArm').quaternion.setFromAxisAngle(X, Math.PI / 3);
  rig.apply();
  const fore = bones.get('LeftForeArmTwist').quaternion;
  assert.ok(Math.abs(2 * Math.acos(Math.min(1, fore.w)) - (Math.PI / 2) * TWIST_SHARE) < 0.05, `antebrazo ${fore.w}`);
  // ArmTwist en el mundo: gira solo (1 - TWIST_SHARE) de los 60°
  bones.get('Spine').updateMatrixWorld(true);
  const world = bones.get('LeftArmTwist').getWorldQuaternion(new THREE.Quaternion());
  assert.ok(Math.abs(world.angleTo(new THREE.Quaternion()) - (Math.PI / 3) * (1 - TWIST_SHARE)) < 1e-4);
});
