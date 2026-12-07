// test/tpHeal.test.js
// Curarse en tercera persona (client/js/player/tpHeal.js, tarea 20) sobre un esqueleto de prueba con los huesos del
// soldado: el arma se guarda pasada la fase de guardarla, las manos van con IK (la derecha da las vueltas junto al
// antebrazo izquierdo), la venda queda puesta solo si se terminó y la muerte la quita; cancelar no deja nada.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTpHeal } from '../client/js/player/tpHeal.js';
import { measureFistGrip } from '../client/js/player/handGrip.js';
import { HEAL_PHASES, HEAL_EXIT_S } from '../client/js/player/healTimeline.js';

/** Soldado de prueba (m, mira a +Z): hombros, brazos colgando, manos con su primer hueso de dedos y pulgar. */
function makeSoldier() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const bones = new Map();
  const bone = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    (parent || body).add(b);
    bones.set(name, b);
    return b;
  };
  const spine = bone('Spine02', null, 0, 1.4, 0);
  for (const [side, s] of [['Left', 1], ['Right', -1]]) {
    const arm = bone(`${side}Arm`, spine, 0.19 * s, 0, 0);
    const fore = bone(`${side}ForeArm`, arm, 0, -0.28, 0);
    const hand = bone(`${side}Hand`, fore, 0, -0.26, 0);
    bone(`${side}HandFingers1`, hand, 0, -0.08, 0.01).quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    bone(`${side}HandThumb1`, hand, 0.03 * s, -0.04, 0.03);
  }
  // Antebrazo izquierdo con piel: un cilindro de 4 cm de radio a lo largo del hueso
  const pos = [];
  const si = [];
  const sw = [];
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j < 16; j++) {
      const a = (j / 16) * Math.PI * 2;
      pos.push(0.19 + 0.04 * Math.cos(a), 1.4 - 0.28 - (i / 10) * 0.26, 0.04 * Math.sin(a));
      si.push(2, 0, 0, 0);
      sw.push(1, 0, 0, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  const skin = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
  body.add(skin);
  root.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton([bones.get('Spine02'), bones.get('LeftArm'), bones.get('LeftForeArm'), bones.get('LeftHand')]));
  const fistR = measureFistGrip(bones.get('RightHand'), bones, 'Right');
  const fistL = measureFistGrip(bones.get('LeftHand'), bones, 'Left');
  return { root, body, bones, fistR, fistL };
}

const DUR = 2;
const grips = { right: 'relaxed', left: 'relaxed' };
const run = (heal, sec, healing) => {
  let out = null;
  for (let i = 0; i < Math.round(sec * 60); i++) {
    heal.step(1 / 60, healing, false, DUR);
    out = heal.apply(false, grips);
  }
  return out;
};

test('tercera persona, venda: guarda el arma, la derecha da las vueltas junto al antebrazo y la venda queda puesta', () => {
  const s = makeSoldier();
  const heal = createTpHeal(s);
  heal.setItem('bandage');
  assert.equal(heal.busy(), false);
  run(heal, 0.05, true);
  assert.equal(heal.hidesWeapon(), false, 'aún con el arma (guardándola)');
  run(heal, 0.2, true);
  assert.equal(heal.hidesWeapon(), true);
  assert.equal(heal.busy(), true);
  // En las vueltas: el rollo cerca de la venda del antebrazo izquierdo
  const wrap = HEAL_PHASES.bandage.find((p) => p.name === 'wrap');
  const g = run(heal, (wrap.from + 0.25) * DUR - 0.25, true);
  assert.equal(g.right, 'cup');
  const roll = s.root.getObjectByName('heal_roll');
  assert.ok(roll.visible);
  const r = roll.getWorldPosition(new THREE.Vector3());
  const e = s.bones.get('LeftForeArm').getWorldPosition(new THREE.Vector3());
  const w = s.bones.get('LeftHand').getWorldPosition(new THREE.Vector3());
  const ax = w.clone().sub(e).normalize();
  const rel = r.clone().sub(e);
  const d = rel.addScaledVector(ax, -rel.dot(ax)).length();
  assert.ok(d < 0.12, `rollo junto al antebrazo (${d.toFixed(3)} m del eje)`);
  // Izquierda delante del pecho (no colgando)
  assert.ok(w.z > 0.15, `antebrazo izquierdo delante (${w.z.toFixed(2)})`);
  run(heal, DUR, true); // hasta el final
  run(heal, 0.1, false);
  assert.equal(heal.busy(), false);
  assert.equal(heal.hidesWeapon(), false);
  assert.equal(heal.apply(false, grips), null, 'sin curarse no toca los brazos');
  const wm = s.root.getObjectByName('heal_wrap');
  assert.equal(wm.userData.amount, 1, 'venda puesta');
  assert.equal(roll.visible, false);
  heal.step(1 / 60, false, true, DUR);
  assert.equal(wm.userData.amount, 0, 'muerto: sin venda');
});

test('tercera persona, cancelar: salida corta, sin objetos ni venda a medias; botiquín con estuche e inyector', () => {
  const s = makeSoldier();
  const heal = createTpHeal(s);
  heal.setItem('medkit');
  const ph = HEAL_PHASES.medkit.find((p) => p.name === 'inject');
  run(heal, (ph.from + 0.1) * DUR, true);
  assert.ok(s.root.getObjectByName('heal_medkit').visible);
  assert.ok(s.root.getObjectByName('heal_injector').visible);
  run(heal, 1 / 60, false);
  assert.equal(heal.hidesWeapon(), true, 'bajando las manos');
  run(heal, HEAL_EXIT_S + 0.05, false);
  assert.equal(heal.busy(), false);
  for (const n of ['heal_medkit', 'heal_injector', 'heal_roll', 'heal_tail']) assert.equal(s.root.getObjectByName(n).visible, false, n);
  assert.equal(s.root.getObjectByName('heal_wrap').userData.amount, 0);
});

test('tercera persona, cancelar la venda a medias: al acabar la salida no queda venda', () => {
  const s = makeSoldier();
  const heal = createTpHeal(s);
  heal.setItem('bandage');
  run(heal, 1.1, true);
  const wm = s.root.getObjectByName('heal_wrap');
  assert.ok(wm.userData.amount > 0.2 && wm.userData.amount < 1, 'a medias');
  run(heal, HEAL_EXIT_S + 0.05, false);
  assert.equal(heal.busy(), false);
  assert.equal(wm.userData.amount, 0, 'sin venda a medias');
  assert.equal(s.root.getObjectByName('heal_tape_end').visible, false);
});
