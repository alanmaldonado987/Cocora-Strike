// Dedos de los personajes (tools/lib/handRig.mjs): cada cuerpo trae nudillos, segunda falange y pulgar por mano, con
// enlace coherente y pesos solo en la mano; en el juego se cierran sobre el arma (client/js/player/handGrip.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { readRig } from '../tools/lib/characterRigFit.mjs';
import { addFingerBones, removeFingerBones, FINGER_SUFFIXES } from '../tools/lib/handRig.mjs';
import { GRIP_POSES, pickGripPoses, applyHandGrip } from '../client/js/player/handGrip.js';

const DIR = path.resolve('client/assets/models/characters');
const FILES = ['soldier.glb', 'soldier_selva.glb', 'soldier_oficial.glb', 'soldier_montana.glb', 'character_paisa.glb', 'character_guerrillero.glb', 'character_alan.glb', 'character_daniel.glb', 'character_luis.glb', 'character_bollo.glb', 'character_neblina.glb', 'character_cunado.glb', 'character_maga.glb', 'character_drifter.glb', 'character_pibe.glb', 'character_scout.glb', 'character_ejecutiva.glb', 'character_novia.glb', 'character_operadora.glb', 'character_juan.glb', 'character_andres.glb', 'character_eduard.glb', 'character_comando.glb'];
/** Cuerpos sin dedos a propósito: manos de tan pocos vértices que cerrarlas pliega la malla (mano rígida). */
const RIGID_HAND_FILES = ['character_garra.glb'];
const FINGERS = ['Left', 'Right'].flatMap((s) => Object.values(FINGER_SUFFIXES).map((x) => `${s}${x}`));

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const docs = new Map();
for (const f of FILES) docs.set(f, await io.read(path.join(DIR, f)));

for (const f of FILES) {
  test(`${f}: dedos y pulgar en las dos manos, colgando de la mano`, () => {
    const rig = readRig(docs.get(f));
    for (const name of FINGERS) assert.ok(rig.byName.has(name), `falta ${name}`);
    for (const side of ['Left', 'Right']) {
      assert.equal(rig.parent.get(`${side}HandFingers1`), `${side}Hand`);
      assert.equal(rig.parent.get(`${side}HandFingers2`), `${side}HandFingers1`);
      assert.equal(rig.parent.get(`${side}HandThumb1`), `${side}Hand`);
      // +Y de los nudillos sigue la mano hacia las puntas; la segunda falange va más allá
      const H = rig.P.get(`${side}Hand`), K = rig.P.get(`${side}HandFingers1`), M = rig.P.get(`${side}HandFingers2`);
      const y = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.Q.get(`${side}HandFingers1`));
      assert.ok(y.dot(K.clone().sub(H).normalize()) > 0.6, `${side}: nudillos mal orientados`);
      assert.ok(M.clone().sub(K).dot(y) > 0, `${side}: segunda falange detrás de los nudillos`);
    }
  });

  test(`${f}: enlace coherente; los dedos solo pesan en su mano`, () => {
    const rig = readRig(docs.get(f));
    const { joints, skin, prim, pos, P, L } = rig;
    const ibm = skin.getInverseBindMatrices();
    const bind = (i) => new THREE.Matrix4().fromArray(joints[i].getWorldMatrix()).multiply(new THREE.Matrix4().fromArray(ibm.getElement(i, [])));
    const b0 = bind(0);
    for (let i = 1; i < joints.length; i++) {
      const d = bind(i).elements.reduce((m, v, k) => Math.max(m, Math.abs(v - b0.elements[k])), 0);
      assert.ok(d < 1e-3 * Math.max(1, rig.A.getMaxScaleOnAxis()), `${joints[i].getName()}: matriz de enlace incoherente`);
    }
    const J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
    const fingerIdx = new Map(FINGERS.map((n) => [joints.findIndex((j) => j.getName() === n), n]));
    const counts = Object.fromEntries(FINGERS.map((n) => [n, 0]));
    const j = [], w = [];
    for (let i = 0; i < W.getCount(); i++) {
      W.getElement(i, w);
      J.getElement(i, j);
      const sum = w.reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - 1) < 0.01, `vértice ${i}: pesos suman ${sum}`);
      for (let k = 0; k < 4; k++) {
        const name = fingerIdx.get(j[k]);
        if (!name || w[k] < 0.5) continue;
        counts[name]++;
        const hand = P.get(name.startsWith('Left') ? 'LeftHand' : 'RightHand');
        const d = Math.hypot(pos[i * 3] - hand.x, pos[i * 3 + 1] - hand.y, pos[i * 3 + 2] - hand.z);
        assert.ok(d < 0.2 * L, `${name}: vértice ${i} a ${(d / L).toFixed(2)} L de la mano`);
      }
    }
    for (const [name, n] of Object.entries(counts)) assert.ok(n >= 3, `${name}: solo ${n} vértices`);
  });
}

