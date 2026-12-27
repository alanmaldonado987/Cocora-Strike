// test/paredTormenta.test.js
// Pared de la tormenta (createStormCylinder en client/js/world/sky.js): tenue de lejos, para no teñir el paisaje, y marcada
// de cerca, para ver dónde está el borde.
import './helpers/fpRigHarness.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const THREE = await import('three');
const { skyMethods, STORM_WALL } = await import('../client/js/world/sky.js');

test('la pared se aclara con la distancia sin desaparecer', () => {
  const mat = skyMethods.createStormCylinder().material;
  const s = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
  mat.onBeforeCompile(s);
  assert.match(s.vertexShader, /vStormAt = \(modelMatrix/);
  assert.match(s.fragmentShader, /diffuseColor\.a \*= mix\(/);
  assert.ok(STORM_WALL.far > 0.15 && STORM_WALL.far < 0.5, 'de lejos se nota, pero no tiñe');
  assert.ok(STORM_WALL.nearM >= 20, 'a pocos metros se ve entera');
  assert.equal(mat.forceSinglePass, true);
});
