// test/awmScope.test.js
// AWM: el GLB no trae telescópica propia (la de cazador de fábrica se monta en weaponVariants.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

test('AWM: el GLB no trae mira propia', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(new URL('../client/assets/models/weapons/awm.glb', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const names = doc.getRoot().listNodes().map((n) => (n.getName() || '').toLowerCase());
  assert.ok(names.includes('geometry_0'), 'conserva el cuerpo del arma');
  for (const n of names) assert.ok(!/scope|glass/.test(n), `el GLB trae la pieza de mira "${n}"`);
});

test('AWM: la línea de mira es el eje óptico de la telescópica de fábrica', async () => {
  const { IRON_LINES, AWM_SCOPE } = await import('../client/js/player/ironSights.js');
  const { createOpticModel } = await import('../client/js/player/opticModels.js');
  const { SIGHTS } = await import('../shared/sights.js');
  const optic = createOpticModel(SIGHTS.hunter_scope);
  const axisY = AWM_SCOPE.railY + optic.userData.below;
  const l = IRON_LINES['glb:awm'];
  assert.ok(Math.abs(l.ry - axisY) < 1e-6 && Math.abs(l.fy - axisY) < 1e-6, 'a la altura del eje del tubo');
  assert.ok(Math.abs(l.rz - (AWM_SCOPE.z - optic.userData.rear)) < 1e-6, 'empieza en el ocular');
  assert.ok(Math.abs(l.fz - (AWM_SCOPE.z + optic.userData.front)) < 1e-6, 'termina en el objetivo');
});
