// test/tpInteract.test.js
// Gesto de la tecla E en tercera persona (client/js/player/tpInteract.js): la mano izquierda sube con suavidad hacia
// la puerta o el objeto y vuelve; bailando no se aplica (capa 'interact' de emoteLayers.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { TP_INTERACT, tpInteractWeight, createTpInteract } = await import('../client/js/player/tpInteract.js');
const { emoteAllowsLayer, EMOTE_SUPPRESSED_LAYERS } = await import('../client/js/player/emoteLayers.js');

/** Brazo izquierdo de prueba: hombro a 1.4 m y 0.2 a la izquierda (+X), colgando (brazo 0.3 m, antebrazo 0.28 m). */
function fakeBody() {
  const root = new THREE.Group();
  const upper = new THREE.Bone();
  upper.position.set(0.2, 1.4, 0);
  const lower = new THREE.Bone();
  lower.position.set(0, -0.3, 0.02);
  const hand = new THREE.Bone();
  hand.position.set(0, -0.28, 0);
  root.add(upper);
  upper.add(lower);
  lower.add(hand);
  root.updateMatrixWorld(true);
  const bones = new Map([['LeftArm', upper], ['LeftForeArm', lower], ['LeftHand', hand]]);
  const rest = [upper.quaternion.clone(), lower.quaternion.clone()];
  const reset = () => {
    upper.quaternion.copy(rest[0]);
    lower.quaternion.copy(rest[1]);
    root.updateMatrixWorld(true);
  };
  return { root, bones, hand, reset };
}

test('peso: sube y baja con suavidad, 0 fuera del gesto y sin saltos', () => {
  for (const kind of Object.keys(TP_INTERACT)) {
    const d = TP_INTERACT[kind].dur;
    assert.equal(tpInteractWeight(kind, -0.1), 0);
    assert.equal(tpInteractWeight(kind, d), 0);
    assert.ok(tpInteractWeight(kind, d / 2) > 0.99, `${kind} a mitad`);
    let prev = 0;
    for (let t = 0; t < d; t += 1 / 60) {
      const w = tpInteractWeight(kind, t);
      assert.ok(Math.abs(w - prev) < 0.13, `${kind} t=${t.toFixed(2)}`);
      prev = w;
    }
  }
  assert.equal(tpInteractWeight('nada', 0.2), 0);
});

test('la mano izquierda va hacia delante del cuerpo y vuelve; bailando no', () => {
  const b = fakeBody();
  const it = createTpInteract({ root: b.root, bones: b.bones, leftHand: b.hand });
  it.play('door');
  const p = new THREE.Vector3();
  let maxZ = -Infinity;
  for (let t = 0; t < TP_INTERACT.door.dur + 0.1; t += 1 / 60) {
    b.reset();
    it.step(1 / 60);
    it.apply(true);
    maxZ = Math.max(maxZ, b.hand.getWorldPosition(p).z);
  }
  assert.ok(maxZ > 0.35, `la mano se adelanta (${maxZ.toFixed(2)} m)`);
  b.reset();
  assert.equal(it.weight(), 0, 'acabado');
  assert.equal(it.apply(true), 0);
  // Bailando (emoteLayers): la capa no se aplica
  assert.ok(EMOTE_SUPPRESSED_LAYERS.includes('interact'));
  assert.equal(emoteAllowsLayer('interact', true), false);
  it.play('loot');
  for (let i = 0; i < 20; i++) it.step(1 / 60);
  b.reset();
  const z0 = b.hand.getWorldPosition(p).z;
  assert.equal(it.apply(emoteAllowsLayer('interact', true)), 0);
  assert.equal(b.hand.getWorldPosition(p).z, z0, 'bailando la mano no se mueve');
  it.cancel();
  assert.equal(it.weight(), 0);
});

// ---------------------------------------------------------------- ronda 2

const { TP_STANCE, TP_INTERACT_MAX_SPEED } = await import('../client/js/player/tpInteract.js');
const { CONTROLLER_GRIPS } = await import('../client/js/player/interactProps.js');

/** Cuerpo de prueba con los dos brazos (el derecho a −X). */
function fakeBody2() {
  const b = fakeBody();
  const upper = new THREE.Bone();
  upper.position.set(-0.2, 1.4, 0);
  const lower = new THREE.Bone();
  lower.position.set(0, -0.3, 0.02);
  const hand = new THREE.Bone();
  hand.position.set(0, -0.28, 0);
  b.root.add(upper);
  upper.add(lower);
  lower.add(hand);
  b.bones.set('RightArm', upper).set('RightForeArm', lower).set('RightHand', hand);
  b.right = hand;
  const rest = [upper.quaternion.clone(), lower.quaternion.clone()];
  const reset0 = b.reset;
  b.reset = () => {
    upper.quaternion.copy(rest[0]);
    lower.quaternion.copy(rest[1]);
    reset0();
  };
  return b;
}

