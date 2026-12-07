// test/vehicleView.test.js
// Vehículos en la escena del cliente: interpolación entre snapshots (el rumbo por el camino corto), ruedas que
// giran, el vehículo que conduce uno mismo sigue a la predicción y la carcasa se va a los 20 s.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVehicleView, interpolateVehicle, CARCASS_SEC } from '../client/js/world/vehicles.js';

const row = (overrides = {}) => ({ id: 'veh_1', type: 'hummer', x: 0, y: 20, z: 0, heading: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0, hp: 1500, occupants: '', flags: 9, ...overrides });

test('interpolación: rumbo por el camino corto (de 3.1 a −3.1 rad no da la vuelta)', () => {
  const out = {};
  interpolateVehicle(row({ heading: 3.1, x: 0 }), row({ heading: -3.1, x: 10 }), 0.5, out);
  assert.ok(Math.abs(Math.abs(out.heading) - Math.PI) < 0.01, `rumbo ${out.heading.toFixed(3)}`);
  assert.equal(out.x, 5);
  interpolateVehicle(row({ heading: 0.2 }), row({ heading: 0.6 }), 0.25, out);
  assert.ok(Math.abs(out.heading - 0.3) < 1e-9);
});

test('vista: crea el vehículo, lo mueve entre snapshots y gira las ruedas', () => {
  const scene = new THREE.Scene();
  const view = createVehicleView(scene);
  view.applySnapshot([row({ x: 0 })], 1000);
  view.applySnapshot([row({ x: 2, speed: 10 })], 1050);
  view.update(0.016, 1025);
  const e = view.get('veh_1');
  assert.ok(e, 'creado');
  assert.ok(Math.abs(e.root.position.x - 1) < 1e-6, `x ${e.root.position.x}`);
  const w0 = e.root.userData.parts.wheels[0].rotation.x;
  view.update(0.1, 1050);
  assert.notEqual(e.root.userData.parts.wheels[0].rotation.x, w0, 'las ruedas giran');
  assert.equal(view.nearest(1.5, 0, 3)?.id, 'veh_1');
  assert.equal(view.nearest(50, 0, 3), null);
});

test('vista: el vehículo que conduce uno mismo sigue a la predicción, no al snapshot', () => {
  const view = createVehicleView(new THREE.Scene());
  view.applySnapshot([row({ x: 0 })], 1000);
  view.setPredicted('veh_1', row({ x: 7, heading: 0.5 }));
  view.update(0.016, 1000);
  assert.equal(view.get('veh_1').root.position.x, 7);
  view.setPredicted('veh_1', null);
  view.update(0.016, 1000);
  assert.equal(view.get('veh_1').root.position.x, 0);
});

test('vista: la carcasa de un vehículo destruido desaparece a los 20 s', () => {
  const scene = new THREE.Scene();
  const view = createVehicleView(scene);
  view.applySnapshot([row({ flags: 4 | 8 })], 1000);
  view.update(1, 1000);
  assert.ok(view.get('veh_1').root.parent === scene || view.get('veh_1').root.parent, 'en escena');
  for (let i = 0; i < CARCASS_SEC + 1; i++) view.update(1, 1000);
  assert.equal(view.get('veh_1'), null, 'se fue');
  assert.equal(CARCASS_SEC, 20);
});

test('vista: un vehículo parado (solo en fotogramas clave) arranca desde donde estaba, no a medio camino', () => {
  const view = createVehicleView(new THREE.Scene());
  view.applySnapshot([row({ x: 0 })], 1000);
  view.applySnapshot([row({ x: 10, speed: 8 })], 4000);
  const s = view.sample('veh_1', 3940, {});
  assert.ok(s.x < 0.5, `x ${s.x.toFixed(2)} (antes interpolaba 3 s de golpe)`);
  const s2 = view.sample('veh_1', 4000, {});
  assert.equal(s2.x, 10);
  assert.equal(view.sample('veh_x', 4000, {}), null);
});

test('vista: los mandos siguen las teclas del conductor local y, en los demás, lo que hace el vehículo', () => {
  const view = createVehicleView(new THREE.Scene());
  // Moto ajena que acelera con su piloto: el puño del gas gira solo; la que rueda sin nadie, no
  view.applySnapshot([row({ id: 'm', type: 'moto', speed: 4, occupants: 'p1' }), row({ id: 'n', type: 'moto', speed: 4 })], 1000);
  view.applySnapshot([row({ id: 'm', type: 'moto', speed: 4.9, occupants: 'p1' }), row({ id: 'n', type: 'moto', speed: 4.9 })], 1100);
  for (let t = 1000; t <= 1100; t += 10) view.update(0.01, t);
  const m = view.get('m');
  assert.ok(m.controls.throttle > 0.3, `gas ${m.controls.throttle.toFixed(2)}`);
  assert.ok(m.root.userData.parts.controls.throttle.rotation.x < -0.1, 'el puño gira');
  assert.equal(view.get('n').controls.throttle, 0, 'sin piloto el puño no gira');
  assert.equal(m.root.userData.controls, m.controls, 'el modelo lleva sus mandos (el soldado los lee para los dedos)');
  // Hummer propio: sus teclas mandan (frenar con S yendo hacia delante); al dejar de conducir vuelven al snapshot
  view.applySnapshot([row({ speed: 8, steer: 0.3 })], 1000);
  view.setPredicted('veh_1', row({ speed: 8, steer: 0.3 }));
  for (let i = 0; i < 30; i++) {
    view.setDriverInput('veh_1', { moveX: 1, moveZ: -1, buttons: 0 });
    view.update(1 / 60, 1000);
  }
  const h = view.get('veh_1');
  assert.ok(h.controls.brake > 0.9, `freno ${h.controls.brake.toFixed(2)}`);
  assert.ok(Math.abs(h.root.userData.parts.steeringWheel.rotation.z - 0.9) < 1e-9, 'volante tres veces las ruedas');
  view.setPredicted(null, null);
  for (let i = 0; i < 60; i++) view.update(1 / 60, 1000);
  assert.ok(h.controls.brake < 0.05, 'sin teclas: del estado (parado = nada)');
});
