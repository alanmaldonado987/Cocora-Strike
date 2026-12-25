// Contenedores HD del Carguero (client/js/world/containersHd.js, tools/bake_contenedores_hd.mjs): solo con ?contenedores=hd,
// detallados de cerca y livianos de lejos, con las medidas de los de siempre (las cajas de colisión son las mismas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { fileURLToPath } from 'node:url';
import { computeContainersHdBounds, containersHdDistance, createContainersHd, placeContainerHd, updateContainersHd } from '../client/js/world/containersHd.js';
import { CARGUERO_MODELS } from '../shared/map/scenarios/carguero.data.js';

test('solo se activa con la opción de la dirección, y nunca en el móvil', () => {
  assert.equal(containersHdDistance('', false), 0);
  assert.equal(containersHdDistance('?contenedores=otro'), 0);
  assert.ok(containersHdDistance('?debug&contenedores=hd') > 0);
  assert.equal(containersHdDistance('?contenedores=hd:40'), 40);
  assert.equal(containersHdDistance('?contenedores=hd', true), 0);
});

test('cada contenedor se dibuja una sola vez: detallado de cerca, liviano de lejos y ninguno si se destruyó', () => {
  const part = () => [{ geometry: new THREE.BoxGeometry(), material: new THREE.MeshBasicMaterial(), matrix: new THREE.Matrix4() }];
  const list = [0, 10, 100].map((x, id) => ({ id, x, y: 0, z: 0 }));
  const hd = createContainersHd(new THREE.Group(), new Map([['m', list]]), new Map([['m', part()], ['m_lejos', part()]]), 28);
  for (const c of list) placeContainerHd(hd, c.id, new THREE.Matrix4().setPosition(c.x, c.y, c.z));
  computeContainersHdBounds(hd);
  const counts = () => [hd.sets[0].near[0].mesh.count, hd.sets[0].far[0].mesh.count];
  updateContainersHd(hd, { x: 0, y: 0, z: 0 });
  assert.deepEqual(counts(), [2, 1]);
  updateContainersHd(hd, { x: 0, y: 90, z: 0 }); // desde muy arriba, todos lejos
  assert.deepEqual(counts(), [0, 3]);
  placeContainerHd(hd, 0, null);
  updateContainersHd(hd, { x: 0, y: 0, z: 0 });
  assert.deepEqual(counts(), [1, 1]);
});

test('los contenedores de siempre se pintan por una cara, salvo los abiertos, que se ven por dentro', async () => {
  const file = fileURLToPath(new URL('../client/assets/models/scenarios/carguero/carguero.glb', import.meta.url));
  const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(file);
  const nodes = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n]));
  for (const key of Object.keys(CARGUERO_MODELS)) {
    assert.equal(nodes.get(key).getMesh().listPrimitives()[0].getMaterial().getDoubleSided(), key.endsWith('_abierto'), key);
  }
});

test('el GLB HD trae los mismos modelos, con su versión lejana y sin salirse de las medidas', async () => {
  const file = fileURLToPath(new URL('../client/assets/models/scenarios/carguero/carguero_hd.glb', import.meta.url));
  const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(file);
  const nodes = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n]));
  for (const [key, { dims, boxes }] of Object.entries(CARGUERO_MODELS)) {
    // Dos caras solo en los abiertos: se ven por dentro (en los cerrados costaba más de la mitad del HD)
    for (const name of [key, `${key}_lejos`]) assert.equal(nodes.get(name).getMesh().listPrimitives()[0].getMaterial().getDoubleSided(), key.endsWith('_abierto'), name);
    assert.ok(nodes.has(`${key}_lejos`), `${key}_lejos`);
    const pos = nodes.get(key).getMesh().listPrimitives()[0].getAttribute('POSITION');
    const [min, max] = [pos.getMin([]), pos.getMax([])];
    const halfX = Math.max(dims[0] / 2, ...boxes.map((b) => b[3]));
    const endZ = Math.max(dims[2] / 2, ...boxes.map((b) => b[5]));
    assert.ok(min[0] > -halfX - 0.03 && max[0] < halfX + 0.03, `${key}: ancho`);
    assert.ok(min[1] >= -1e-4 && max[1] < dims[1] + 1e-3, `${key}: alto`);
    assert.ok(min[2] > -dims[2] / 2 - 1e-3 && max[2] < endZ + 0.08, `${key}: largo`);
  }
});
