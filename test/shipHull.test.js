// Casco, cubierta y puente del carguero (client/js/world/shipHull.js) y el mar (client/js/world/seaPlane.js), dibujados
// desde la descripción del barco que da el mapa (shared/map/scenarios/carguero.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildShipHull } from '../client/js/world/shipHull.js';
import { buildSeaPlane } from '../client/js/world/seaPlane.js';
import { generateMap } from '../shared/map/mapRegistry.js';

const ship = generateMap(7, 'carguero');

test('shipHull: el casco sigue el contorno, la cubierta queda a su altura y baja bajo el mar', () => {
  const hull = buildShipHull(ship);
  const box = new THREE.Box3().setFromObject(hull);
  const xs = ship.ship.outline.map((p) => p[0]);
  const zs = ship.ship.outline.map((p) => p[1]);
  assert.ok(Math.abs(box.min.x - Math.min(...xs)) < 0.6 && Math.abs(box.max.x - Math.max(...xs)) < 0.6, `x ${box.min.x}..${box.max.x}`);
  assert.ok(Math.abs(box.min.z - Math.min(...zs)) < 0.6 && Math.abs(box.max.z - Math.max(...zs)) < 0.6, `z ${box.min.z}..${box.max.z}`);
  assert.ok(box.min.y < ship.ship.seaY - 2, 'el casco entra en el agua');
  const s = ship.ship.superstructure[0];
  assert.ok(box.max.y >= ship.ship.deckY + s.height - 0.01, 'el puente de mando');
  // La cubierta: un rayo desde arriba en medio del barco la toca a deckY
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 80, -20), new THREE.Vector3(0, -1, 0));
  hull.updateMatrixWorld(true);
  const hit = ray.intersectObject(hull, true)[0];
  assert.ok(hit && Math.abs(hit.point.y - ship.ship.deckY) < 0.05, `cubierta a ${hit?.point.y}`);
});

test('shipHull: pocas mallas y sin mapa de barco no hay casco', () => {
  const hull = buildShipHull(ship);
  let n = 0;
  hull.traverse((o) => o.isMesh && n++);
  assert.ok(n <= 6, `${n} mallas`);
  assert.equal(buildShipHull({}), null);
});

test('seaPlane: un mar hasta el horizonte al nivel del mar del mapa, con las texturas de agua del juego', () => {
  const tex = { waterTexture: new THREE.Texture(), waterNormalTexture: new THREE.Texture() };
  const sea = buildSeaPlane(ship, tex);
  const box = new THREE.Box3().setFromObject(sea);
  assert.ok(Math.abs(box.min.y - ship.seaLevel) < 0.01 && Math.abs(box.max.y - ship.seaLevel) < 0.01);
  assert.ok(box.max.x >= 1000 && box.min.z <= -1000, 'llega al horizonte');
  assert.equal(sea.material.normalMap, tex.waterNormalTexture, 'las ondas animadas del río');
  assert.equal(buildSeaPlane({}, tex), null, 'sin mar en los mapas de tierra');
});
