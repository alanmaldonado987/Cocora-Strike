// test/realMalecon.test.js
// Materiales realistas del Gran Malecón (client/js/world/realMalecon.js, maleconLawn.js): qué parche le toca a cada material,
// que los parches encuentren su sitio en los shaders de three y dónde se siembra el pasto con volumen.
import './helpers/fpRigHarness.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const THREE = await import('three');
const { REAL } = await import('../client/js/world/realMaterials.js');
const { applyMaleconLeaves, injectRealBand, maleconMaterialKind } = await import('../client/js/world/realMalecon.js');
const { applyCameraFade } = await import('../client/js/world/foliageFade.js');
const { LawnField } = await import('../client/js/world/maleconLawn.js');
const { GroundCover } = await import('../client/js/world/groundCover.js');

const std = (names, extra = {}) => maleconMaterialKind({ names, type: 'MeshStandardMaterial', ...extra });
const leaf = (matName) => maleconMaterialKind({ names: '', type: 'MeshLambertMaterial', matName });

test('suelos, muros y setos por su nombre', () => {
  assert.equal(std('Inland_terrain'), 'grass');
  assert.equal(std('MaleconCountryside'), 'grass');
  assert.equal(std('Clipped_plaza_hedges'), 'hedge');
  assert.equal(std('Adoquin_interlocking_paver_riverwalk'), 'floor');
  assert.equal(std('Warehouse_shell_2'), 'wall');
  assert.equal(std('', { kind: 'woods' }), 'woods', 'lo que se marca al crear manda');
});

test('no toca metal, vidrio, avisos, pintura ni lo transparente', () => {
  assert.equal(std('White_painted_parking_bay_lines_and_road'), null);
  assert.equal(std('ferris_cabin_floor'), null);
  assert.equal(std('Flat_roof', { metalness: 0.7 }), null);
  assert.equal(std('Pabellon_floor_slab', { transparent: true }), null);
  assert.equal(std('', { hasMap: true, flat: 0.1, color: [0.5, 0.5, 0.5] }), null, 'un letrero con imagen');
});

test('asfalto solo si es oscuro y gris: bordillos y pintura comparten el nombre de la vía', () => {
  assert.equal(std('Four-lane_avenue_asphalt', { kind: 'asphalt', color: [0.06, 0.07, 0.08] }), 'asphalt');
  assert.equal(std('Avenue_sidewalk_curbs', { kind: 'asphalt', color: [0.5, 0.5, 0.48] }), 'wall');
  assert.notEqual(std('glorieta', { kind: 'asphalt', color: [0.6, 0.05, 0.02], hasMap: true }), 'asphalt');
});

test('árboles: hojas, palmas, flores, relleno y versión lejana; la corteza y la taruya quedan como estaban', () => {
  assert.equal(leaf('grape_leaf_mat'), 'leaf');
  assert.equal(leaf('palm_leaflet_mat'), 'frond');
  assert.equal(leaf('trinitaria_bracts_mat'), 'blossom');
  assert.equal(leaf('mangrove_core_mat'), 'core');
  assert.equal(leaf('arbol_lejano_roble'), 'farTree');
  assert.equal(leaf('roble_bark_mat'), null);
  assert.equal(leaf('taruya_leaf_mat'), null);
});

test('hojas: conserva el desvanecido del follaje, mira el interruptor y cada clase tiene su programa', () => {
  const keys = new Set();
  for (const kind of ['leaf', 'frond', 'blossom', 'core', 'farTree']) {
    const mat = applyMaleconLeaves(applyCameraFade(new THREE.MeshLambertMaterial({ name: 'roble_leaf_mat', map: new THREE.Texture() })), kind);
    const s = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    mat.onBeforeCompile(s);
    assert.equal(s.uniforms.uReal, REAL);
    assert.match(s.fragmentShader, /uFoliageFadeTarget/);
    assert.match(s.fragmentShader, /if \(uReal > 0\.5\) \{/);
    assert.match(s.fragmentShader, /leafy > 0\.5/);
    assert.match(s.vertexShader, /vLeafSeed = fract/);
    keys.add(mat.customProgramCacheKey());
  }
  assert.equal(keys.size, 5);
});

test('horizonte: el parche entra después de leer la pintura', () => {
  const s = { uniforms: {}, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
  injectRealBand(s, 26);
  assert.equal(s.uniforms.uReal, REAL);
  assert.match(s.fragmentShader, /#include <map_fragment>\s+if \(uReal > 0\.5\)/);
  assert.match(s.fragmentShader, /vec2\(620\.0, 26\.0\)/);
});

/** Césped de 20 × 20 celdas de 1 m con un andén que lo cruza en cz 10. */
const field = () => {
  const heights = new Float32Array(400).fill(0.06);
  for (let i = 0; i < 20; i++) heights[10 * 20 + i] = NaN;
  return new LawnField({ cx0: 0, cz0: 0, w: 20, h: 20, cell: 1 }, heights);
};
const world = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];

test('césped: ni sobre el andén ni pegado a él, ni fuera del mapa', () => {
  const f = field();
  assert.ok(Math.abs(f.heightAt(...world(5.5, 5.5)) - 0.06) < 1e-6);
  for (const cz of [9.5, 10.5, 11.5]) assert.equal(f.heightAt(...world(5.5, cz)), -Infinity, `cz ${cz}`);
  assert.equal(f.heightAt(...world(-3, 5)), -Infinity);
  assert.equal(f.heightAt(...world(5.5, 19.5)), -Infinity);
});

test('el pasto del Malecón solo sale con los materiales realistas, y al cambiar de mapa se quita', () => {
  const g = new GroundCover(new THREE.Scene(), new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial());
  const map = { mapId: 'malecon_rio', worldHalf: 880, getTerrainHeightAt: () => 0 };
  g.useLawn(map, 7, field());
  const at = { x: 0, y: 0, z: 8 };
  REAL.value = 0;
  g.update(at);
  assert.equal(g.group.visible, false);
  assert.equal(g.tiles.size, 0);
  REAL.value = 1;
  for (let i = 0; i < 500 && (g.building || !g.tiles.size || i < 60); i++) g.update(at);
  REAL.value = 0;
  assert.equal(g.group.visible, true);
  assert.ok([...g.tiles.values()].some((t) => t.grass?.count > 0));
  g.disable();
  assert.equal(g.lawn, null);
  assert.equal(g.tiles.size, 0);
});