test('quitar y volver a poner los dedos deja el mismo esqueleto', () => {
  const doc = docs.get('character_paisa.glb');
  const before = readRig(doc).joints.length;
  assert.ok(removeFingerBones(doc));
  assert.equal(readRig(doc).joints.length, before - FINGERS.length);
  assert.equal(addFingerBones(doc).skipped, false);
  assert.equal(readRig(doc).joints.length, before);
  assert.equal(addFingerBones(doc).skipped, true, 'no se duplican');
});

test('agarre: puño con arma blanca, empuñadura con armas de fuego, apoyo en el guardamanos', () => {
  const base = { weaponVisible: true, armed: true, leftOnForend: false, healing: false, deployed: null, holdingRound: false };
  assert.equal(pickGripPoses({ ...base, weapon: 'fists' }).right, 'fist');
  assert.equal(pickGripPoses({ ...base, weapon: 'assault_rifle', leftOnForend: true }).right, 'handle');
  assert.equal(pickGripPoses({ ...base, weapon: 'assault_rifle', leftOnForend: true }).left, 'forend');
  assert.equal(pickGripPoses({ ...base, weapon: 'throwable' }).right, 'cup');
  assert.equal(pickGripPoses({ ...base, weapon: 'pistol', weaponVisible: false }).right, 'relaxed');
  assert.deepEqual(pickGripPoses({ ...base, weapon: 'hmg_m2', deployed: 'tripod' }), { right: 'handle', left: 'forend' });
  assert.ok(GRIP_POSES.fist.f1 > GRIP_POSES.handle.f1 && GRIP_POSES.handle.f1 > GRIP_POSES.relaxed.f1);

  // Cerrar = girar sobre +X del hueso desde su reposo (el dedo, +Y, se va hacia la palma, +Z)
  const bone = () => {
    const b = new THREE.Bone();
    b.quaternion.setFromEuler(new THREE.Euler(0.2, 0.4, -0.1));
    return b;
  };
  const rig = { f1: bone(), f2: bone(), thumb: bone(), curl: { f1: 0, f2: 0, thumb: 0 } };
  rig.rest = [rig.f1.quaternion.clone(), rig.f2.quaternion.clone(), rig.thumb.quaternion.clone()];
  applyHandGrip(rig, GRIP_POSES.fist, 0);
  const finger = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.f1.quaternion);
  const palm = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.rest[0]);
  assert.ok(finger.dot(palm) > 0.9, 'el dedo cerrado apunta a la palma');
});

for (const f of RIGID_HAND_FILES) {
  test(`${f}: sin huesos de dedos (mano rígida) y con el esqueleto de 24 huesos`, async () => {
    const rig = readRig(await io.read(path.join(DIR, f)));
    for (const name of FINGERS) assert.ok(!rig.byName.has(name), `no debería tener ${name}`);
    for (const name of ['Hips', 'Head', 'LeftHand', 'RightHand']) assert.ok(rig.byName.has(name), `falta ${name}`);
  });
}

