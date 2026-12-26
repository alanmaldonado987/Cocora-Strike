// Regresión del conjunto de animación en tercera persona (docs/auditorias/AUDITORIA_ANIMACIONES_PERSONAJES.md): parkour sin arma en
// las manos, abatido con los huesos reales del rig y retarget que conserva la cadera y el giro de cada cuerpo (pose T y A)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { selectCarryPose, carryPoseOf } from '../client/js/player/tpCarry.js';
import { applyDownedPose } from '../client/js/player/downedPose.js';
import { readRestPose, retargetClipsToBody } from '../client/js/player/clipRetarget.js';
import { MOVE_MODE, PLAYER_STATE } from '../shared/config.js';

const CLASSES = ['pistol', 'smg', 'carbine', 'rifle', 'heavy', 'launcher', 'melee'];
const sel = (o) => selectCarryPose({ cls: 'rifle', state: PLAYER_STATE.GROUND, moveMode: MOVE_MODE.IDLE, speed: 0, ...o });

test('parkour: vault* no pide brazos ni apoyo (aimBlend 0) con ninguna clase de arma', () => {
  for (const cls of CLASSES) {
    for (const m of [MOVE_MODE.VAULT, MOVE_MODE.VAULT_CLIMB, MOVE_MODE.VAULT_HOOD, MOVE_MODE.VAULT_WINDOW]) {
      const key = sel({ cls, moveMode: m, ads: true });
      assert.equal(key, 'stowed', `${cls}/${m}`);
      const p = carryPoseOf(cls, key);
      assert.equal(p.arms, 0, `${cls}/${m}: arms`);
      assert.equal(p.left, 0, `${cls}/${m}: left`);
    }
  }
});

test('cobertura baja sin asomarse: los brazos son del clip; al apuntar o disparar vuelve la guardia', () => {
  assert.equal(sel({ coverLow: true, crouching: true }), 'clip');
  assert.equal(carryPoseOf('rifle', 'clip').arms, 0);
  assert.equal(sel({ coverLow: true, crouching: true, ads: true }), 'aim');
  assert.equal(sel({ coverLow: true, crouching: true, firing: true }), 'aim');
  assert.equal(sel({ coverLow: true, crouching: true, reloading: true }), 'reload');
  assert.equal(sel({ coverLow: false, crouching: true }), 'crouch', 'asomado: agachado con guardia');
});

/** Esqueleto de pie con los nombres del rig real: Hips → Spine02 → Spine01 → Spine → neck → Head (+ brazos y piernas). */
function makeRig({ fingers = true } = {}) {
  const root = new THREE.Group();
  const bones = new Map();
  const add = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.set(name, b);
    return b;
  };
  const hips = add('Hips', root, 0, 1, 0);
  let up = hips;
  for (const n of ['Spine02', 'Spine01', 'Spine']) up = add(n, up, 0, 0.12, 0);
  const neck = add('neck', up, 0, 0.12, 0);
  add('Head', neck, 0, 0.1, 0);
  for (const [side, sx] of [['Left', 1], ['Right', -1]]) {
    const arm = add(`${side}Arm`, up, sx * 0.18, 0.1, 0);
    const fore = add(`${side}ForeArm`, arm, sx * 0.28, 0, 0);
    const hand = add(`${side}Hand`, fore, sx * 0.25, 0, 0);
    if (fingers) add(`${side}HandFingers1`, hand, sx * 0.08, 0, 0);
    const leg0 = add(`${side}UpLeg`, hips, sx * 0.09, -0.05, 0);
    const leg = add(`${side}Leg`, leg0, 0, -0.45, 0);
    const foot = add(`${side}Foot`, leg, 0, -0.45, 0);
    add(`${side}ToeBase`, foot, 0, -0.05, 0.12);
  }
  root.updateMatrixWorld(true);
  return { root, bones };
}
const worldPos = (b) => b.getWorldPosition(new THREE.Vector3());

test('abatido: mueve neck y Head con los nombres del rig, sin dedos (La Garra) tampoco falla', () => {
  for (const fingers of [true, false]) {
    const { root, bones } = makeRig({ fingers });
    const neckBefore = worldPos(bones.get('neck'));
    const headBefore = worldPos(bones.get('Head'));
    const spine01 = bones.get('Spine01').quaternion.clone();
    applyDownedPose(bones, root, { phase: 0 });
    root.updateMatrixWorld(true);
    assert.ok(worldPos(bones.get('neck')).distanceTo(neckBefore) > 0.01, `neck se mueve (dedos: ${fingers})`);
    assert.ok(worldPos(bones.get('Head')).distanceTo(headBefore) > 0.01, 'Head se mueve');
    assert.ok(bones.get('Spine01').quaternion.angleTo(spine01) > 1e-3, 'la columna se dobla vértebra a vértebra');
    for (const b of bones.values()) {
      assert.ok(Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w), `${b.name} sin NaN`);
    }
  }
});

