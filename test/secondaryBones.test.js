// Huesos colgantes de falda (secondaryBones.js): quedan atrás con el movimiento, vuelven al reposo y respetan el tope de giro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSpringBones, SPRING_BONE_RE } from '../client/js/player/secondaryBones.js';

function rig() {
  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  const skirt = new THREE.Bone();
  skirt.name = 'Skirt_0';
  hips.add(skirt);
  root.add(hips);
  root.updateMatrixWorld(true);
  const bones = new Map([['Hips', hips], ['Skirt_0', skirt]]);
  return { root, hips, skirt, bones };
}
const swing = (skirt) => 2 * Math.acos(Math.min(1, Math.abs(skirt.quaternion.w)));

test('secondaryBones: sin huesos Skirt_ no hay nada que simular', () => {
  const r = rig();
  assert.equal(createSpringBones(new Map([['Hips', r.hips]])), null);
  assert.ok(SPRING_BONE_RE.test('Skirt_7') && !SPRING_BONE_RE.test('Skirt'));
});

test('secondaryBones: quieto se queda en reposo; al moverse el cuerpo la punta se queda atrás y luego vuelve', () => {
  const r = rig();
  const sb = createSpringBones(r.bones);
  for (let i = 0; i < 30; i++) sb.step(1 / 60);
  assert.ok(swing(r.skirt) < 0.15, `quieto: ${swing(r.skirt)}`); // la gravedad la inclina un poco
  let max = 0;
  for (let i = 0; i < 40; i++) {
    r.hips.position.x += 0.08; // el cuerpo corre a 4,8 m/s
    r.root.updateMatrixWorld(true);
    sb.step(1 / 60);
    max = Math.max(max, swing(r.skirt));
  }
  assert.ok(max > 0.1, `se queda atrás: ${max}`);
  for (let i = 0; i < 240; i++) sb.step(1 / 60);
  assert.ok(swing(r.skirt) < 0.15, `vuelve: ${swing(r.skirt)}`);
});

test('secondaryBones: el giro no pasa del tope aunque el cuerpo salga disparado', () => {
  const r = rig();
  const sb = createSpringBones(r.bones, { maxDeg: 20 });
  sb.step(1 / 60);
  for (let i = 0; i < 20; i++) {
    r.hips.position.x += 2;
    r.root.updateMatrixWorld(true);
    sb.step(1 / 30);
    assert.ok(swing(r.skirt) <= (20 * Math.PI) / 180 + 1e-3, `giro ${swing(r.skirt)}`);
  }
});