test('postura: agachado la mano va más baja; cuerpo a tierra o corriendo, nada', () => {
  const b = fakeBody();
  const it = createTpInteract({ root: b.root, bones: b.bones, leftHand: b.hand });
  const p = new THREE.Vector3();
  const reachY = (stance, speed = 0) => {
    it.play('door');
    for (let i = 0; i < 20; i++) it.step(1 / 60);
    b.reset();
    const w = it.apply(true, stance, speed);
    const y = b.hand.getWorldPosition(p).y;
    it.cancel();
    return { w, y };
  };
  const stand = reachY(TP_STANCE.stand);
  const crouch = reachY(TP_STANCE.crouch);
  assert.ok(stand.w > 0.9 && crouch.w > 0.9);
  assert.ok(crouch.y < stand.y - 0.1, `agachado más baja (${crouch.y.toFixed(2)} < ${stand.y.toFixed(2)})`);
  assert.equal(reachY(TP_STANCE.prone).w, 0, 'cuerpo a tierra');
  assert.equal(reachY(TP_STANCE.stand, TP_INTERACT_MAX_SPEED + 1).w, 0, 'corriendo');
});

test('enderezar a empujones: cada aviso mantiene la mano arriba (no vuelve a subir desde cero)', () => {
  const b = fakeBody();
  const it = createTpInteract({ root: b.root, bones: b.bones, leftHand: b.hand });
  it.play('flip');
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 15; i++) it.step(1 / 60);
    if (k > 0) assert.ok(it.weight() > 0.95, `sigue arriba (${it.weight().toFixed(2)})`);
    it.play('flip');
  }
});

test('dron: el mando delante del pecho con las dos manos en sus empuñaduras; al dejarlo, se va', () => {
  const b = fakeBody2();
  const it = createTpInteract({ root: b.root, bones: b.bones, leftHand: b.hand, rightHand: b.right });
  it.setDrone(true);
  for (let i = 0; i < 60; i++) it.step(1 / 60);
  b.reset();
  it.apply(true);
  assert.ok(it.dronePiloting());
  const ctrl = b.root.getObjectByName('fp_drone_controller');
  assert.ok(ctrl?.visible, 'mando a la vista');
  for (const [hand, g] of [[b.hand, CONTROLLER_GRIPS.L], [b.right, CONTROLLER_GRIPS.R]]) {
    const grip = ctrl.localToWorld(new THREE.Vector3(g[0], g[1] - 0.02, g[2] + 0.01));
    const d = hand.getWorldPosition(new THREE.Vector3()).distanceTo(grip);
    assert.ok(d < 0.05, `mano en su empuñadura (${d.toFixed(3)} m)`);
  }
  assert.equal(it.apply(true), 0, 'con el mando no hay gesto de la tecla E');
  it.setDrone(false);
  for (let i = 0; i < 60; i++) it.step(1 / 60);
  b.reset();
  it.apply(true);
  assert.equal(ctrl.visible, false);
  assert.equal(it.dronePiloting(), false);
  it.dispose();
  assert.equal(ctrl.parent, null);
});

test('dron: cuerpo a tierra no lo sostiene (ni guarda el arma); al morir o cortarse, fuera el mando', () => {
  const b = fakeBody2();
  const it = createTpInteract({ root: b.root, bones: b.bones, leftHand: b.hand, rightHand: b.right });
  it.setDrone(true);
  for (let i = 0; i < 60; i++) it.step(1 / 60);
  b.reset();
  it.apply(true, TP_STANCE.prone);
  assert.equal(it.dronePiloting(), false, 'tumbado: el arma no se guarda');
  b.reset();
  it.apply(true);
  assert.ok(it.dronePiloting());
  // Muerte (soldierAvatar: cancel cada fotograma muerto)
  it.cancel();
  it.step(1 / 60);
  b.reset();
  it.apply(true);
  assert.equal(it.dronePiloting(), false);
  assert.equal(b.root.getObjectByName('fp_drone_controller').visible, false, 'el cuerpo caído no lo sostiene');
  it.dispose();
});

test('dron: el mando delante del cuerpo y centrado, cada mano en la empuñadura de su lado (sin cruzar los brazos)', () => {
  const b = fakeBody2();
  const it = createTpInteract({ root: b.root, bones: b.bones, leftHand: b.hand, rightHand: b.right });
  it.setDrone(true);
  for (let i = 0; i < 60; i++) it.step(1 / 60);
  b.reset();
  it.apply(true);
  const ctrl = b.root.getObjectByName('fp_drone_controller');
  const c = ctrl.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.abs(c.x) < 0.02 && c.z > 0.2 && c.y > 0.9 && c.y < 1.2, 'centrado, delante, entre la cintura y el pecho');
  const l = b.hand.getWorldPosition(new THREE.Vector3());
  const r = b.right.getWorldPosition(new THREE.Vector3());
  assert.ok(l.x > 0 && r.x < 0, `la izquierda a su lado (+X) y la derecha al suyo (${l.x.toFixed(2)}, ${r.x.toFixed(2)})`);
  // La pantalla mira a la cara: su +Y del mando sube y va hacia el cuerpo (−Z)
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(ctrl.getWorldQuaternion(new THREE.Quaternion()));
  assert.ok(up.y > 0.5 && up.z < -0.3, 'inclinado hacia quien lo sostiene');
  it.dispose();
});
