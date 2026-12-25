// Los árboles de hojas de tarjeta (selva y niebla) conservan la copa en su versión lejana (client/js/world/treeCrown.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { farTree, splitCrown } = await import('../client/js/world/treeCrown.js');
const { prepareSimplifier } = await import('../client/js/player/avatarLod.js');
await Promise.all([prepareSimplifier(), MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

async function load(name) {
  const doc = await io.read(`client/assets/models/nature/${name}.glb`);
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const geo = new THREE.BufferGeometry();
  for (const [from, to, size] of /** @type {[string, string, number][]} */ ([['POSITION', 'position', 3], ['NORMAL', 'normal', 3], ['TEXCOORD_0', 'uv', 2]])) {
    const a = prim.getAttribute(from);
    const out = new Float32Array(a.getCount() * size);
    for (let i = 0; i < a.getCount(); i++) out.set(a.getElement(i, []), i * size);
    geo.setAttribute(to, new THREE.BufferAttribute(out, size));
  }
  geo.setIndex(Array.from(prim.getIndices().getArray()));
  return geo;
}

function leafArea(geo) {
  const { leaves } = splitCrown(geo);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let area = 0;
  for (let t = 0; t < leaves.length; t += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(geo.attributes.position, leaves[t + k]));
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return area;
}

for (const [name, opts, most] of /** @type {[string, any, number][]} */ ([
  ['jungle_tree', { wood: 0.4, every: 2 }, 1300],
  ['cloud_tree', { wood: 0.4, every: 3 }, 1100],
  ['cloud_tree', { wood: 0.6, every: 2, error: 0.06 }, 1600]
])) {
  test(`${name}: la versión lejana ${JSON.stringify(opts)} pesa menos y conserva la copa`, async () => {
    const full = await load(name);
    const far = farTree(full, opts);
    assert.ok(far.index.count / 3 <= most, `${far.index.count / 3} triángulos`);
    const kept = leafArea(far) / leafArea(full);
    assert.ok(kept > 0.7 && kept < 1.05, `copa: ${kept.toFixed(2)} de la original`);
    full.computeBoundingBox();
    assert.ok(Math.abs(far.boundingBox.max.y - full.boundingBox.max.y) < 0.08 * (full.boundingBox.max.y - full.boundingBox.min.y));
    assert.equal(farTree(full, opts), far, 'se arma una sola vez');
  });
}

test('un modelo sin hojas de tarjeta no pasa por aquí', () => {
  assert.equal(farTree(new THREE.BoxGeometry(), { wood: 0.5, every: 2 }), null);
});
