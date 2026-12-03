// test/vehicleModels.test.js
// Modelos por código de los vehículos: miden lo de su tipo, las ruedas están donde dice la física y las copias
// comparten geometría.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVehicleModel, VEHICLE_MODEL_IDS } from '../client/js/world/vehicleModels.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';

test('modelos: uno por tipo y miden lo de su tipo (±10 %)', () => {
  assert.deepEqual([...VEHICLE_MODEL_IDS].sort(), Object.keys(VEHICLE_TYPES).sort());
  for (const id of VEHICLE_MODEL_IDS) {
    const t = VEHICLE_TYPES[id];
    const m = createVehicleModel(id);
    // El rotor no cuenta en las medidas del fuselaje (tiene su propio radio)
    for (const k of ['mainRotor', 'rotorBlur']) m.userData.parts[k]?.removeFromParent();
    m.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(m);
    const size = b.getSize(new THREE.Vector3());
    const near = (a, e) => Math.abs(a - e) <= e * 0.1;
    assert.ok(near(size.z, t.length), `${id}: largo ${size.z.toFixed(2)} de ${t.length}`);
    assert.ok(near(size.x, t.width), `${id}: ancho ${size.x.toFixed(2)} de ${t.width}`);
    assert.ok(near(size.y, t.height), `${id}: alto ${size.y.toFixed(2)} de ${t.height}`);
    assert.ok(Math.abs(b.min.y) < 0.03, `${id}: apoya en el suelo (${b.min.y.toFixed(3)})`);
  }
});

test('modelos: las ruedas están donde las pone la física y se pueden girar', () => {
  for (const id of VEHICLE_MODEL_IDS.filter((k) => !VEHICLE_TYPES[k].flight)) {
    const t = VEHICLE_TYPES[id];
    const m = createVehicleModel(id);
    m.updateMatrixWorld(true);
    const { wheels, steerPivots } = m.userData.parts;
    assert.equal(wheels.length, t.wheels.length, id);
    const v = new THREE.Vector3();
    for (const w of t.wheels) {
      const hit = wheels.find((o) => {
        o.getWorldPosition(v);
        return Math.abs(v.x - w.x) < 0.05 && Math.abs(v.z - w.z) < 0.05 && Math.abs(v.y - w.r) < 0.05;
      });
      assert.ok(hit, `${id}: rueda en (${w.x}, ${w.z})`);
    }
    assert.ok(steerPivots.length >= 1, `${id}: algo que gira con la dirección`);
  }
});

test('modelos: dos copias comparten geometría y materiales', () => {
  const a = createVehicleModel('hummer');
  const b = createVehicleModel('hummer');
  const ga = new Set();
  a.traverse((o) => o.isMesh && ga.add(o.geometry));
  let shared = 0;
  let total = 0;
  b.traverse((o) => {
    if (!o.isMesh) return;
    total++;
    if (ga.has(o.geometry)) shared++;
  });
  assert.ok(total > 5 && shared === total, `${shared} de ${total} mallas comparten geometría`);
});

test('modelos: puntos de agarre del conductor (volante del Hummer y manubrios) a cada lado', async () => {
  for (const type of VEHICLE_MODEL_IDS) {
    const m = createVehicleModel(type);
    const { grips, steeringWheel } = m.userData.parts;
    assert.ok(grips.left && grips.right, `${type}: agarres`);
    m.updateMatrixWorld(true);
    const l = grips.left.getWorldPosition(new THREE.Vector3());
    const r = grips.right.getWorldPosition(new THREE.Vector3());
    assert.ok(l.x > r.x, `${type}: +X es la izquierda del conductor`);
    assert.ok(l.y > 0.8 && l.y < 1.6, `${type}: altura de las manos ${l.y.toFixed(2)}`);
    assert.equal(Boolean(steeringWheel), type === 'hummer', `${type}: volante`);
  }
});

test('modelos: el AH-6 trae rotores (del radio del tipo), agarres del piloto y bancas', () => {
  const m = createVehicleModel('helicopter');
  const { mainRotor, tailRotor, rotorBlur, grips } = m.userData.parts;
  assert.ok(mainRotor && tailRotor && rotorBlur, 'rotor principal, de cola y disco');
  assert.ok(grips.left && grips.right, 'colectivo y cíclico');
  assert.ok(m.getObjectByName('bench_L') && m.getObjectByName('bench_R'), 'bancas');
  m.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(mainRotor);
  const r = VEHICLE_TYPES.helicopter.flight.rotorRadius;
  assert.ok(Math.abs(b.getSize(new THREE.Vector3()).x / 2 - r) < r * 0.1, `radio del rotor ${(b.getSize(new THREE.Vector3()).x / 2).toFixed(2)} de ${r}`);
  assert.ok(Math.abs(b.getCenter(new THREE.Vector3()).y - VEHICLE_TYPES.helicopter.flight.rotorY) < 0.25, 'a la altura del rotor');
});

test('vista: el rotor gira con su régimen (byte del snapshot)', async () => {
  const { createVehicleView } = await import('../client/js/world/vehicles.js');
  const view = createVehicleView(new THREE.Scene());
  const row = { id: 'veh_9', type: 'helicopter', x: 0, y: 20, z: 0, heading: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0, hp: 1200, occupants: 'a', flags: 9, rotor: 250 };
  view.applySnapshot([row], 1000);
  view.update(0.016, 1000);
  const rot = view.get('veh_9').root.userData.parts.mainRotor;
  const a0 = rot.rotation.y;
  view.update(0.05, 1000);
  assert.ok(Math.abs(rot.rotation.y - a0) > 0.5, 'gira rápido a régimen');
  assert.equal(view.get('veh_9').root.userData.parts.rotorBlur.visible, true);
  view.applySnapshot([{ ...row, rotor: 0 }], 1050);
  view.update(0.05, 1050);
  const a1 = rot.rotation.y;
  view.update(0.05, 1050);
  assert.equal(rot.rotation.y, a1, 'parado no gira');
  assert.equal(view.get('veh_9').root.userData.parts.rotorBlur.visible, false);
});
