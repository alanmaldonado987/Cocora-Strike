// Retarget de los clips del soldado a cuerpos con otra pose de reposo u otras proporciones (clipRetarget.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readRestPose, retargetClipsToBody } from '../client/js/player/clipRetarget.js';

/**
 * Cuerpo mínimo: raíz -> Hips -> Arm -> Hand. El brazo sale de la cadera con `armRest` (dirección de +Y del hueso en
 * el reposo) y gira `twist` sobre su eje; `armLen` es la longitud del brazo.
 */
function makeBody({ armRest, twist = 0, armLen = 10, hipsY = 100 }) {
  const scene = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, hipsY, 0);
  const arm = new THREE.Bone();
  arm.name = 'Arm';
  arm.position.set(0, 20, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), armRest.clone().normalize());
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist));
  arm.quaternion.copy(q);
  const hand = new THREE.Bone();
  hand.name = 'Hand';
  hand.position.set(0, armLen, 0);
  scene.add(hips);
  hips.add(arm);
  arm.add(hand);
  scene.updateMatrixWorld(true);
  return { scene, hips, arm, hand };
}

/** Clip del soldado: el brazo pasa de la pose T (+X) a apuntar al frente (+Z); trae traslaciones en todos los huesos. */
function soldierClip(base) {
  const fwd = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
  const tracks = [
    new THREE.VectorKeyframeTrack('Hips.position', [0], [0, 90, 0]),
    new THREE.VectorKeyframeTrack('Arm.position', [0], base.arm.position.toArray()),
    new THREE.VectorKeyframeTrack('Hand.position', [0], base.hand.position.toArray()),
    new THREE.QuaternionKeyframeTrack('Hips.quaternion', [0], [0, 0, 0, 1]),
    new THREE.QuaternionKeyframeTrack('Arm.quaternion', [0], fwd.toArray()),
    new THREE.QuaternionKeyframeTrack('Hand.quaternion', [0], [0, 0, 0, 1])
  ];
  return new Map([['aim', new THREE.AnimationClip('aim', 1, tracks)]]);
}

function pose(body, clip) {
  const mixer = new THREE.AnimationMixer(body.scene);
  mixer.clipAction(clip).play();
  mixer.update(0);
  body.scene.updateMatrixWorld(true);
}

const armDir = (body) => body.hand.getWorldPosition(new THREE.Vector3()).sub(body.arm.getWorldPosition(new THREE.Vector3())).normalize();

/** Punto de la "malla" del brazo (p. ej. la palma) a 1 unidad delante del hombro en el reposo, pegado al hueso. */
function addPalmMarker(body) {
  const marker = new THREE.Object3D();
  body.arm.add(marker);
  marker.position.copy(body.arm.worldToLocal(body.arm.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0, 1))));
  return () => marker.getWorldPosition(new THREE.Vector3()).sub(body.arm.getWorldPosition(new THREE.Vector3()));
}

test('retarget: con otro giro de reposo del hueso, la superficie del brazo gira como en el soldado', () => {
  // Misma malla (brazo en pose T) pero el hueso del brazo con otra torsión de reposo, como los rigs de Meshy del
  // Ejército: sin retarget la palma acababa mirando a otro lado (manos boca arriba al empuñar)
  const base = makeBody({ armRest: new THREE.Vector3(1, 0, 0) });
  const variant = makeBody({ armRest: new THREE.Vector3(1, 0, 0), twist: 2.1 });
  const raw = makeBody({ armRest: new THREE.Vector3(1, 0, 0), twist: 2.1 });
  const palms = [base, variant, raw].map(addPalmMarker);
  const clips = soldierClip(base);
  const baseRest = readRestPose(base.scene);
  pose(base, retargetClipsToBody(clips, base.scene, baseRest).get('aim'));
  pose(variant, retargetClipsToBody(clips, variant.scene, baseRest).get('aim'));
  pose(raw, clips.get('aim'));
  assert.ok(armDir(base).distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-4, 'el soldado apunta al frente');
  assert.ok(palms[1]().distanceTo(palms[0]()) < 1e-4, 'la palma de la variante queda como la del soldado');
  assert.ok(palms[2]().distanceTo(palms[0]()) > 0.5, 'sin retarget la palma quedaba girada');
});

test('retarget: un cuerpo en pose A hace el mismo gesto que el soldado en pose T', () => {
  const base = makeBody({ armRest: new THREE.Vector3(1, 0, 0) });
  const variant = makeBody({ armRest: new THREE.Vector3(1, -1, 0) });
  const clips = soldierClip(base);
  const baseRest = readRestPose(base.scene);
  pose(base, retargetClipsToBody(clips, base.scene, baseRest).get('aim'));
  pose(variant, retargetClipsToBody(clips, variant.scene, baseRest).get('aim'));
  assert.ok(armDir(variant).distanceTo(armDir(base)) < 1e-4);
});

test('retarget: cada cuerpo conserva sus longitudes y la cadera se escala por su altura', () => {
  const base = makeBody({ armRest: new THREE.Vector3(1, 0, 0) });
  const tall = makeBody({ armRest: new THREE.Vector3(1, 0, 0), armLen: 14, hipsY: 110 });
  const clips = soldierClip(base);
  const out = retargetClipsToBody(clips, tall.scene, readRestPose(base.scene)).get('aim');
  const names = out.tracks.map((t) => t.name);
  assert.ok(!names.includes('Arm.position') && !names.includes('Hand.position'), 'sin traslaciones fuera de Hips');
  pose(tall, out);
  assert.equal(tall.hand.position.y, 14, 'el brazo conserva su longitud');
  assert.ok(Math.abs(tall.hips.position.y - 90 * 1.1) < 1e-6, 'Hips del clip escalado por 110/100');
});

test('retarget: con el mismo reposo las pistas de rotación se comparten sin copiar', () => {
  const base = makeBody({ armRest: new THREE.Vector3(1, 0, 0) });
  const twin = makeBody({ armRest: new THREE.Vector3(1, 0, 0) });
  const clips = soldierClip(base);
  const out = retargetClipsToBody(clips, twin.scene, readRestPose(base.scene)).get('aim');
  const src = clips.get('aim').tracks.find((t) => t.name === 'Arm.quaternion');
  assert.equal(out.tracks.find((t) => t.name === 'Arm.quaternion'), src);
});
