import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TERRAIN_PBR_LAYERS, isTerrainPbrEnabled } from '../client/js/world/terrainPbr.js';
import { TERRAIN_LAYERS } from '../client/js/world/terrainSplat.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const texDir = path.join(root, 'client', 'assets', 'textures', 'terrain_pbr');

test('el piloto PBR solo se activa con ?pbr', () => {
  assert.equal(isTerrainPbrEnabled('?pbr'), true);
  assert.equal(isTerrainPbrEnabled('?debug&pbr'), true);
  assert.equal(isTerrainPbrEnabled('?debug'), false);
  assert.equal(isTerrainPbrEnabled(''), false);
});

test('mismas capas y teselas que el terreno toon (solo cambia el material)', () => {
  assert.deepEqual(TERRAIN_PBR_LAYERS.map((l) => l.name).sort(), Object.keys(TERRAIN_LAYERS).sort());
  for (const l of TERRAIN_PBR_LAYERS) assert.equal(l.tile, TERRAIN_LAYERS[l.name].tile, l.name);
});

test('el orden de capas coincide con tools/build_terrain_pbr.py y están los 3 mapas de cada una', () => {
  const py = fs.readFileSync(path.join(root, 'tools', 'build_terrain_pbr.py'), 'utf8');
  const order = [...py.matchAll(/^\s+'(\w+)': '\w+',$/gm)].map((m) => m[1]);
  assert.deepEqual(order, TERRAIN_PBR_LAYERS.map((l) => l.name));
  for (const l of TERRAIN_PBR_LAYERS) {
    for (const kind of ['albedo', 'normal', 'orm']) {
      assert.ok(fs.existsSync(path.join(texDir, `${l.name}_${kind}.jpg`)), `${l.name}_${kind}.jpg`);
    }
  }
});
