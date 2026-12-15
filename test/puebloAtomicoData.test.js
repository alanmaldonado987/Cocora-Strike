// Datos horneados del escenario «Pueblo atómico» (tools/bake_scenarios.mjs -> shared/map/scenarios/puebloAtomico.data.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PUEBLO_ATOMICO_MODELS } from '../shared/map/scenarios/puebloAtomico.data.js';

const DIR = new URL('../client/assets/models/scenarios/pueblo_atomico/', import.meta.url);

test('puebloAtomicoData: cada modelo tiene archivo, medidas a escala y cajas', () => {
  const keys = Object.keys(PUEBLO_ATOMICO_MODELS);
  const houses = keys.filter((k) => k.startsWith('building-type-'));
  assert.ok(houses.length >= 14, `casas del kit: ${houses.length}`);
  for (const [key, m] of Object.entries(PUEBLO_ATOMICO_MODELS)) {
    assert.ok(fs.existsSync(new URL(m.file, DIR)), `${key}: falta ${m.file}`);
    assert.equal(m.dims.length, 3);
    for (const b of m.boxes) {
      assert.equal(b.length, 6, key);
      const [x0, y0, z0, x1, y1, z1] = b;
      assert.ok(x0 < x1 && y0 < y1 && z0 < z1, `${key}: caja vacía`);
      assert.ok(x0 >= -m.dims[0] / 2 - 0.05 && x1 <= m.dims[0] / 2 + 0.05, `${key}: caja fuera en X`);
      assert.ok(z0 >= -m.dims[2] / 2 - 0.05 && z1 <= m.dims[2] / 2 + 0.05, `${key}: caja fuera en Z`);
      assert.ok(y0 >= -0.05 && y1 <= m.dims[1] + 0.05, `${key}: caja fuera en Y`);
    }
  }
  for (const k of houses) {
    const m = PUEBLO_ATOMICO_MODELS[k];
    assert.ok(m.dims[0] >= 8 && m.dims[0] <= 20, `${k}: ancho ${m.dims[0]}`);
    assert.ok(m.boxes.length >= 1 && m.boxes.length <= 4, `${k}: ${m.boxes.length} cajas`);
  }
  // Una cerca alrededor de un patio no es una caja maciza: sus cajas cubren poco del área de su planta
  for (const k of ['fence-2x2', 'fence-3x3']) {
    const m = PUEBLO_ATOMICO_MODELS[k];
    const area = m.boxes.reduce((s, b) => s + (b[3] - b[0]) * (b[5] - b[2]), 0);
    assert.ok(area < m.dims[0] * m.dims[2] * 0.5, `${k}: cajas macizas (${area.toFixed(1)} m²)`);
  }
});
