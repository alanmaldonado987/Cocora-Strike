// test/cameraEnclosure.test.js
// La cámara en tercera persona se acerca al personaje en espacios cerrados: measureEnclosure() debe dar ~0 a campo
// abierto y un valor alto dentro de un edificio del mapa (techo encima y muros alrededor).

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';
import { generateCocoraMap } from '../shared/mapData.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { measureEnclosure } = await import('../client/js/player/camera.js');

test('measureEnclosure: dentro de una casa vs. campo abierto', () => {
  const map = generateCocoraMap(7);
  const house = map.buildings.find((b) => b.kind !== 'mirador');
  assert.ok(house, 'el mapa tiene casas');
  const at = (dx, dz, yaw) => measureEnclosure(map, new THREE.Vector3(house.x + dx, house.floorY + 1.6, house.z + dz), yaw);
  // Centro de la sala: solo el techo; junto a un muro (de espaldas a él): techo y muros
  const center = at(0, 0, 0);
  const nearWall = Math.max(...[0, Math.PI / 2, Math.PI, -Math.PI / 2].map((yaw) => at(-(house.w / 2 - 1.2), 0, yaw)));
  // Lejos de la casa, sobre el terreno
  const ox = house.x + 40;
  const oz = house.z + 40;
  const outside = measureEnclosure(map, new THREE.Vector3(ox, map.getFloorBelowY(ox, 200, oz) + 1.6, oz), 0);
  assert.ok(center >= 0.5, `centro de la sala: ${center}`);
  assert.ok(nearWall > center, `junto al muro (${nearWall}) más cerrado que el centro (${center})`);
  assert.ok(outside < 0.2, `campo abierto: ${outside}`);
});
