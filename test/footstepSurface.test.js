// test/footstepSurface.test.js
// Material de pisada: colisionadores pisables por etiqueta y, si no hay, la superficie del terreno.

import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFootstepSurface, FOOTSTEP } from '../shared/footstepSurface.js';
import { SURFACE } from '../shared/config.js';
import { generateCocoraMap } from '../shared/mapGen.js';

function fakeMap(boxes, surface = SURFACE.GRASS_VALLEY, water = false) {
  return {
    isInWater: () => water,
    getSurfaceAt: () => surface,
    colliders: { queryNear: () => boxes }
  };
}
const box = (tag, maxY, walkableTop = true) => ({
  type: 'box', tag, walkableTop, enabled: true, minX: -2, maxX: 2, minZ: -2, maxZ: 2, minY: maxY - 0.3, maxY
});

test('superficie del terreno: pasto, empedrado, arena y roca', () => {
  assert.equal(classifyFootstepSurface(fakeMap([], SURFACE.GRASS_MOUNTAIN), 0, 5, 0), FOOTSTEP.GRASS);
  assert.equal(classifyFootstepSurface(fakeMap([], SURFACE.TOWN_COBBLESTONE), 0, 5, 0), FOOTSTEP.STONE);
  assert.equal(classifyFootstepSurface(fakeMap([], SURFACE.RIVER_SAND), 0, 5, 0), FOOTSTEP.SAND);
  assert.equal(classifyFootstepSurface(fakeMap([], SURFACE.CAVE_ROCK), 0, 5, 0), FOOTSTEP.STONE);
  assert.equal(classifyFootstepSurface(null, 0, 0, 0), FOOTSTEP.GRASS);
});

test('agua manda sobre todo; el colisionador pisable a la altura de los pies define el material', () => {
  assert.equal(classifyFootstepSurface(fakeMap([box('roof', 5)], SURFACE.GRASS_VALLEY, true), 0, 5, 0), FOOTSTEP.WATER);
  assert.equal(classifyFootstepSurface(fakeMap([box('foundation', 5.05)]), 0, 5, 0), FOOTSTEP.STONE);
  assert.equal(classifyFootstepSurface(fakeMap([box('upper_floor', 8)]), 0, 8, 0), FOOTSTEP.WOOD);
  assert.equal(classifyFootstepSurface(fakeMap([box('bridge', 3)]), 0, 3, 0), FOOTSTEP.WOOD);
  assert.equal(classifyFootstepSurface(fakeMap([box('roof', 11)]), 0, 11, 0), FOOTSTEP.METAL);
  // Techo muy por encima (estoy dentro de la casa sobre tierra) y paredes no pisables: cuenta el terreno
  assert.equal(classifyFootstepSurface(fakeMap([box('roof', 11), box('wall', 5, false)]), 0, 5, 0), FOOTSTEP.GRASS);
  // Fuera de la huella del colisionador: terreno
  assert.equal(classifyFootstepSurface(fakeMap([box('foundation', 5)]), 6, 5, 0), FOOTSTEP.GRASS);
});

test('en el mapa real se reconocen varios materiales distintos', () => {
  const map = generateCocoraMap(12345);
  const found = new Set();
  for (let x = -300; x <= 300; x += 9) {
    for (let z = -300; z <= 300; z += 9) {
      const y = map.getFloorBelowY(x, 200, z);
      found.add(classifyFootstepSurface(map, x, y, z));
    }
  }
  for (const m of [FOOTSTEP.GRASS, FOOTSTEP.STONE, FOOTSTEP.SAND]) assert.ok(found.has(m), `falta ${m}: ${[...found]}`);
  assert.ok(found.size >= 4, `materiales encontrados: ${[...found]}`);
});
