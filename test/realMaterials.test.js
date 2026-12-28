// test/realMaterials.test.js
// Materiales realistas del Cocora (client/js/world/realMaterials.js): dónde se encienden, y que cada parche encuentre su
// sitio en los shaders de three (si una versión nueva cambia un nombre, el parche dejaría de hacer efecto sin avisar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MAP_IDS } from '../shared/maps.js';
import { QUALITY_PRESETS } from '../client/js/core/quality.js';
import { REAL, applySoftClouds, injectGrassRoots, injectRealHillside, injectRealPanorama, injectSoftFoliageLight, syncRealMaterials, wantsRealMaterials } from '../client/js/world/realMaterials.js';

const shaderOf = (type) => ({ uniforms: {}, vertexShader: THREE.ShaderLib[type].vertexShader, fragmentShader: THREE.ShaderLib[type].fragmentShader });

test('en los mapas que se juegan (no en los sectores sueltos del Malecón), en calidad media o alta', () => {
  for (const map of MAP_IDS) for (const q of Object.keys(QUALITY_PRESETS)) {
    assert.equal(wantsRealMaterials(map, q, ''), !map.startsWith('malecon_') || map === 'malecon_rio' ? q === 'media' || q === 'alta' : false, `${map} ${q}`);
  }
  assert.equal(wantsRealMaterials('cocora', 'alta', '?sinmateriales'), false);
  assert.equal(wantsRealMaterials(undefined, 'alta', ''), false);
});

test('al cambiar de mapa o de calidad se apaga', () => {
  syncRealMaterials('cocora', 'alta');
  assert.equal(REAL.value, 1);
  syncRealMaterials('carguero', 'alta');
  assert.equal(REAL.value, 1);
  syncRealMaterials(undefined, 'alta');
  assert.equal(REAL.value, 0, 'el campo de pruebas no los usa');
  syncRealMaterials('cocora', 'alta');
  syncRealMaterials('cocora', 'baja');
  assert.equal(REAL.value, 0);
});

test('follaje: la luz suave, la cara de atrás y la raíz del pasto quedan puestas, y todas miran el interruptor', () => {
  const s = shaderOf('toon');
  injectSoftFoliageLight(s);
  injectGrassRoots(s);
  assert.equal(s.uniforms.uReal, REAL);
  assert.ok(!s.fragmentShader.includes('#include <gradientmap_pars_fragment>'));
  assert.match(s.fragmentShader, /if \(uReal > 0\.5\) normal \*= faceDirection/);
  assert.match(s.fragmentShader, /float root = /);
  assert.ok(s.fragmentShader.includes('texture2D(gradientMap'), 'apagado, la rampa de siempre');
});

test('fondo: cordilleras, laderas y nubes', () => {
  const pano = shaderOf('lambert');
  injectRealPanorama(pano);
  assert.match(pano.fragmentShader, /vec4 wide = /);
  assert.equal(pano.uniforms.uReal, REAL);

  const cloud = shaderOf('lambert');
  applySoftClouds(new THREE.MeshLambertMaterial()).onBeforeCompile(cloud);
  assert.match(cloud.vertexShader, /vCloudEye = /);
  assert.match(cloud.fragmentShader, /float cDense = /);

  const hill = { uniforms: {}, fragmentShader: '#include <common>\ndiffuseColor.rgb *= mix(0.38 + canopy * 1.45, 0.45 + strata * 1.15, rocky);' };
  injectRealHillside(hill);
  assert.match(hill.fragmentShader, /vec3 forest = /);
  assert.match(hill.fragmentShader, /else diffuseColor\.rgb \*= mix\(0\.38 \+ canopy \* 1\.45, 0\.45/);
});
