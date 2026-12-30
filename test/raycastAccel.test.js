// Rayos de cámara acelerados (three-mesh-bvh): mismos impactos que el raycast normal, sin tocar la geometría
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { ensureBoundsTree, refitBoundsTree, withTempBoundsTrees, buildBoundsTreeInWorker, boundsTreeWorkerAvailable, setBoundsTreeWorkerFactory } from '../client/js/world/raycastAccel.js';
import { measureWeapon } from '../client/js/player/weaponAnchors.js';

function bigMergedGeometry() {
  // Muchas cajas fusionadas sin índice, como una celda de estructuras
  const parts = [];
  for (let i = 0; i < 400; i++) {
    const g = new THREE.BoxGeometry(0.5 + (i % 5) * 0.3, 2 + (i % 7) * 0.4, 0.4).toNonIndexed();
    g.translate((i % 20) * 3 - 30, 1, Math.floor(i / 20) * 3 - 30);
    parts.push(g);
  }
  const n = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o); o += g.attributes.position.array.length; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return geo;
}

test('raycastAccel: mismo primer impacto que el Raycaster normal y la geometría dibujada no cambia', () => {
  const geoPlain = bigMergedGeometry();
  const geoBvh = bigMergedGeometry();
  const before = geoBvh.attributes.position.array.slice();
  ensureBoundsTree(geoBvh);
  assert.equal(geoBvh.index, null, 'sin índice agregado (indirect)');
  assert.deepEqual(geoBvh.attributes.position.array, before);
  const mat = new THREE.MeshBasicMaterial();
  const plain = new THREE.Mesh(geoPlain, mat);
  const fast = new THREE.Mesh(geoBvh, mat);
  plain.position.set(5, 0, -3); fast.position.set(5, 0, -3);
  plain.rotation.y = 0.4; fast.rotation.y = 0.4;
  plain.updateMatrixWorld(); fast.updateMatrixWorld();
  // Mesh.prototype.raycast ya está parcheado: sin árbol, `plain` usa el recorrido normal triángulo por triángulo
  const rc = new THREE.Raycaster();
  let hits = 0;
  for (let i = 0; i < 200; i++) {
    const a = i * 0.731;
    rc.set(new THREE.Vector3(Math.sin(a) * 4, 1.5, Math.cos(a) * 4), new THREE.Vector3(Math.cos(a * 1.3), -0.1, Math.sin(a * 1.7)).normalize());
    rc.far = 30;
    const a1 = rc.intersectObject(plain, false);
    const a2 = rc.intersectObject(fast, false);
    assert.equal(a1.length > 0, a2.length > 0, `rayo ${i}`);
    if (a1.length) { hits++; assert.ok(Math.abs(a1[0].distance - a2[0].distance) < 1e-4, `rayo ${i}`); }
  }
  assert.ok(hits > 50, `impactos: ${hits}`);
});

test('raycastAccel: refit tras colapsar vértices (ventana rota) deja de bloquear', () => {
  const geo = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  ensureBoundsTree(geo);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.updateMatrixWorld();
  const rc = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
  assert.equal(rc.intersectObject(mesh).length > 0, true);
  geo.attributes.position.array.fill(0);
  geo.attributes.position.needsUpdate = true;
  refitBoundsTree(geo);
  assert.equal(rc.intersectObject(mesh).length, 0);
});

test('raycastAccel: árboles temporales para medir un modelo (armas del suelo, weaponAnchors): mismo resultado y se liberan', () => {
  // Arma de prueba: cajón, cañón y riel, con muchos triángulos (como los GLB del arsenal)
  const gun = new THREE.Group();
  const add = (g, x, y, z) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial()); m.position.set(x, y, z); gun.add(m); return m; };
  add(new THREE.BoxGeometry(0.05, 0.08, 0.4, 8, 8, 40), 0, 0, 0.1);
  add(new THREE.CylinderGeometry(0.01, 0.01, 0.4, 24, 20).rotateX(Math.PI / 2), 0, 0.02, 0.45);
  const rail = add(new THREE.BoxGeometry(0.02, 0.01, 0.2, 4, 2, 20), 0, 0.045, 0.05);
  // Una geometría que ya traía su árbol (rayos de cámara) lo conserva
  ensureBoundsTree(rail.geometry);
  const railTree = rail.geometry.boundsTree;
  const plain = measureWeapon(gun, 'assault_rifle');
  let during = 0;
  const fast = withTempBoundsTrees(gun, () => {
    gun.traverse((o) => { if (o.isMesh && o.geometry.boundsTree) during++; });
    return measureWeapon(gun, 'assault_rifle');
  });
  assert.equal(during, 3, 'todas las mallas con árbol mientras se mide');
  assert.deepEqual(JSON.parse(JSON.stringify(fast)), JSON.parse(JSON.stringify(plain)));
  gun.traverse((o) => { if (o.isMesh && o !== rail) assert.equal(o.geometry.boundsTree, null, 'el árbol temporal se libera'); });
  assert.equal(rail.geometry.boundsTree, railTree, 'el árbol que ya estaba se queda');
  // Aunque la medida falle, se liberan
  assert.throws(() => withTempBoundsTrees(gun, () => { throw new Error('x'); }), /x/);
  gun.traverse((o) => { if (o.isMesh && o !== rail) assert.equal(o.geometry.boundsTree, null); });
});

/**
 * Trabajador de mentira con el mismo trato que el de three-mesh-bvh (generateMeshBVH.worker.js): recibe copias de
 * posiciones e índice y contesta, en otra vuelta del bucle, con el árbol serializado.
 */
