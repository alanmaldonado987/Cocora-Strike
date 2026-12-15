// Recorte por instancia del Gran Malecón: árboles con nivel de detalle (TreeLodSet.cull) y mallas que el juego sigue
// cambiando después de armadas (árbol talado, racimo comido: InstanceCuller.trackWrites)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { InstanceCuller } from '../client/js/world/instanceCulling.js';
import { TreeLodSet, treeMatrices } from '../client/js/world/treeLod.js';

function frustumLooking(x, z) {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
  cam.position.set(0, 1, 0);
  cam.lookAt(x, 1, z);
  cam.updateMatrixWorld();
  return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
}
const EYE = { x: 0, y: 1, z: 0 };

/** Posiciones (x, z) de las instancias que dibuja la malla ahora. */
function drawn(mesh) {
  const out = [];
  const m = new THREE.Matrix4();
  for (let k = 0; k < mesh.count; k++) {
    m.fromArray(mesh.instanceMatrix.array, k * 16);
    out.push([Math.round(m.elements[12]), Math.round(m.elements[14])]);
  }
  return out;
}

test('trackWrites: lo que el juego cambia después del recorte se dibuja en el siguiente, por su índice original', () => {
  const n = 30;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), n);
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 10 - 150, 0, -20));
  const c = new InstanceCuller(mesh).trackWrites();
  const f = frustumLooking(0, -20);
  c.cull(f, EYE, 0, 0);
  const visible = drawn(mesh).length;
  assert.ok(visible > 0 && visible < n);
  // Talar (escala 0) la instancia 15, que está delante (x = 0)
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  mesh.setMatrixAt(15, zero);
  assert.equal(c.dirty, true);
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(15, m);
  assert.deepEqual([...m.elements], [...zero.elements], 'getMatrixAt lee la matriz de origen');
  // Sin mover la cámara el conjunto visible es el mismo, pero se vuelve a subir
  assert.equal(c.cull(f, EYE, 0, 0), true);
  assert.equal(c.dirty, false);
  const k = [...Array(mesh.count).keys()].find((j) => c.lastVisible[j] === 15);
  mesh.instanceMatrix.array.slice(k * 16, k * 16 + 16).forEach((v, e) => assert.equal(v, zero.elements[e]));
  // Vuelve a crecer (racimo que reaparece): se dibuja otra vez en su sitio
  mesh.setMatrixAt(15, new THREE.Matrix4().makeTranslation(0, 0, -20));
  c.cull(f, EYE, 0, 0);
  assert.ok(drawn(mesh).some(([x, z]) => x === 0 && z === -20));
});

