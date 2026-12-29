// Registro de mapas (shared/map/mapRegistry.js): el valle de siempre y los escenarios pequeños del modo Resurgimiento
// se piden por (semilla, mapId).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { generateCocoraMap } from '../shared/mapGen.js';
import { MAP_IDS, DEFAULT_MAP_ID, isMapId, normalizeMapId, mapKey, generateMap, isScenarioMapId } from '../shared/map/mapRegistry.js';

const hash = (v) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify(v, (k, x) => (typeof x === 'function' ? '[fn]' : ArrayBuffer.isView(x) ? Array.from(x) : x)))
    .digest('hex');

test('mapRegistry: el valle por el registro es el mismo de siempre', () => {
  const viaRegistry = generateMap(7, 'cocora');
  const direct = generateCocoraMap(7);
  assert.equal(viaRegistry.mapId, 'cocora');
  for (const k of ['heightGrid', 'surfaceGrid', 'buildings', 'props', 'lootSpawns', 'exclusion', 'doors', 'landmarks']) {
    assert.equal(hash(viaRegistry[k]), hash(direct[k]), k);
  }
  for (const [x, z] of [[0, 0], [120, -80], [-200, 150]]) {
    assert.equal(viaRegistry.getGroundHeightAt(x, z), direct.getGroundHeightAt(x, z));
  }
});

test('mapRegistry: id desconocido -> valle', () => {
  assert.equal(DEFAULT_MAP_ID, 'cocora');
  assert.deepEqual([...MAP_IDS], ['cocora', 'malecon_rio', 'malecon_sur', 'malecon_central', 'malecon_norte', 'pueblo_atomico', 'carguero', 'castillo_san_felipe']);
  assert.equal(normalizeMapId('x'), 'cocora');
  assert.equal(normalizeMapId(undefined), 'cocora');
  assert.equal(normalizeMapId('pueblo_atomico'), 'pueblo_atomico');
  assert.equal(isMapId('pueblo_atomico'), true);
  assert.equal(isMapId('__proto__'), false);
});

test('mapRegistry: claves distintas por mapa', () => {
  assert.notEqual(mapKey(7, 'cocora'), mapKey(7, 'pueblo_atomico'));
  assert.equal(mapKey(7, 'cocora'), mapKey(7, undefined));
  assert.equal(mapKey(7, 'cocora'), 'cocora:7');
});

test('mapRegistry: los escenarios son solo los mapas de Resurgimiento', () => {
  assert.equal(isScenarioMapId('cocora'), false);
  assert.equal(isScenarioMapId('pueblo_atomico'), true);
  assert.equal(isScenarioMapId(undefined), false, 'sin mapId es el valle');
  assert.equal(isScenarioMapId('no_existe'), false, 'lo desconocido es el valle');
  assert.equal(isScenarioMapId('malecon_rio'), false, 'el Gran Malecón no es un escenario');
  assert.deepEqual(MAP_IDS.filter(isScenarioMapId), ['pueblo_atomico', 'carguero', 'castillo_san_felipe']);
});
