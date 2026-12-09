// Apoyo de la mano izquierda medido en la geometría (client/js/player/weaponAnchors.js): además del punto, hasta dónde
// puede retroceder por la panza plana del guardamanos sin caer en el cargador (lo usa la tercera persona, soldierAvatar,
// cuando el brazo estirado no llega al punto).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { measureWeapon } from '../client/js/player/weaponAnchors.js';

function gun() {
  const g = new THREE.Group();
  const add = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial()); m.position.set(x, y, z); g.add(m); };
  add(0.05, 0.07, 0.32, 0, 0.0, 0.05); // cajón z [-0.11, 0.21], panza -0.035
  add(0.03, 0.14, 0.08, 0, -0.1, 0.15); // cargador z [0.11, 0.19], hasta -0.17
  add(0.045, 0.05, 0.3, 0, 0.005, 0.36); // guardamanos z [0.21, 0.51], panza -0.02
  add(0.015, 0.015, 0.16, 0, 0.01, 0.58); // cañón hasta 0.66
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.01, 0.66);
  g.add(tip);
  g.userData.muzzleTip = tip;
  return g;
}

test('measureWeapon: apoyo bajo el guardamanos y tramo de retroceso sin el cargador', () => {
  const a = measureWeapon(gun(), 'assault_rifle');
  assert.ok(a.support.z > 0.21 && a.support.z < 0.51, `apoyo z ${a.support.z}`);
  assert.ok(a.supportBackZ <= a.support.z, `retroceso ${a.supportBackZ}`);
  assert.ok(a.supportBackZ >= 0.22, `media palma delante del cargador: ${a.supportBackZ}`);
  assert.ok(a.supportBackZ < 0.26, `llega hasta el principio del guardamanos: ${a.supportBackZ}`);
  // La panza en todo el tramo es la del guardamanos
  for (let z = a.supportBackZ; z <= a.support.z; z += 0.01) assert.ok(Math.abs(a.botAt(z) + 0.02) < 0.004, `panza en ${z}: ${a.botAt(z)}`);
});

test('measureWeapon: mide también un arma en otra capa (avatar visto desde sus ojos, spectator.js)', () => {
  const g = gun();
  g.traverse((o) => o.layers.set(5));
  const a = measureWeapon(g, 'assault_rifle');
  assert.equal(a.support.style, 'under');
  assert.ok(Number.isFinite(a.botAt(a.support.z)), `panza en el apoyo: ${a.botAt(a.support.z)}`);
  assert.ok(Math.abs(a.botAt(a.support.z) + 0.02) < 0.004, `la del guardamanos: ${a.botAt(a.support.z)}`);
  assert.equal(a.bot.length, Math.ceil((a.frontZ - a.rearZ) / a.step));
});

test('measureWeapon: en la escopeta el apoyo no retrocede de la bomba al tubo del cargador ni al cajón', () => {
  const g = new THREE.Group();
  const add = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial()); m.position.set(x, y, z); g.add(m); };
  add(0.05, 0.1, 0.3, 0, 0.01, 0.05); // cajón z [-0.1, 0.2], panza -0.04
  add(0.025, 0.025, 0.42, 0, -0.0175, 0.41); // tubo del cargador z [0.2, 0.62], panza -0.03
  add(0.045, 0.045, 0.2, 0, -0.0195, 0.4); // bomba z [0.3, 0.5], panza -0.042
  add(0.02, 0.02, 0.66, 0, 0.02, 0.33); // cañón
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.02, 0.66);
  g.add(tip);
  g.userData.muzzleTip = tip;
  const a = measureWeapon(g, 'shotgun');
  assert.ok(a.support.z > 0.3 && a.support.z < 0.5, `apoyo en la bomba: ${a.support.z}`);
  assert.ok(a.supportBackZ >= 0.3 && a.supportBackZ <= 0.34, `retrocede solo hasta el final de la bomba: ${a.supportBackZ}`);
  for (let z = a.supportBackZ; z <= a.support.z; z += 0.01) assert.ok(Math.abs(a.botAt(z) + 0.042) < 0.003, `panza de la bomba en ${z}: ${a.botAt(z)}`);
});