test('TreeLodSet.cull: cerca y lejos se reparten por distancia y solo se dibuja lo que está en cámara, una vez', () => {
  // Árboles en un anillo alrededor del jugador, de 20 a 300 m
  const items = [];
  for (let r = 20; r <= 300; r += 40) for (let a = 0; a < 16; a++) items.push({ x: Math.cos((a / 16) * Math.PI * 2) * r, z: Math.sin((a / 16) * Math.PI * 2) * r, s: 1, rot: 0 });
  const parent = new THREE.Group();
  const geo = new THREE.BoxGeometry(2, 6, 2);
  const set = new TreeLodSet(parent, { geo, mat: new THREE.MeshBasicMaterial() }, { geo, mat: new THREE.MeshBasicMaterial() }, treeMatrices(items), 'prueba');
  set.assign(0, 0);
  // Sin recorte: todos, repartidos
  assert.equal(set.hi.count + set.lo.count, items.length);
  set.enableCulling();
  set.assign(0, 0);
  assert.equal(set.partitionDirty, true);
  set.cull(frustumLooking(0, -100), EYE, 0, 0.08);
  assert.equal(set.partitionDirty, false);
  const all = [...drawn(set.hi), ...drawn(set.lo)];
  assert.ok(all.length > 0 && all.length < items.length / 2, `dibujados: ${all.length}`);
  assert.equal(new Set(all.map((p) => p.join(','))).size, all.length, 'ninguno dos veces');
  // Todo lo dibujado está delante (z < 0) y lo cercano va en el modelo completo
  for (const [, z] of all) assert.ok(z < 5);
  for (const [x, z] of drawn(set.hi)) assert.ok(Math.hypot(x, z) < 71);
  for (const [x, z] of drawn(set.lo)) assert.ok(Math.hypot(x, z) >= 69);
  // Lo de delante que no se dibuja está fuera del frustum de verdad (nada visible se pierde)
  const f = frustumLooking(0, -100);
  const sph = new THREE.Sphere();
  for (const it of items) {
    const isDrawn = all.some(([x, z]) => x === Math.round(it.x) && z === Math.round(it.z));
    sph.set(new THREE.Vector3(it.x, 3, it.z), Math.hypot(1, 3, 1));
    if (f.intersectsSphere(sph)) assert.ok(isDrawn, `falta el árbol en ${Math.round(it.x)}, ${Math.round(it.z)}`);
  }
  // Mirando al otro lado: los de detrás
  set.cull(frustumLooking(0, 100), EYE, 0, 0.08);
  for (const [, z] of [...drawn(set.hi), ...drawn(set.lo)]) assert.ok(z > -5);
  // El jugador se mueve: el reparto cambia y el siguiente recorte lo toma
  set.assign(0, 200);
  assert.equal(set.partitionDirty, true);
  set.cull(frustumLooking(0, 100), EYE, 0, 0.08);
  for (const [x, z] of drawn(set.hi)) assert.ok(Math.hypot(x, z - 200) < 71);
});

test('maleconCulling: recorta las mallas sin recorte de three y deja enteras las que se mueven', async () => {
  const { maleconCullingMethods } = await import('../client/js/world/maleconCulling.js');
  const root = new THREE.Group();
  const spinner = new THREE.Group(); // algo animado (como la noria)
  root.add(spinner);
  const make = (parent) => {
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 40);
    for (let i = 0; i < 40; i++) m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 10 - 200, 0, -20));
    m.frustumCulled = false;
    parent.add(m);
    return m;
  };
  const still = make(root);
  const moving = make(spinner);
  const world = { maleconState: { root, treeLods: [] }, foliageGroup: new THREE.Group(), sunLight: null, ...maleconCullingMethods };
  world.setupMaleconCulling();
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
  cam.position.set(0, 1, 0);
  cam.lookAt(0, 1, -20);
  world.updateMaleconCulling(cam);
  assert.ok(still.count > 0 && still.count < 40);
  assert.ok(moving.count > 0 && moving.count < 40);
  // Se mueve el padre: esa malla vuelve a dibujarse entera y ya no se recorta
  spinner.position.x = 5;
  root.updateMatrixWorld(true);
  cam.lookAt(0, 1, 20); // girar para que toque recalcular
  world.updateMaleconCulling(cam);
  assert.equal(moving.count, 40);
  assert.ok(still.count < 40);
});

test('TreeLodSet.cull: lo que proyecta sombra cerca se dibuja aunque esté detrás', () => {
  const items = [{ x: 0, z: 30, s: 1, rot: 0 }, { x: 0, z: 300, s: 1, rot: 0 }];
  const geo = new THREE.BoxGeometry(2, 6, 2);
  const set = new TreeLodSet(new THREE.Group(), { geo, mat: new THREE.MeshBasicMaterial() }, { geo, mat: new THREE.MeshBasicMaterial() }, treeMatrices(items), 'sombra');
  set.enableCulling();
  set.assign(0, 0);
  set.hi.castShadow = true;
  set.lo.castShadow = true;
  set.cull(frustumLooking(0, -100), EYE, 90, 0.08);
  assert.deepEqual(drawn(set.hi), [[0, 30]]);
  assert.equal(set.lo.count, 0);
});