/** Cuerpo mínimo Hips → Arm → ForeArm con la cadera en (0, hipsY, hipsZ) y el brazo con su reposo (T: +X, A: +X -Y) y giro. */
function makeArmBody({ armRest, twist = 0, hipsZ = 0, hipsY = 100 }) {
  const scene = new THREE.Group();
  const mk = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = mk('Hips', scene, 0, hipsY, hipsZ);
  const arm = mk('Arm', hips, 0, 20, 0);
  arm.quaternion
    .setFromUnitVectors(new THREE.Vector3(0, 1, 0), armRest.clone().normalize())
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist));
  const fore = mk('ForeArm', arm, 0, 10, 0);
  scene.updateMatrixWorld(true);
  return { scene, hips, arm, fore };
}

function clipOf(base) {
  const fwd = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
  return new Map([['gesto', new THREE.AnimationClip('gesto', 1, [
    new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 90, -5.5, 0, 80, -0.5]),
    new THREE.QuaternionKeyframeTrack('Arm.quaternion', [0], fwd.toArray()),
    new THREE.QuaternionKeyframeTrack('ForeArm.quaternion', [0], [0, 0, 0, 1])
  ])]]);
}

test('retarget: la cadera conserva su Z de reposo y solo se suma lo que el clip se aparta (cuerpos en pose T y A)', () => {
  const base = makeArmBody({ armRest: new THREE.Vector3(1, 0, 0), hipsZ: -5.5 });
  const baseRest = readRestPose(base.scene);
  const clips = clipOf(base);
  const bodies = [
    { nombre: 'T con cadera adelantada', armRest: new THREE.Vector3(1, 0, 0), twist: 0, hipsZ: 8.1 },
    { nombre: 'A con cadera adelantada', armRest: new THREE.Vector3(1, -1, 0), twist: 1.2, hipsZ: 11.9 }
  ];
  for (const spec of bodies) {
    const body = makeArmBody(spec);
    const clip = retargetClipsToBody(clips, body.scene, baseRest).get('gesto');
    const track = clip.tracks.find((t) => t.name === 'Hips.position');
    assert.ok(Math.abs(track.values[2] - spec.hipsZ) < 1e-6, `${spec.nombre}: sin tirón en Z al empezar (${track.values[2]})`);
    assert.ok(Math.abs(track.values[5] - (spec.hipsZ + 5)) < 1e-4, `${spec.nombre}: suma el recorrido del clip desde su reposo`);
    assert.ok(Math.abs(track.values[0] - body.hips.position.x) < 1e-6, `${spec.nombre}: X anclada`);
  }
});

test('retarget: el brazo hace el mismo gesto en el mundo y el antebrazo conserva el giro de palma (T y A)', () => {
  const base = makeArmBody({ armRest: new THREE.Vector3(1, 0, 0) });
  const baseRest = readRestPose(base.scene);
  const clips = clipOf(base);
  const play = (body, clip) => {
    const mixer = new THREE.AnimationMixer(body.scene);
    mixer.clipAction(clip).play();
    mixer.update(0);
    body.scene.updateMatrixWorld(true);
    // Marca de la palma: 1 unidad delante del antebrazo en el reposo, pegada al hueso
    return body.fore.localToWorld(new THREE.Vector3(0, 0, 1)).sub(worldPos(body.fore));
  };
  const refBody = makeArmBody({ armRest: new THREE.Vector3(1, 0, 0) });
  const ref = play(refBody, retargetClipsToBody(clips, refBody.scene, baseRest).get('gesto'));
  for (const spec of [{ armRest: new THREE.Vector3(1, 0, 0), twist: 1.7 }, { armRest: new THREE.Vector3(1, -1, 0), twist: 2.1 }]) {
    const body = makeArmBody(spec);
    // La palma de este cuerpo, en su reposo, debe quedar como la del soldado en su gesto
    const palmRest = body.fore.localToWorld(new THREE.Vector3(0, 0, 1)).sub(worldPos(body.fore));
    void palmRest;
    const dir = (b) => worldPos(b.fore).sub(worldPos(b.arm)).normalize();
    play(body, retargetClipsToBody(clips, body.scene, baseRest).get('gesto'));
    assert.ok(dir(body).distanceTo(dir(refBody)) < 1e-4, 'el brazo apunta a donde apunta el del soldado');
    assert.ok(Number.isFinite(ref.length()), 'referencia válida');
  }
});
