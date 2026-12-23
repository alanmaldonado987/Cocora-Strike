// test/contornoSoldados.test.js
// Contorno delgado de los demás soldados (client/js/player/avatarOutline.js): copia por dentro de cada malla con piel,
// con la misma geometría y esqueleto, color según la relación y ajustes de color saneados.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { addAvatarOutline, setAvatarOutline, patchOutlineShader, outlineColorFor } from '../client/js/player/avatarOutline.js';
import { getSettings, updateSettings } from '../client/js/core/settings.js';

function skinnedBody() {
  const root = new THREE.Group();
  const bone = new THREE.Bone();
  const geo = new THREE.BoxGeometry(1, 2, 1);
  const n = geo.attributes.position.count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  const gloves = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  gloves.name = 'gloveHands';
  const weapon = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
  root.add(mesh, gloves, weapon);
  return { root, mesh };
}

test('contorno: una copia por malla con piel del cuerpo (sin guantes ni armas), misma geometría y esqueleto, por dentro', () => {
  const { root, mesh } = skinnedBody();
  const outlines = addAvatarOutline(root);
  assert.equal(outlines.length, 1);
  const ol = outlines[0];
  assert.equal(ol.geometry, mesh.geometry);
  assert.equal(ol.skeleton, mesh.skeleton);
  assert.equal(ol.material.side, THREE.BackSide);
  assert.equal(ol.castShadow, false);
  // Solo la silueta exterior: el cuerpo escribe su número en el stencil y el contorno se pinta donde no está
  assert.equal(mesh.material.stencilWrite, true);
  assert.equal(mesh.material.stencilZPass, THREE.ReplaceStencilOp);
  assert.equal(ol.material.stencilFunc, THREE.NotEqualStencilFunc);
  assert.equal(ol.material.stencilZPass, THREE.KeepStencilOp);
  assert.ok(ol.renderOrder > mesh.renderOrder);
  // El número de stencil se pone al dibujar cada malla (materiales compartidos): cuerpo y contorno, el mismo
  const refOnDraw = (o) => (o.onBeforeRender(null, null, null, o.geometry, o.material, null), o.material.stencilRef);
  const ref1 = refOnDraw(mesh);
  assert.equal(refOnDraw(ol), ref1);
  // Otro soldado: otro número (su contorno se ve sobre el cuerpo del primero), con el MISMO material de contorno
  const other = skinnedBody();
  const ol2 = addAvatarOutline(other.root)[0];
  assert.notEqual(refOnDraw(ol2), ref1);
  assert.equal(ol2.material, ol.material, 'un material de contorno compartido (sin subir uniformes por soldado)');
  assert.equal(refOnDraw(ol), ref1);
  assert.equal(ol.parent, mesh.parent);
  // Llamarlo otra vez no copia las copias
  assert.equal(addAvatarOutline(root).length, 1);
});

test('contorno: color según la relación y se apaga en Ajustes', () => {
  const { root } = skinnedBody();
  const outlines = addAvatarOutline(root);
  setAvatarOutline(outlines, 'ally');
  assert.ok(outlines[0].material.color.equals(outlineColorFor('ally')));
  setAvatarOutline(outlines, null); // sin equipos: rival
  assert.ok(outlines[0].material.color.equals(outlineColorFor('enemy')));
  assert.equal(outlines[0].visible, true);
  updateSettings({ outlineEnemyColor: '#00FF00', outlineAllyColor: 'rojo' });
  assert.equal(getSettings().outlineEnemyColor, '#00ff00');
  assert.equal(getSettings().outlineAllyColor, '#38bdf8');
  assert.equal(outlineColorFor('enemy').getHexString(), '00ff00');
  setAvatarOutline(outlines, 'enemy');
  assert.equal(outlines[0].material.color.getHexString(), '00ff00');
  updateSettings({ outlines: false });
  setAvatarOutline(outlines, 'enemy');
  assert.equal(outlines[0].visible, false);
  updateSettings({ outlines: true, outlineEnemyColor: '#ff3b30' });
});

test('contorno: el shader engorda el vértice en la vista después de la piel, con tope en metros', () => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader };
  patchOutlineShader(shader);
  assert.ok(shader.uniforms.olScale && shader.uniforms.olMax);
  assert.match(shader.vertexShader, /#include <skinning_vertex>[\s\S]*#include <project_vertex>[\s\S]*transformedNormal[\s\S]*FLIP_SIDED[\s\S]*olMax/);
});
