// test/cineLook.test.js
// Filtro de cine (client/js/core/cineLook.js): cada mapa tiene su paleta, y ninguna esconde a un rival en lo oscuro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_IDS } from '../shared/maps.js';
import { CINE_PALETTES, LUT_SIZE, buildLut, cineLut, gradeColor, paletteFor } from '../client/js/core/cineLook.js';

const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const spread = (c) => Math.max(...c) - Math.min(...c);
const cases = MAP_IDS.flatMap((id) => [false, true].map((night) => ({ name: `${id}${night ? ' de noche' : ''}`, p: paletteFor(id, night) })));

test('cada mapa tiene su paleta, y un mapa sin ella usa la neutra', () => {
  for (const id of MAP_IDS) assert.notEqual(paletteFor(id, false), CINE_PALETTES.neutral, id);
  assert.equal(paletteFor('malecon_sur', false), paletteFor('malecon_rio', false), 'un sector, la del Malecón');
  assert.equal(paletteFor('no_existe', false), CINE_PALETTES.neutral);
});

test('lo más claro sigue siendo más claro: la curva nunca invierte ni aplana los grises', () => {
  for (const { name, p } of cases) {
    let last = -1;
    for (let i = 0; i <= 50; i++) {
      const y = luma(gradeColor([i / 50, i / 50, i / 50], p));
      assert.ok(y > last, `${name}: gris ${i / 50}`);
      last = y;
    }
  }
});

test('las sombras no se tapan y los medios casi no cambian de brillo', () => {
  for (const { name, p } of cases) {
    for (const v of [0.05, 0.1, 0.2]) assert.ok(luma(gradeColor([v, v, v], p)) >= v * 0.85, `${name}: sombra ${v}`);
    const mid = luma(gradeColor([0.5, 0.5, 0.5], p));
    assert.ok(Math.abs(mid - 0.5) < 0.06, `${name}: medio ${mid}`);
  }
});

test('el verde vivo se apaga más que el rojo: el contorno de un enemigo y la sangre siguen resaltando', () => {
  for (const { name, p } of cases) {
    const green = gradeColor([0.3, 0.7, 0.2], p);
    const red = gradeColor([1, 0.23, 0.19], p); // #ff3b30, el contorno enemigo
    assert.ok(spread(green) < 0.5 * 0.92, `${name}: verde ${spread(green)}`);
    assert.ok(spread(red) > 0.81 * 0.8, `${name}: rojo ${spread(red)}`);
  }
});

test('la tabla va en el orden de una textura 3D: rojo por dentro, azul por fuera', () => {
  const p = CINE_PALETTES.cocora;
  const data = buildLut(p);
  const n = LUT_SIZE;
  assert.equal(data.length, n ** 3 * 4);
  for (const [r, g, b] of [[0, 0, 0], [n - 1, 0, 0], [3, 17, 25], [n - 1, n - 1, n - 1]]) {
    const at = (r + g * n + b * n * n) * 4;
    const want = gradeColor([r / (n - 1), g / (n - 1), b / (n - 1)], p).map((v) => Math.round(v * 255));
    assert.deepEqual([...data.slice(at, at + 4)], [...want, 255]);
  }
});

test('la tabla de cada mapa se calcula una sola vez', () => {
  assert.equal(cineLut('cocora', false), cineLut('cocora', false));
  assert.notEqual(cineLut('cocora', false), cineLut('cocora', true));
});
