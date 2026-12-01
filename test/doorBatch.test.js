// Puertas instanciadas: cada vértice queda donde lo ponía la construcción anterior (una malla por pieza)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DoorBatcher, doorPartLayout } from '../client/js/world/doorBatch.js';

/** Construcción anterior (structures.js antes de doorBatch): pivote > panelGroup > 3 mallas. */
function legacyDoor(d) {
  const pivot = new THREE.Group();
  const halfW = d.width * 0.5;
  if (d.axis === 'z') pivot.position.set(d.x - halfW, d.y, d.z);
  else pivot.position.set(d.x, d.y, d.z - halfW);
  const g = new THREE.Group();
  if (d.axis === 'z') {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(d.width, d.height, 0.11));
    leaf.position.set(halfW, d.height * 0.5, 0);
    const inset = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.72, d.height * 0.36, 0.14));
    inset.position.set(halfW, d.height * 0.70, 0);
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6));
    handle.position.set(d.width - 0.20, 1.05, 0.08);
    g.add(leaf, inset, handle);
  } else {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.11, d.height, d.width));
    leaf.position.set(0, d.height * 0.5, halfW);
    const inset = new THREE.Mesh(new THREE.BoxGeometry(0.14, d.height * 0.36, d.width * 0.72));
    inset.position.set(0, d.height * 0.70, halfW);
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6));
    handle.position.set(0.08, 1.05, d.width - 0.20);
    g.add(leaf, inset, handle);
  }
  pivot.add(g);
  return { pivot, parts: g.children };
}

function worldVertices(geo, matrix) {
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  const out = [];
  for (let i = 0; i < p.count; i++) out.push(v.fromBufferAttribute(p, i).applyMatrix4(matrix).toArray());
  return out;
}

const doors = [
  { x: 10, y: 2, z: -5, width: 1.2, height: 2.3, axis: 'z' },
  { x: -40.5, y: 7.25, z: 33, width: 0.95, height: 2.1, axis: 'x' }
];
const mats = { leaf: new THREE.MeshToonMaterial(), inset: new THREE.MeshToonMaterial(), handle: new THREE.MeshToonMaterial() };

test('DoorBatcher: hoja, panel y pomo coinciden vértice a vértice con las mallas anteriores, cerradas y abiertas', () => {
  const root = new THREE.Group();
  const batch = new DoorBatcher(root, mats);
  const pivots = doors.map((d) => {
    const L = doorPartLayout(d);
    const pivot = new THREE.Group();
    pivot.position.set(d.axis === 'z' ? d.x - d.width / 2 : d.x, d.y, d.axis === 'z' ? d.z : d.z - d.width / 2);
    assert.ok(L.leaf.size.length === 3);
    batch.add(d, pivot);
    return pivot;
  });
  batch.build();
  for (const angle of [0, 1.48, -1.48, 0.6]) {
    doors.forEach((d, i) => {
      pivots[i].rotation.y = angle;
      batch.update(i);
      const legacy = legacyDoor(d);
      legacy.pivot.rotation.y = angle;
      legacy.pivot.updateMatrixWorld(true);
      legacy.parts.forEach((mesh, k) => {
        const inst = new THREE.Matrix4();
        batch.meshes[k].getMatrixAt(i, inst);
        const a = worldVertices(mesh.geometry, mesh.matrixWorld);
        const b = worldVertices(batch.meshes[k].geometry, inst);
        assert.equal(a.length, b.length);
        for (let v = 0; v < a.length; v++) for (let c = 0; c < 3; c++) {
          assert.ok(Math.abs(a[v][c] - b[v][c]) < 1e-5, `puerta ${i} pieza ${k} ángulo ${angle}`);
        }
        // Mismas UV (la caja unitaria y la de cada puerta reparten igual las caras)
        if (mesh.geometry.attributes.uv) assert.deepEqual([...mesh.geometry.attributes.uv.array], [...batch.meshes[k].geometry.attributes.uv.array]);
      });
    });
  }
});

test('DoorBatcher: tres llamadas de dibujo para todas las puertas; destruida = oculta y sin bloquear la cámara', () => {
  const root = new THREE.Group();
  const batch = new DoorBatcher(root, mats);
  const pivots = [];
  for (let i = 0; i < 40; i++) {
    const p = new THREE.Group();
    p.position.set(i * 3, 0, 0);
    batch.add({ ...doors[i % 2], x: i * 3 }, p);
    pivots.push(p);
  }
  batch.build();
  const drawn = [];
  root.traverseVisible((o) => { if (o.isMesh && o.material.visible) drawn.push(o); });
  assert.equal(drawn.length, 3);
  assert.ok(drawn.every((m) => m.isInstancedMesh && m.count === 40));
  batch.setVisible(7, false);
  const m = new THREE.Matrix4();
  batch.meshes[0].getMatrixAt(7, m);
  assert.equal(m.determinant(), 0);
  assert.equal(pivots[7].visible, false);
  // La hoja invisible sigue siendo atravesable por el Raycaster de la cámara en las puertas en pie
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(2 * 3 + 0.6, 1, 5), new THREE.Vector3(0, 0, -1));
  const occluders = pivots.map((p) => p.children[0]);
  assert.ok(ray.intersectObjects(occluders, false).length > 0);
});
