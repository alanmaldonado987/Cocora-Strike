// Recorte por instancia (world/visibility.js): la vegetación se recalcula con giros de 4° y un margen que los cubre; las
// puertas, con giros de 1.2° como antes
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { visibilityMethods, FOLIAGE_CULL_MARGIN } from '../client/js/world/visibility.js';

function setup() {
  const calls = { foliage: [], doors: 0 };
  const culler = { cull: (f, eye, keep, margin) => calls.foliage.push(margin) };
  const mesh = { visible: true, castShadow: false, userData: { culler } };
  const w = Object.assign(Object.create(null), visibilityMethods);
  w.foliageTiles = [{ hi: mesh, lo: null }];
  w.doorBatcher = { cullFrustum: () => calls.doors++ };
  const cam = new THREE.PerspectiveCamera(72, 16 / 9, 0.1, 1000);
  cam.position.set(0, 2, 0);
  return { w, cam, calls };
}
const turn = (cam, deg) => { cam.rotation.y += THREE.MathUtils.degToRad(deg); cam.updateMatrixWorld(); };

test('giro de 2°: solo las puertas; giro acumulado de más de 4°: también la vegetación, con su margen', () => {
  const { w, cam, calls } = setup();
  w.updateInstanceCulling(cam);
  assert.deepEqual(calls, { foliage: [FOLIAGE_CULL_MARGIN], doors: 1 }, 'la primera vez, todo');
  turn(cam, 2);
  w.updateInstanceCulling(cam);
  assert.equal(calls.foliage.length, 1, 'la vegetación espera');
  assert.equal(calls.doors, 2, 'las puertas no');
  turn(cam, 2.5);
  w.updateInstanceCulling(cam);
  assert.equal(calls.foliage.length, 2, '4.5° desde el último recorte de la vegetación');
  // Quieto: nada
  w.updateInstanceCulling(cam);
  assert.equal(calls.foliage.length, 2);
  // Un bloque cambió de visibilidad: todo de nuevo
  w.markInstanceCullingDirty();
  w.updateInstanceCulling(cam);
  assert.equal(calls.foliage.length, 3);
  assert.ok(FOLIAGE_CULL_MARGIN >= Math.sin(THREE.MathUtils.degToRad(4)), 'el margen cubre el giro');
});
