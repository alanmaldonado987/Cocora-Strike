// client/js/world/raycastAccel.js
// Rayos del cliente acelerados con three-mesh-bvh: cada geometría que bloquea la cámara en 3ra persona lleva un
// árbol de cajas (BVH) y el Raycaster de three lo recorre en vez de probar triángulo por triángulo. En el pueblo,
// un rayo de cámara recorría 20 000-90 000 triángulos (1-7 ms por fotograma); con el árbol son microsegundos.
// `indirect: true` no toca la geometría que se dibuja (no reordena ni agrega índice).

import * as THREE from 'three';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';

let installed = false;

/** Activa el raycast acelerado en todas las mallas (sin árbol, cada malla usa el raycast normal). */
export function installAcceleratedRaycast() {
  if (installed) return;
  installed = true;
  THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
  THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

/**
 * Construye el árbol de la geometría si aún no lo tiene.
 * @param {THREE.BufferGeometry} geometry
 */
export function ensureBoundsTree(geometry) {
  installAcceleratedRaycast();
  const g = /** @type {any} */ (geometry);
  if (!g.boundsTree && g.attributes.position) g.computeBoundsTree({ indirect: true });
}

/**
 * Ejecuta `fn` con un árbol en cada malla de `root` que no lo tenga y los libera al terminar (aunque falle). Para
 * medidas de una vez con muchos rayos contra un modelo (weaponAnchors.measureWeapon: M2 .50 ~1 s sin árbol en la Iris
 * Xe, 15 ms con él; las armas del suelo con mira al empezar la partida sumaban 3-5 s); los que ya estaban se quedan.
 * @template T
 * @param {THREE.Object3D} root
 * @param {() => T} fn
 * @returns {T}
 */
export function withTempBoundsTrees(root, fn) {
  /** @type {any[]} */
  const made = [];
  root.traverse((o) => {
    const g = /** @type {any} */ (o).geometry;
    if (!(/** @type {any} */ (o).isMesh) || !g?.attributes?.position || g.boundsTree) return;
    ensureBoundsTree(g);
    made.push(g);
  });
  try {
    return fn();
  } finally {
    for (const g of made) g.disposeBoundsTree?.();
  }
}

/**
 * Reajusta el árbol tras mover vértices (p. ej. al romper una ventana de un lote).
 * @param {THREE.BufferGeometry} geometry
 */
export function refitBoundsTree(geometry) {
  const g = /** @type {any} */ (geometry);
  if (g.boundsTree) g.boundsTree.refit();
  else if (building.has(g)) moved.add(g); // el árbol que viene del hilo se armó con los vértices de antes
}

// ==================== ÁRBOLES EN UN HILO APARTE ====================
// Armar el árbol de una geometría grande no se puede partir: en el hilo principal eran tareas de ~1 s al entrar a la
// partida (2,5 s en total en el Cocora). El trabajador es el que trae three-mesh-bvh ya empaquetado con three (un
// trabajador no ve el importmap de la página); lo sirve server/index.js en /vendor/three-mesh-bvh-workers. Recibe una
// copia de posiciones e índice y devuelve el árbol; la geometría que se dibuja no cambia (`indirect`).
const WORKER_URL = '/vendor/three-mesh-bvh-workers/generateMeshBVH.bundled.worker.js';
/** @type {() => any} */
let createWorker = () => (typeof Worker === 'function' ? new Worker(WORKER_URL) : null);
/** @type {any} */
let worker = null;
let workerFailed = false;
/** @type {{ g: any, resolve: (ok: boolean) => void }[]} */
const jobs = [];
/** @type {{ g: any, resolve: (ok: boolean) => void } | null} */
let current = null;
/** Geometrías con el árbol armándose en el hilo y, de esas, las que movieron vértices entretanto. */
const building = new WeakSet();
const moved = new WeakSet();

/** Otro creador de trabajadores (pruebas en Node, donde no hay `Worker`); olvida el trabajador anterior. */
export function setBoundsTreeWorkerFactory(factory) {
  createWorker = factory;
  worker = null;
  workerFailed = false;
}

/** ¿Se pueden armar árboles en un hilo aparte? Si no (o si el trabajador falló al cargar), queda el armado normal. */
export function boundsTreeWorkerAvailable() {
  if (workerFailed) return false;
  if (!worker) {
    try {
      worker = createWorker();
    } catch {
      worker = null;
    }
    if (!worker) {
      workerFailed = true;
      return false;
    }
    worker.onmessage = onWorkerMessage;
    worker.onerror = onWorkerError;
  }
  return true;
}

function finish(ok) {
  const job = current;
  current = null;
  if (job) {
    building.delete(job.g);
    job.resolve(ok);
  }
  pump();
}

function onWorkerMessage({ data }) {
  const job = current;
  if (!job || !data || (!data.serialized && !data.error)) return; // aviso de avance
  const g = job.g;
  let ok = false;
  // Con árbol ya puesto (flushBoundsTrees lo armó entretanto) el del hilo se descarta
  if (g.boundsTree) ok = true;
  else if (data.serialized) {
    try {
      g.boundsTree = MeshBVH.deserialize(data.serialized, g, { setIndex: false });
      if (moved.has(g)) g.boundsTree.refit();
      ok = true;
    } catch (err) {
      console.warn('[raycastAccel] árbol del hilo no válido:', err);
    }
  }
  moved.delete(g);
  finish(ok);
}

function onWorkerError(err) {
  // No cargó o se cayó: no se vuelve a intentar y lo pendiente vuelve al armado normal (quien llama)
  console.warn('[raycastAccel] sin hilo para los árboles de rayos:', err?.message || err);
  workerFailed = true;
  try { worker?.terminate?.(); } catch { /* ya no está */ }
  worker = null;
  const waiting = jobs.splice(0);
  finish(false);
  for (const job of waiting) {
    building.delete(job.g);
    job.resolve(false);
  }
}

function pump() {
  while (!current && jobs.length > 0) {
    const job = /** @type {{ g: any, resolve: (ok: boolean) => void }} */ (jobs.shift());
    const g = job.g;
    const pos = g.attributes?.position;
    if (g.boundsTree || !pos) {
      building.delete(g);
      job.resolve(Boolean(g.boundsTree));
      continue;
    }
    if (!worker) {
      building.delete(g);
      job.resolve(false);
      continue;
    }
    const position = pos.array.slice();
    const index = g.index ? g.index.array.slice() : null;
    current = job;
    worker.postMessage({
      index,
      position,
      normalized: pos.normalized,
      options: { indirect: true, groups: g.groups.map((gr) => ({ ...gr })) }
    }, index ? [position.buffer, index.buffer] : [position.buffer]);
  }
}

/**
 * Arma el árbol de la geometría en el hilo aparte, de una en una. Mientras llega, el rayo usa el recorrido normal.
 * @param {THREE.BufferGeometry} geometry
 * @returns {Promise<boolean>} true con el árbol puesto; false si no se pudo por el hilo (queda sin árbol: ensureBoundsTree)
 */
export function buildBoundsTreeInWorker(geometry) {
  installAcceleratedRaycast();
  const g = /** @type {any} */ (geometry);
  if (g.boundsTree) return Promise.resolve(true);
  const pos = g.attributes?.position;
  // Posiciones intercaladas o de otro tamaño: el trabajador espera un arreglo propio de 3 por vértice
  if (!pos || pos.isInterleavedBufferAttribute || pos.itemSize !== 3 || !boundsTreeWorkerAvailable()) return Promise.resolve(false);
  building.add(g);
  return new Promise((resolve) => {
    jobs.push({ g, resolve });
    pump();
  });
}
