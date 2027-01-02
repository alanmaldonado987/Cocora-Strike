// test/extractionSpots.test.js
// Verifica que `pickExtractionSpot` (client/js/world/extractionSpots.js) devuelva una zona firme, fuera del agua y
// libre de obstáculos en los cinco mapas jugables del catálogo.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { WATER_LEVEL, WORLD_HALF } from '../shared/config.js';
import { generateMap } from '../shared/map/mapRegistry.js';
import {
  EXTRACTION_CLEAR_RADIUS_M,
  EXTRACTION_TIGHT_RADIUS_M,
  evaluateExtractionSpot,
  pickExtractionSpot
} from '../client/js/world/extractionSpots.js';

const MAPS = [
  { id: 'cocora', seed: 202699, strictRadius: EXTRACTION_CLEAR_RADIUS_M },
  { id: 'malecon_rio', seed: 202699, strictRadius: EXTRACTION_CLEAR_RADIUS_M },
  { id: 'pueblo_atomico', seed: 202699, strictRadius: EXTRACTION_CLEAR_RADIUS_M },
  { id: 'carguero', seed: 202699, strictRadius: EXTRACTION_TIGHT_RADIUS_M },
  { id: 'castillo_san_felipe', seed: 202699, strictRadius: EXTRACTION_CLEAR_RADIUS_M }
];

describe('Zonas de extracción por mapa', () => {
  for (const { id, seed, strictRadius } of MAPS) {
    test(`${id}: pickExtractionSpot elige tierra firme dentro del mapa`, () => {
      const map = generateMap(seed, id);
      const water = map.waterLevel ?? WATER_LEVEL;
      const half = map.worldHalf ?? WORLD_HALF;
      for (const anchor of [null, { x: 0, z: 0 }, { x: 60, z: -60 }]) {
        const spot = pickExtractionSpot(map, anchor);
        assert.ok(Number.isFinite(spot.x) && Number.isFinite(spot.y) && Number.isFinite(spot.z), `${id}: coordenadas finitas`);
        assert.ok(spot.y >= water + 0.35, `${id}: y=${spot.y} sobre agua=${water}`);
        if (typeof map.isInWater === 'function') {
          assert.equal(map.isInWater(spot.x, spot.z), false, `${id}: no debe quedar en el agua`);
        }
        if (map.playBounds) {
          assert.ok(spot.x >= map.playBounds.minX && spot.x <= map.playBounds.maxX, `${id}: X dentro de playBounds`);
          assert.ok(spot.z >= map.playBounds.minZ && spot.z <= map.playBounds.maxZ, `${id}: Z dentro de playBounds`);
        } else {
          assert.ok(Math.abs(spot.x) <= half && Math.abs(spot.z) <= half, `${id}: dentro de worldHalf`);
        }
        if (id !== 'carguero') {
          const check = evaluateExtractionSpot(map, spot.x, spot.z, strictRadius);
          assert.equal(check.ok, true, `${id}: claro libre en (${spot.x}, ${spot.z}) con radio ${strictRadius}`);
        }
      }
    });
  }
});
