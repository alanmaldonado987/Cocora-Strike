// Sombreado del Castillo San Felipe (client/js/world/castilloSurface.js): se comprueba sobre el código real de three
// que cada retoque encuentra su sitio; si three cambia esos trozos al subir de versión, esto avisa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CASTLE_AMBIENT, castleDetailTexture, enhanceCastleByName, enhanceCastleMaterial } from '../client/js/world/castilloSurface.js';

const tex = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
const compiled = (mat) => {
  const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib.physical.fragmentShader, vertexShader: THREE.ShaderLib.physical.vertexShader };
  mat.onBeforeCompile(shader);
  return shader;
};

test('con textura de color y de rugosidad lleva relieve, detalle y luz de ambiente', () => {
  const mat = new THREE.MeshStandardMaterial({ map: tex(), roughnessMap: tex(), normalMap: tex() });
  mat.name = 'castillo_piedra';
  enhanceCastleByName(mat, true);
  assert.ok('CASTLE_POM' in mat.defines && 'CASTLE_DETAIL' in mat.defines);
  const { fragmentShader: fs, uniforms } = compiled(mat);
  for (const inc of ['map_fragment', 'roughnessmap_fragment', 'metalnessmap_fragment', 'normal_fragment_maps']) assert.ok(!fs.includes(`#include <${inc}>`), `${inc} sin reemplazar`);
  assert.ok(fs.includes('textureGrad( roughnessMap'), 'sin relieve');
  assert.ok(fs.includes('texture2D( roughnessMap, castleUv )') && fs.includes('texture2D( normalMap, castleUv )'), 'rugosidad o normal sin la coordenada desplazada');
  assert.ok(fs.includes('reflectedLight.indirectDiffuse *= uCastleAmbient'), 'sin luz de ambiente');
  assert.ok(fs.indexOf('uniform vec3 uCastleAmbient') < fs.indexOf('void main()'));
  assert.deepEqual(uniforms.uCastleAmbient.value.toArray(), [...CASTLE_AMBIENT]);
  assert.equal(uniforms.uCastleDetail.value, castleDetailTexture());
  assert.match(mat.customProgramCacheKey(), /pom.*det/);
});

test('en calidad baja solo sube la luz de ambiente, y lo que no es del castillo no se toca', () => {
  const low = new THREE.MeshStandardMaterial({ map: tex(), roughnessMap: tex() });
  low.name = 'castillo_piedra';
  enhanceCastleByName(low, false);
  assert.ok(!('CASTLE_POM' in low.defines) && !('CASTLE_DETAIL' in low.defines));
  assert.ok(compiled(low).fragmentShader.includes('uCastleAmbient'));
  const other = new THREE.MeshStandardMaterial();
  other.name = 'fachadas';
  enhanceCastleByName(other, true);
  assert.equal(other.userData.castleSurface, undefined);
  const plain = enhanceCastleMaterial(new THREE.MeshStandardMaterial(), { parallax: 0.01, detailScale: 4 });
  assert.ok(!('CASTLE_POM' in plain.defines), 'sin texturas no hay relieve');
});

test('el grano de detalle se repite sin costura', () => {
  const t = castleDetailTexture();
  assert.equal(t.image.width, 256);
  assert.equal(t.wrapS, THREE.RepeatWrapping);
  const d = t.image.data, S = 256;
  let jump = 0;
  for (let y = 0; y < S; y++) jump = Math.max(jump, Math.abs(d[(y * S) * 4] - d[(y * S + S - 1) * 4]));
  assert.ok(jump < 40, `salto de ${jump} en el borde`);
});
