// Dibujo de las piezas de un escenario (client/js/world/scenarioPieces.js): cada pieza en su sitio y giro, con los
// GLB cuantizados (como salen de tools/bake_scenarios.mjs) y fundidas en pocas mallas por trozo y material
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { modelMeshesByKey, mergeScenarioPieces } = await import('../client/js/world/scenarioPieces.js');

/** Escena como la del GLB horneado: un nodo por modelo con una caja cuantizada (Int16 normalizado) y su escala. */
function bakedScene() {
  const scene = new THREE.Group();
  const matA = new THREE.MeshStandardMaterial({ name: 'a' });
  const add = (name, w, h, d, mat, offset = [0, h / 2, 0]) => {
    const g = new THREE.BoxGeometry(w, h, d);
    const s = Math.max(w, h, d) / 2;
    const q = new Int16Array(g.attributes.position.count * 3);
    for (let i = 0; i < q.length; i++) q[i] = Math.round((g.attributes.position.array[i] / s) * 32767);
    g.setAttribute('position', new THREE.BufferAttribute(q, 3, true));
    const holder = new THREE.Group();
    holder.name = name;
    const mesh = new THREE.Mesh(g, mat);
    mesh.scale.setScalar(s);
    mesh.position.set(...offset);
    holder.add(mesh);
    scene.add(holder);
  };
  add('casa', 10, 6, 4, matA);
  add('arbol', 1, 8, 1, matA);
  return scene;
}

function bounds(meshes) {
  const box = new THREE.Box3();
  for (const m of meshes) {
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
  }
  return box;
}

test('scenarioPieces: cada pieza queda en su sitio, a la altura del suelo y con su giro', () => {
  const meshes = modelMeshesByKey(bakedScene());
  const built = mergeScenarioPieces([{ model: 'casa', x: 20, z: -10, yaw: Math.PI / 2 }], meshes, () => 16);
  const b = bounds(built);
  const r = (v) => Math.round(v * 100) / 100;
  // 10 × 4 girada 90°: 4 de ancho en X y 10 en Z
  assert.deepEqual([r(b.min.x), r(b.max.x), r(b.min.y), r(b.max.y), r(b.min.z), r(b.max.z)], [18, 22, 16, 22, -15, -5]);
});

test('scenarioPieces: se funden por trozo y material (no una malla por pieza)', () => {
  const meshes = modelMeshesByKey(bakedScene());
  const pieces = [];
  for (let i = 0; i < 12; i++) pieces.push({ model: i % 2 ? 'casa' : 'arbol', x: 2 + i, z: 3, yaw: 0 });
  pieces.push({ model: 'casa', x: 70, z: 3, yaw: 0 });
  const built = mergeScenarioPieces(pieces, meshes, () => 0);
  assert.equal(built.length, 2, 'un trozo de 40 m con 12 piezas y otro con 1');
  const tris = built.reduce((s, m) => s + m.geometry.index.count / 3, 0);
  assert.equal(tris, 13 * 12);
  for (const m of built) assert.ok(m.geometry.attributes.position.array instanceof Float32Array);
});
