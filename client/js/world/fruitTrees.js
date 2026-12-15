// client/js/world/fruitTrees.js
// Racimos de los árboles con fruta del Gran Malecón (uva de playa, shared/fruitTrees.js): uvas moradas y verdes colgando
// de las ramas bajas, en un InstancedMesh (una llamada de dibujo). El servidor dice cuántos quedan en cada árbol; aquí
// se dibujan, se esconden al comerlos o al derribar el árbol, y se busca el más cercano para el aviso de la tecla E.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FRUIT_TREE, isFruitTree, fruitClusterOffsets, fruitReachable } from '/shared/fruitTrees.js';

/** Racimo: uvas (esferas) en forma de cono colgante, con su tallo. */
function clusterGeometry() {
  const parts = [];
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const grape = new THREE.IcosahedronGeometry(0.045, 1);
  const rows = [[0, 6, 0.07], [-0.07, 5, 0.06], [-0.13, 4, 0.05], [-0.19, 3, 0.035], [-0.24, 1, 0]];
  for (const [y, n, r] of rows) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.5;
      const g = grape.clone();
      g.translate(Math.cos(a) * r, y, Math.sin(a) * r);
      // color por uva: moradas maduras y alguna verde
      const ripe = rnd() < 0.82;
      const c = new THREE.Color(ripe ? '#4a1d5c' : '#7d9a3a').multiplyScalar(0.85 + rnd() * 0.3);
      const col = new Float32Array(g.attributes.position.count * 3);
      for (let k = 0; k < col.length; k += 3) col.set([c.r, c.g, c.b], k);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.push(g);
    }
  }
  const stem = new THREE.CylinderGeometry(0.008, 0.012, 0.14, 4);
  stem.translate(0, 0.1, 0);
  const sc = new Float32Array(stem.attributes.position.count * 3);
  for (let k = 0; k < sc.length; k += 3) sc.set([0.35, 0.26, 0.12], k);
  stem.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  parts.push(stem);
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false);
  for (const p of parts) p.dispose();
  grape.dispose();
  merged.computeVertexNormals();
  return merged;
}

/**
 * @param {THREE.Object3D} parent
 * @param {any} map mapData (maleconTrees, getGroundHeightAt)
 */
export function createFruitTrees(parent, map) {
  const trees = (map?.maleconTrees || []).filter((t) => isFruitTree(t) && !t.destroyed);
  if (!trees.length) return null;
  const n = trees.length * FRUIT_TREE.maxFruits;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.InstancedMesh(clusterGeometry(), mat, n);
  mesh.name = 'MaleconFruitClusters';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  /** @type {Map<number, { tree: any, base: number, mats: THREE.Matrix4[], fruits: number }>} */
  const byId = new Map();
  trees.forEach((tree, i) => {
    const groundY = map.getGroundHeightAt ? map.getGroundHeightAt(tree.x, tree.z, (tree.y ?? 0) + 2) : tree.y || 0;
    const mats = fruitClusterOffsets(tree).map((o, k) => {
      dummy.position.set(tree.x + o.dx, groundY + o.dy, tree.z + o.dz);
      dummy.rotation.set(0, (tree.id + k) * 1.3, 0);
      dummy.scale.setScalar(1.15);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    });
    const entry = { tree: { ...tree, y: groundY }, base: i * FRUIT_TREE.maxFruits, mats, fruits: tree.fruits ?? FRUIT_TREE.maxFruits };
    byId.set(tree.id, entry);
    apply(entry);
  });
  mesh.instanceMatrix.needsUpdate = true;
  parent.add(mesh);

  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  function apply(entry) {
    for (let k = 0; k < FRUIT_TREE.maxFruits; k++) mesh.setMatrixAt(entry.base + k, k < entry.fruits ? entry.mats[k] : zero);
  }

  return {
    mesh,
    /** Racimos que quedan en el árbol (lo dice el servidor). */
    setCount(treeId, fruits) {
      const e = byId.get(treeId);
      if (!e) return;
      e.fruits = Math.max(0, Math.min(FRUIT_TREE.maxFruits, fruits | 0));
      apply(e);
      mesh.instanceMatrix.needsUpdate = true;
    },
    /** Estado al empezar: todos llenos salvo los de la lista [treeId, racimos] (y sin los árboles ya derribados). */
    sync(list, destroyedIds = null) {
      for (const e of byId.values()) {
        e.fruits = destroyedIds?.has?.(e.tree.id) ? 0 : FRUIT_TREE.maxFruits;
        apply(e);
      }
      for (const [id, f] of list || []) {
        const e = byId.get(id);
        if (e) {
          e.fruits = f;
          apply(e);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    /** El árbol con fruta al alcance más cercano a (px, py, pz), o null. */
    findNearby(px, py, pz) {
      let best = null;
      let bestD = Infinity;
      for (const e of byId.values()) {
        if (e.fruits <= 0) continue;
        const d = Math.hypot(px - e.tree.x, pz - e.tree.z);
        if (d < bestD && fruitReachable(e.tree, px, py, pz)) {
          bestD = d;
          best = e;
        }
      }
      if (!best) return null;
      return {
        kind: 'fruit',
        id: best.tree.id,
        x: best.tree.x,
        y: best.tree.y + 1.8,
        z: best.tree.z,
        promptText: `[E] COMER UVAS DE PLAYA (+${FRUIT_TREE.heal} VIDA)`
      };
    },
    dispose() {
      parent.remove(mesh);
      mesh.geometry.dispose();
      mat.dispose();
    }
  };
}
