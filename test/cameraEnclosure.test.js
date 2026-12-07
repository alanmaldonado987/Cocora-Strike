// test/cameraEnclosure.test.js
// La cámara en tercera persona se acerca al personaje en espacios cerrados: measureEnclosure() debe dar ~0 a campo
// abierto y un valor alto dentro de una casa del mapa (una finca: techo encima y muros alrededor).

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';
import { generateCocoraMap } from '../shared/mapData.js';
import { DH_TYPES, dhLocalToWorld } from '../shared/map/destructibleHouses.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { measureEnclosure } = await import('../client/js/player/camera.js');

test('measureEnclosure: dentro de una casa vs. campo abierto', () => {
  const map = generateCocoraMap(7);
  // Una finca destructible (las únicas casas del mapa): adentro, a 1,6 m sobre su piso
  const house = map.destructibleHouses.find((h) => h.key === 'finca_modular_v2');
  assert.ok(house, 'el mapa tiene fincas');
  const type = DH_TYPES[house.key];
  const floorY = house.y + type.floorY;
  const at = (lx, lz, yaw) => {
    const p = dhLocalToWorld(house, lx, 0, lz);
    return measureEnclosure(map, new THREE.Vector3(p.x, floorY + 1.6, p.z), yaw);
  };
  // Dentro de una sala (techo encima y muros cerca), mirando hacia cualquier lado
  const inside = Math.max(...[0, Math.PI / 2, Math.PI, -Math.PI / 2].map((yaw) => at(0.5, -1, yaw)));
  // Lejos de la casa, sobre el terreno
  const ox = house.x + 40;
  const oz = house.z + 40;
  const outside = measureEnclosure(map, new THREE.Vector3(ox, map.getFloorBelowY(ox, 200, oz) + 1.6, oz), 0);
  assert.ok(inside >= 0.5, `dentro de la finca: ${inside}`);
  assert.ok(outside < 0.2, `campo abierto: ${outside}`);
});
