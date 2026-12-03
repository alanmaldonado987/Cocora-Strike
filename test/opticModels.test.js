// test/opticModels.test.js
// Miras por código: cada una se construye, se apoya en el riel a su altura de montaje y tiene una silueta propia.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createOpticModel, OPTIC_MODEL_IDS, opticParts } from '../client/js/player/opticModels.js';
import { SIGHTS, ATTACHABLE_SIGHT_IDS, HUNTER_SCOPE_ZOOMS, adsTimeWithSight } from '../shared/sights.js';

const box = (o) => new THREE.Box3().setFromObject(o);

test('miras: todas tienen modelo, apoyan en el riel y miden lo de una mira real', () => {
  for (const id of [...ATTACHABLE_SIGHT_IDS, 'hunter_scope']) assert.ok(OPTIC_MODEL_IDS.includes(id), id);
  for (const id of OPTIC_MODEL_IDS) {
    const s = SIGHTS[id];
    const o = createOpticModel(s);
    assert.ok(o, id);
    const b = box(o);
    // La base toca el riel (y = -below) sin hundirse ni flotar
    assert.ok(Math.abs(b.min.y + o.userData.below) < 0.003, `${id}: base ${b.min.y.toFixed(3)} frente a -${o.userData.below}`);
    assert.equal(o.userData.below, s.mountHeightM, `${id}: altura de montaje`);
    const len = b.max.z - b.min.z;
    assert.ok(len > 0.035 && len < 0.36, `${id}: largo ${len.toFixed(3)}`);
    assert.ok(b.max.x - b.min.x < 0.09, `${id}: ancho`);
  }
});

test('miras: cada silueta es distinta (largo, ancho y alto)', () => {
  const dims = OPTIC_MODEL_IDS.map((id) => {
    const b = box(createOpticModel(SIGHTS[id]));
    return [id, b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
  });
  for (let i = 0; i < dims.length; i++) {
    for (let j = i + 1; j < dims.length; j++) {
      const d = Math.abs(dims[i][1] - dims[j][1]) + Math.abs(dims[i][2] - dims[j][2]) + Math.abs(dims[i][3] - dims[j][3]);
      assert.ok(d > 0.006, `${dims[i][0]} y ${dims[j][0]} casi iguales`);
    }
  }
  // Largos de referencia del prompt: punto rojo ~62 mm, holo ~95 mm, 4x ~150 mm, cazador ~320 mm
  const L = Object.fromEntries(dims.map(([id, , , l]) => [id, l]));
  assert.ok(L.red_dot < L.holo && L.holo < L.x4 && L.x4 < L.hunter_scope);
});

test('miras: retícula al infinito en las de 1x y en las abiertas; las abiertas ocultan el cuerpo al apuntar', () => {
  for (const id of ['red_dot', 'reflex', 'holo', 'x1_5', 'x2']) assert.ok(opticParts(createOpticModel(SIGHTS[id]))?.glass, id);
  for (const id of ['x2_5', 'x3', 'x4', 'night', 'hunter_scope']) assert.equal(opticParts(createOpticModel(SIGHTS[id]))?.glass, null, id);
  for (const id of ['x1_5', 'x2']) {
    assert.ok(SIGHTS[id].scope && !SIGHTS[id].open, `${id}: con la vista por la mira a pantalla completa`);
    const hide = opticParts(createOpticModel(SIGHTS[id])).adsHide;
    assert.ok(hide.length > 3, `${id}: oculta el cuerpo`);
  }
});

test('miras: tiempos de apuntado y zoom de la telescópica de cazador', () => {
  assert.equal(adsTimeWithSight(250, 'iron'), 250);
  assert.ok(adsTimeWithSight(250, 'x4') > adsTimeWithSight(250, 'x2') && adsTimeWithSight(250, 'x2') > adsTimeWithSight(250, 'red_dot'));
  assert.deepEqual(HUNTER_SCOPE_ZOOMS.map((z) => z.label), ['3X', '6X', '9X']);
  assert.ok(HUNTER_SCOPE_ZOOMS[0].fov > HUNTER_SCOPE_ZOOMS[2].fov);
  assert.ok(!ATTACHABLE_SIGHT_IDS.includes('hunter_scope'), 'la de cazador es de fábrica: no se recoge');
});
