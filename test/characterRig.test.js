// Esqueleto y pesos de los personajes de CocoraStrikeUnity (paisa, guerrillero) ajustados a su malla
// (tools/refit_character_rig.mjs): articulaciones dentro de sus extremidades, huesos orientados hacia su hijo y torso
// pesado a la columna, no a los muslos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { readRig } from '../tools/lib/characterRigFit.mjs';

const DIR = path.resolve('client/assets/models/characters');
const FILES = ['character_paisa.glb', 'character_guerrillero.glb'];
const CHILD = {
  LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', RightArm: 'RightForeArm', RightForeArm: 'RightHand',
  LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', Spine: 'neck', neck: 'Head'
};

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const rigs = new Map();
for (const f of FILES) rigs.set(f, readRig(await io.read(path.join(DIR, f))));

for (const f of FILES) {
  test(`${f}: codos, muñecas, rodillas y tobillos dentro de la malla`, () => {
    const { P, pos, L } = rigs.get(f);
    for (const bone of ['LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot']) {
      const j = P.get(bone);
      let near = 0;
      for (let i = 0; i < pos.length; i += 3) {
        if (Math.hypot(pos[i] - j.x, pos[i + 1] - j.y, pos[i + 2] - j.z) < 0.045 * L) near++;
      }
      assert.ok(near >= 6, `${bone}: solo ${near} vértices a menos de 4,5 % de la altura (articulación fuera del cuerpo)`);
    }
  });

  test(`${f}: cada hueso apunta a su hijo (los clips no necesitan corrección de giro)`, () => {
    const { P, Q } = rigs.get(f);
    for (const [bone, child] of Object.entries(CHILD)) {
      const y = new THREE.Vector3(0, 1, 0).applyQuaternion(Q.get(bone));
      const toChild = P.get(child).clone().sub(P.get(bone)).normalize();
      assert.ok(y.angleTo(toChild) < 0.02, `${bone}: +Y desviado ${(y.angleTo(toChild) * 57.3).toFixed(1)}°`);
    }
  });

  test(`${f}: enlace coherente y pesos normalizados; el torso sigue a la columna`, () => {
    const { joints, skin, prim, A } = rigs.get(f);
    const ibm = skin.getInverseBindMatrices();
    const bind = (i) => new THREE.Matrix4().fromArray(joints[i].getWorldMatrix()).multiply(new THREE.Matrix4().fromArray(ibm.getElement(i, [])));
    const b0 = bind(0);
    for (let i = 1; i < joints.length; i++) {
      const d = bind(i).elements.reduce((m, v, k) => Math.max(m, Math.abs(v - b0.elements[k])), 0);
      assert.ok(d < 1e-3 * Math.max(1, A.getMaxScaleOnAxis()), `${joints[i].getName()}: matriz de enlace incoherente`);
    }
    const J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
    const torso = new Set(['Hips', 'Spine02', 'Spine01', 'Spine'].map((n) => joints.findIndex((j) => j.getName() === n)));
    const j = [], w = [];
    let torsoVerts = 0;
    for (let i = 0; i < W.getCount(); i++) {
      W.getElement(i, w);
      J.getElement(i, j);
      const sum = w.reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - 1) < 0.01, `vértice ${i}: pesos suman ${sum}`);
      const k = w.indexOf(Math.max(...w));
      if (torso.has(j[k])) torsoVerts++;
    }
    assert.ok(torsoVerts / W.getCount() > 0.08, `torso con solo ${torsoVerts} vértices (quedaba pegado a los muslos)`);
  });
}