function fakeBvhWorker() {
  const w = {
    posted: 0,
    onmessage: null,
    onerror: null,
    postMessage({ index, position, normalized, options }) {
      w.posted++;
      setTimeout(() => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(position, 3, normalized));
        if (index) geo.setIndex(new THREE.BufferAttribute(index, 1));
        for (const g of options.groups) geo.addGroup(g.start, g.count, g.materialIndex);
        const serialized = MeshBVH.serialize(new MeshBVH(geo, options), { cloneBuffers: false });
        w.onmessage({ data: { error: null, serialized, position, progress: 1 } });
      }, 5);
    },
    terminate() {}
  };
  return w;
}

test('raycastAccel: el árbol armado en el hilo da los mismos impactos y no toca la geometría', async () => {
  setBoundsTreeWorkerFactory(fakeBvhWorker);
  try {
    const geoSync = bigMergedGeometry();
    const geoAsync = bigMergedGeometry();
    const before = geoAsync.attributes.position.array.slice();
    ensureBoundsTree(geoSync);
    const pending = buildBoundsTreeInWorker(geoAsync);
    assert.equal(geoAsync.boundsTree, undefined, 'mientras llega, sin árbol (rayo normal)');
    assert.equal(await pending, true);
    assert.ok(geoAsync.boundsTree, 'árbol puesto');
    assert.equal(geoAsync.index, null, 'sin índice agregado (indirect)');
    assert.deepEqual(geoAsync.attributes.position.array, before);
    const mat = new THREE.MeshBasicMaterial();
    const m1 = new THREE.Mesh(geoSync, mat);
    const m2 = new THREE.Mesh(geoAsync, mat);
    m1.updateMatrixWorld(); m2.updateMatrixWorld();
    const rc = new THREE.Raycaster();
    let hits = 0;
    for (let i = 0; i < 200; i++) {
      const a = i * 0.731;
      rc.set(new THREE.Vector3(Math.sin(a) * 4, 1.5, Math.cos(a) * 4), new THREE.Vector3(Math.cos(a * 1.3), -0.1, Math.sin(a * 1.7)).normalize());
      rc.far = 30;
      const a1 = rc.intersectObject(m1, false);
      const a2 = rc.intersectObject(m2, false);
      assert.equal(a1.length > 0, a2.length > 0, `rayo ${i}`);
      if (a1.length) { hits++; assert.ok(Math.abs(a1[0].distance - a2[0].distance) < 1e-4, `rayo ${i}`); }
    }
    assert.ok(hits > 50, `impactos: ${hits}`);

    // Con índice y con grupos (dos materiales): también llega
    const box = new THREE.BoxGeometry(2, 2, 2);
    assert.equal(await buildBoundsTreeInWorker(box), true);
    const mb = new THREE.Mesh(box, mat);
    mb.updateMatrixWorld();
    rc.set(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
    assert.ok(Math.abs(rc.intersectObject(mb)[0].distance - 4) < 1e-4);
  } finally {
    setBoundsTreeWorkerFactory(() => null);
  }
});

test('raycastAccel: vértices movidos o árbol armado a mano mientras el hilo trabaja', async () => {
  setBoundsTreeWorkerFactory(fakeBvhWorker);
  try {
    // Ventana rota antes de que llegue el árbol: al llegar se reajusta y ya no bloquea
    const geo = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const pending = buildBoundsTreeInWorker(geo);
    geo.attributes.position.array.fill(0);
    refitBoundsTree(geo);
    assert.equal(await pending, true);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    mesh.updateMatrixWorld();
    const rc = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
    assert.equal(rc.intersectObject(mesh).length, 0);

    // Armado en el acto (flushBoundsTrees) mientras el hilo trabaja: se queda el que ya estaba
    const geo2 = bigMergedGeometry();
    const p2 = buildBoundsTreeInWorker(geo2);
    ensureBoundsTree(geo2);
    const tree = geo2.boundsTree;
    assert.equal(await p2, true);
    assert.equal(geo2.boundsTree, tree);
  } finally {
    setBoundsTreeWorkerFactory(() => null);
  }
});

test('raycastAccel: sin hilo (no hay Worker o falla al cargar) avisa para volver al armado normal', async () => {
  setBoundsTreeWorkerFactory(() => null);
  assert.equal(boundsTreeWorkerAvailable(), false);
  assert.equal(await buildBoundsTreeInWorker(bigMergedGeometry()), false);

  // El trabajador existe pero falla (el archivo no cargó): lo pendiente se devuelve sin árbol y no se reintenta
  const broken = { onmessage: null, onerror: null, postMessage() { setTimeout(() => broken.onerror({ message: 'no cargó' }), 5); }, terminate() {} };
  setBoundsTreeWorkerFactory(() => broken);
  const warn = console.warn;
  console.warn = () => {};
  try {
    const g1 = bigMergedGeometry();
    const g2 = bigMergedGeometry();
    const r = await Promise.all([buildBoundsTreeInWorker(g1), buildBoundsTreeInWorker(g2)]);
    assert.deepEqual(r, [false, false]);
    assert.equal(g1.boundsTree, undefined);
    assert.equal(boundsTreeWorkerAvailable(), false);
    ensureBoundsTree(g1);
    assert.ok(g1.boundsTree, 'el armado normal sigue sirviendo');
  } finally {
    console.warn = warn;
    setBoundsTreeWorkerFactory(() => null);
  }
});
