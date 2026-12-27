// test/realScenarios.test.js
// Materiales realistas del Pueblo atómico y del Carguero (client/js/world/realScenarios.js y el mar de realWater.js): qué
// parche le toca a cada material, que entren en los shaders de three y dónde se siembra el pasto de los patios.
import './helpers/fpRigHarness.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../shared/map/mapRegistry.js';
import { PUEBLO_GROUND_Y } from '../shared/map/scenarios/puebloAtomico.js';

const THREE = await import('three');
const { REAL } = await import('../client/js/world/realMaterials.js');
const { PUEBLO_KINDS, SCENARIO_KINDS, injectRealDesert, injectRealScenario, puebloLawnField, shipMaterialKind } = await import('../client/js/world/realScenarios.js');
const { injectRealSea, injectRealWake } = await import('../client/js/world/realWater.js');
const { zoneAt } = await import('../client/js/world/puebloGround.js');

const LAYERS = { albedo: null, normal: null, orm: null };
const shaderOf = (type) => ({ uniforms: {}, vertexShader: THREE.ShaderLib[type].vertexShader, fragmentShader: THREE.ShaderLib[type].fragmentShader });

test('barco: cada material por su nombre; vidrios, luces y tableros quedan igual', () => {
  assert.equal(shipMaterialKind('mat_deck_steel'), 'deck');
  assert.equal(shipMaterialKind('mat_hull_red'), 'hull');
  assert.equal(shipMaterialKind('mat_crane_yellow'), 'steel');
  assert.equal(shipMaterialKind('mat_tower_white', true), 'indoor', 'bajo cubierta no se oxida');
  assert.equal(shipMaterialKind('mat_glass'), null);
});

test('todo parche del pueblo existe', () => {
  for (const kind of Object.values(PUEBLO_KINDS)) assert.ok(SCENARIO_KINDS[kind], kind);
});

test('los parches entran en los tres tipos de material y miran el interruptor', () => {
  const uBrand = { value: new THREE.Color('#2f7a35') };
  for (const type of ['standard', 'lambert', 'toon']) for (const kind of Object.keys(SCENARIO_KINDS)) {
    const s = shaderOf(type);
    injectRealScenario(s, kind, LAYERS, uBrand);
    const at = `${type} ${kind}`;
    assert.equal(s.uniforms.uReal, REAL, at);
    assert.equal(s.uniforms.uBrand, uBrand, at);
    assert.match(s.vertexShader, /vRealSeed = fract/, at);
    assert.ok(s.fragmentShader.includes(SCENARIO_KINDS[kind]), at);
    assert.match(s.fragmentShader, /normal = normalize\(normal \+ \(viewMatrix/, at);
    assert.match(s.fragmentShader, /realWet \* \(0\.04/, at);
  }
  const toon = shaderOf('toon');
  injectRealScenario(toon, 'container', LAYERS, uBrand);
  assert.ok(toon.fragmentShader.includes('texture2D(gradientMap'), 'apagado, los escalones de siempre');
});

test('mar, estela y lomas del desierto encuentran su sitio', () => {
  const time = { value: 0 };
  const run = { value: 0 };
  const sea = shaderOf('lambert');
  injectRealSea(sea, time, run);
  assert.equal(sea.uniforms.uWaterTime, time);
  assert.match(sea.vertexShader, /vSeaAt = \(modelMatrix/);
  assert.match(sea.fragmentShader, /seaFoam = smoothstep/);
  assert.match(sea.fragmentShader, /float mirror = /);
  assert.match(sea.fragmentShader, /43758\.5453/, 'el azar que no deja cuadros en la espuma');

  const wake = shaderOf('basic');
  injectRealWake(wake, time, run);
  assert.match(wake.fragmentShader, /float lace = /);

  const hill = shaderOf('lambert');
  injectRealDesert(hill, LAYERS);
  assert.match(hill.vertexShader, /vHillNormal = aHillNormal/);
  assert.match(hill.fragmentShader, /float gully = /);
  assert.match(hill.fragmentShader, /normalize\(vHillNormal\) \+ realBump/);
});

test('pasto del pueblo: solo en los patios, nunca en caminos, calles ni dentro de las casas', () => {
  const map = generateMap(5, 'pueblo_atomico');
  const field = puebloLawnField(map, zoneAt);
  const paved = map.scenarioPieces.filter((p) => /^(path|driveway)-/.test(p.model));
  assert.ok(paved.length > 0);
  for (const p of paved) assert.equal(field.heightAt(p.x, p.z), -Infinity, p.model);
  let grown = 0;
  for (let x = -60; x <= 60; x += 1.5) for (let z = -60; z <= 60; z += 1.5) {
    const h = field.heightAt(x, z);
    if (h === -Infinity) continue;
    grown++;
    assert.equal(h, PUEBLO_GROUND_Y);
    assert.equal(zoneAt(x, z), 'grass', `${x}, ${z}`);
    for (const c of map.colliders.queryNear(x, z, 0.5)) {
      if (c.type !== 'box' || c.minY > PUEBLO_GROUND_Y + 0.9) continue;
      assert.ok(x <= c.minX || x >= c.maxX || z <= c.minZ || z >= c.maxZ, `bajo algo en ${x}, ${z}`);
    }
  }
  assert.ok(grown > 300, `solo ${grown} puntos con pasto`);
});
