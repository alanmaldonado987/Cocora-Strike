// test/realNature.test.js
// Agua, copas y matas realistas del Cocora (client/js/world/realWater.js y realLeaves.js): que cada parche encuentre su
// sitio en los shaders de three, que miren el interruptor REAL y que cada especie del mapa tenga su aspecto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { REAL } from '../client/js/world/realMaterials.js';
import { REAL_LEAVES, applyRealLeaves, setLeafAtlas } from '../client/js/world/realLeaves.js';
import { injectRealFoam, injectRealRiver, riverDepthAttribute } from '../client/js/world/realWater.js';

const shaderOf = (type) => ({ uniforms: {}, vertexShader: THREE.ShaderLib[type].vertexShader, fragmentShader: THREE.ShaderLib[type].fragmentShader });

test('la profundidad del río sale del terreno y es negativa donde la orilla está seca', () => {
  const a = riverDepthAttribute([0, 12, 0, 5, 12, 0], [0, 0.5], (x) => (x > 2 ? 12.5 : 10));
  assert.deepEqual([...a.array], [2, 0, -0.5, 0.5]);
});

test('río: color, normal, brillo y reflejo quedan puestos y miran el interruptor', () => {
  const s = shaderOf('standard');
  const time = { value: 3 };
  injectRealRiver(s, time);
  assert.equal(s.uniforms.uReal, REAL);
  assert.equal(s.uniforms.uWaterTime, time);
  assert.match(s.vertexShader, /vRiver = aRiver;/);
  for (const piece of [/vec3 body = /, /roughnessFactor = mix\(0\.12/, /vec4\(rwNormal, 0\.0\)/, /float mirror = /]) assert.match(s.fragmentShader, piece);
});

test('espuma de las rocas: se deshace en hilos y sigue el reloj del viento', () => {
  const s = shaderOf('lambert');
  s.uniforms.uWindTime = { value: 1 };
  injectRealFoam(s);
  assert.equal(s.uniforms.uWaterTime, s.uniforms.uWindTime);
  assert.match(s.vertexShader, /vFoamAt = \(modelMatrix \* instanceMatrix/);
  assert.match(s.fragmentShader, /float ring = /);
});

test('copas y matas: el parche entra una vez y, sin la textura de hojas, todo queda como antes', () => {
  const compile = (key) => {
    const mat = applyRealLeaves(applyRealLeaves(new THREE.MeshToonMaterial(), key), key);
    const s = shaderOf('toon');
    mat.onBeforeCompile(s);
    return { s, key: mat.customProgramCacheKey() };
  };
  setLeafAtlas(null);
  const before = compile('cloudTrees');
  assert.equal(before.s.fragmentShader, THREE.ShaderLib.toon.fragmentShader);
  setLeafAtlas(new THREE.Texture());
  for (const [key, look] of Object.entries(REAL_LEAVES)) {
    const { s, key: cache } = compile(key);
    assert.equal(s.uniforms.uReal, REAL, key);
    assert.equal(s.fragmentShader.split('float leafy = 0.0;').length, 2, key);
    assert.match(s.fragmentShader, /if \(uReal > 0\.5\) \{/);
    assert.match(s.vertexShader, /vLeafSeed = fract/);
    assert.ok(cache.endsWith(`real-${look.mode}`));
    assert.notEqual(cache, before.key);
  }
  setLeafAtlas(null);
});

test('cada especie con viento de unityNature.js tiene su aspecto', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../client/js/world/unityNature.js', import.meta.url), 'utf8');
  const windy = [...src.matchAll(/^ {2}(\w+): \{ url: .*wind: '/gm)].map((m) => m[1]);
  assert.ok(windy.length >= 9);
  assert.deepEqual(windy.filter((k) => !REAL_LEAVES[k]), []);
});
