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
