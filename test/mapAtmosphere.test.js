// Cielo, niebla y luz según el bioma del mapa (client/js/world/mapAtmosphere.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyMapAtmosphere, MAP_ATMOSPHERES } from '../client/js/world/mapAtmosphere.js';

const fakeWorld = () => ({
  clearSkyColor: new THREE.Color('#a6cbe4'),
  clearFogColor: new THREE.Color('#a6cbe4'),
  baseHemiSky: new THREE.Color('#eef8ff'),
  baseHemiGround: new THREE.Color('#3a5f41'),
  baseSunColor: new THREE.Color('#fff2c4')
});

test('mapAtmosphere: el valle conserva su cielo andino', () => {
  const w = fakeWorld();
  applyMapAtmosphere(w, undefined);
  assert.equal(w.clearSkyColor.getHexString(), 'a6cbe4');
  assert.equal(w.baseHemiGround.getHexString(), '3a5f41');
});

test('mapAtmosphere: el desierto es polvoriento y cálido, y al volver al valle queda como antes', () => {
  const w = fakeWorld();
  applyMapAtmosphere(w, 'desert');
  const fog = w.clearFogColor;
  assert.ok(fog.r > fog.b, 'niebla de polvo (más roja que azul)');
  assert.ok(w.baseHemiGround.r > w.baseHemiGround.g, 'el suelo rebota luz de arena');
  assert.equal(w.clearSkyColor.getHexString(), new THREE.Color(MAP_ATMOSPHERES.desert.sky).getHexString());
  applyMapAtmosphere(w, 'valley');
  assert.equal(w.clearFogColor.getHexString(), 'a6cbe4');
  assert.equal(w.baseSunColor.getHexString(), 'fff2c4');
});

test('mapAtmosphere: en altamar, cielo azul y niebla de mar', () => {
  const w = fakeWorld();
  applyMapAtmosphere(w, 'ocean');
  assert.ok(MAP_ATMOSPHERES.ocean, 'tiene su propio cielo');
  assert.equal(w.clearSkyColor.getHexString(), new THREE.Color(MAP_ATMOSPHERES.ocean.sky).getHexString());
  assert.ok(w.clearSkyColor.b > w.clearSkyColor.r, 'cielo azul');
  assert.ok(w.clearFogColor.b > w.clearFogColor.r, 'bruma de mar');
});
