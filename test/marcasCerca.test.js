// test/marcasCerca.test.js
// Marcas de bala en las cercas: el cruce del tiro con la cerca dibujada (client/js/world/fenceCrossing.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { InstanceCuller } from '../client/js/world/instanceCulling.js';
import { createFenceCrossing, findFenceCrossing } from '../client/js/world/fenceCrossing.js';
import { createExternalFencePrototypeGeo } from '../client/js/models/cocoraModels.js';

/** Un bloque de vegetación con cercas en las posiciones dadas, como los arma foliage.js. */
function fenceTile(geo, fences) {
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), fences.length);
  const m = new THREE.Matrix4();
  fences.forEach((f, i) => {
    m.compose(new THREE.Vector3(f.x, f.y, f.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, f.rotY, 0)), new THREE.Vector3(1, 1, 1));
    mesh.setMatrixAt(i, m);
  });
  mesh.userData.culler = new InstanceCuller(mesh);
  return { hi: mesh };
}

const geo = createExternalFencePrototypeGeo();
// Travesaño de arriba: y = 0,86 (11 cm de alto), entre z = 0,045 y 0,115; va de x = -0,02 a 1,7
const RAIL_Y = 0.86;

test('un tiro de frente al travesaño entra por una cara y sale por la de atrás', () => {
  const tiles = [fenceTile(geo, [{ x: 10, y: 5, z: 20, rotY: 0 }])];
  const out = createFenceCrossing();
  const origin = { x: 10.8, y: 5 + RAIL_Y, z: 14 };
  assert.equal(findFenceCrossing(tiles, geo, origin, { x: 0, y: 0, z: 1 }, 0, 12, out), true);
  assert.equal(out.hasExit, true);
  assert.ok(Math.abs(out.entry.z - 20.045) < 0.02, `entrada en z ${out.entry.z}`);
  assert.ok(Math.abs(out.exit.z - 20.115) < 0.02, `salida en z ${out.exit.z}`);
  // La marca de entrada mira al tirador y la de salida hacia donde sigue la bala
  assert.ok(out.entryNormal.z < -0.95);
  assert.ok(out.exitNormal.z > 0.95);
});

test('entre los dos travesaños no hay tabla: sin marca', () => {
  const tiles = [fenceTile(geo, [{ x: 10, y: 5, z: 20, rotY: 0 }])];
  const out = createFenceCrossing();
  const origin = { x: 10.8, y: 5 + 0.67, z: 14 };
  assert.equal(findFenceCrossing(tiles, geo, origin, { x: 0, y: 0, z: 1 }, 0, 12, out), false);
});

test('la cerca girada se cruza donde está dibujada, no en su caja recta', () => {
  const rotY = Math.PI / 4;
  const tiles = [fenceTile(geo, [{ x: 0, y: 0, z: 0, rotY }])];
  const out = createFenceCrossing();
  // Punto del travesaño a 0,8 m del centro a lo largo de la cerca, y tiro perpendicular a ella
  const along = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
  const across = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
  const origin = along.clone().multiplyScalar(0.8).addScaledVector(across, -5).setY(RAIL_Y);
  assert.equal(findFenceCrossing(tiles, geo, origin, across, 0, 10, out), true);
  assert.ok(Math.abs(out.entry.distanceTo(origin) - 5.045) < 0.02);
  assert.ok(out.entryNormal.dot(across) < -0.95);
  assert.ok(out.exitNormal.dot(across) > 0.95);
});

test('el pilar de piedra de la punta no lleva marca de madera', () => {
  const tiles = [fenceTile(geo, [{ x: 0, y: 0, z: 0, rotY: 0 }])];
  const out = createFenceCrossing();
  assert.equal(findFenceCrossing(tiles, geo, { x: 1.72, y: 0.3, z: -5 }, { x: 0, y: 0, z: 1 }, 0, 10, out), false);
});

test('si la bala no llega al otro lado, hay entrada pero no salida', () => {
  const tiles = [fenceTile(geo, [{ x: 0, y: 0, z: 0, rotY: 0 }])];
  const out = createFenceCrossing();
  assert.equal(findFenceCrossing(tiles, geo, { x: 0.8, y: RAIL_Y, z: -5 }, { x: 0, y: 0, z: 1 }, 0, 5.08, out), true);
  assert.equal(out.hasExit, false);
});

test('el recorte por cámara del bloque no cambia el resultado', () => {
  const tile = fenceTile(geo, [{ x: 50, y: 0, z: 0, rotY: 0 }, { x: 0, y: 0, z: 0, rotY: 0 }]);
  // Se dibuja solo la primera cerca: el buffer de la malla ya no trae la segunda
  tile.hi.userData.culler.apply(Int32Array.of(0), 1);
  const out = createFenceCrossing();
  assert.equal(findFenceCrossing([tile], geo, { x: 0.8, y: RAIL_Y, z: -5 }, { x: 0, y: 0, z: 1 }, 0, 10, out), true);
});
