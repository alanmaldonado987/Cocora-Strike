// client/js/world/windowBatch.js
// Ventanas rompibles agrupadas: todas las piezas de las ventanas de una misma zona de 64 m que comparten
// material se dibujan en UNA malla (antes cada ventana eran 14 mallas: unas 1 300 llamadas de dibujo solo en
// ventanas al mirar el pueblo). Romper una ventana colapsa sus vértices en un punto (triángulos de área cero,
// que la GPU descarta); reponerla copia de vuelta las posiciones originales.

import * as THREE from 'three';
import { refitBoundsTree } from './raycastAccel.js';
import {
  consolidationKey,
  getConsolidatedMaterial,
  bakeMaterialAttributes
} from './materialConsolidation.js';

const CELL = 128;

/** Materiales iguales creados por separado (p. ej. el marco de cada ventana) se tratan como uno solo. */
function materialKey(m) {
  return [
    m.type,
    m.color ? m.color.getHexString() : '',
    m.map ? m.map.uuid : '',
    m.roughness,
    m.metalness,
    m.transparent,
    m.opacity,
    m.side,
    m.depthWrite,
    m.emissive ? m.emissive.getHexString() : '',
    m.vertexColors
  ].join('|');
}

export class WindowBatcher {
  /** @param {THREE.Object3D} root grupo donde se añaden las mallas agrupadas (structuresGroup, en el origen) */
  constructor(root) {
    this.root = root;
    this.buckets = new Map();
    this.materials = new Map();
    this.ranges = new Map(); // id -> [{ bucket, start, count }]
    this.visible = new Map(); // id -> bool
    this.meshes = [];
  }

  /**
   * Toma las mallas de una ventana (grupo sin padre, con su posición/rotación ya puestas) y las reparte en lotes.
   * @param {string | number} id
   * @param {THREE.Object3D} group
   */
  add(id, group) {
    group.updateMatrixWorld(true);
    const list = [];
    group.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const src = Array.isArray(o.material) ? o.material[0] : o.material;
      // Materiales que solo difieren en color/rugosidad/metalicidad comparten lote (valores por vértice)
      const ck = consolidationKey(src);
      const mk = ck ?? materialKey(src);
      let mat = this.materials.get(mk);
      if (!mat) {
        mat = ck ? getConsolidatedMaterial(src, ck, this.materials) : src;
        this.materials.set(mk, mat);
      }
      const e = o.matrixWorld.elements;
      const cell = Math.floor(e[12] / CELL) + ':' + Math.floor(e[14] / CELL);
      const noCameraBlock = Boolean(o.userData.noCameraBlock);
      const key = [cell, mk, o.castShadow, o.receiveShadow, noCameraBlock].join('|');
      let b = this.buckets.get(key);
      if (!b) {
        b = { material: mat, castShadow: o.castShadow, receiveShadow: o.receiveShadow, noCameraBlock, parts: [], vertexCount: 0 };
        this.buckets.set(key, b);
      }
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      if (ck) bakeMaterialAttributes(g, src);
      list.push({ bucket: b, start: b.vertexCount, count: g.attributes.position.count });
      b.parts.push(g);
      b.vertexCount += g.attributes.position.count;
      o.geometry.dispose();
    });
    this.ranges.set(id, list);
    this.visible.set(id, true);
  }

  /** Crea una malla por lote y la añade a root. Llamar una vez, después de añadir todas las ventanas. */
  build() {
    for (const b of this.buckets.values()) {
      const names = Object.keys(b.parts[0].attributes).filter((n) => b.parts.every((g) => g.attributes[n]));
      const geo = new THREE.BufferGeometry();
      for (const n of names) {
        const first = b.parts[0].attributes[n];
        const out = new first.array.constructor(b.vertexCount * first.itemSize); // colores Uint16 normalizados incluidos
        let offset = 0;
        for (const g of b.parts) {
          out.set(g.attributes[n].array, offset);
          offset += g.attributes[n].array.length;
        }
        const attr = new THREE.BufferAttribute(out, first.itemSize, first.normalized);
        if (n === 'position') attr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute(n, attr);
      }
      for (const g of b.parts) g.dispose();
      b.parts = null;
      geo.computeBoundingBox();
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, b.material);
      mesh.castShadow = b.castShadow;
      mesh.receiveShadow = b.receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      // Ya está agrupada: que mergeStaticStructures no la vuelva a fusionar (perdería los rangos de cada ventana)
      mesh.userData.keepSeparate = true;
      if (b.noCameraBlock) mesh.userData.noCameraBlock = true;
      mesh.name = 'windowBatch';
      b.mesh = mesh;
      b.position = geo.attributes.position;
      b.original = geo.attributes.position.array.slice();
      this.root.add(mesh);
      this.meshes.push(mesh);
    }
  }

  /**
   * Muestra u oculta una ventana (rota = oculta). No hace nada si ya está en ese estado.
   * @param {string | number} id
   * @param {boolean} visible
   */
  setVisible(id, visible) {
    const list = this.ranges.get(id);
    if (!list || this.visible.get(id) === visible) return;
    this.visible.set(id, visible);
    for (const r of list) {
      const attr = r.bucket.position;
      const arr = attr.array;
      const orig = r.bucket.original;
      const s = r.start * 3;
      const e = (r.start + r.count) * 3;
      if (visible) {
        arr.set(orig.subarray(s, e), s);
      } else {
        const x = orig[s];
        const y = orig[s + 1];
        const z = orig[s + 2];
        for (let i = s; i < e; i += 3) {
          arr[i] = x;
          arr[i + 1] = y;
          arr[i + 2] = z;
        }
      }
      attr.addUpdateRange(s, e - s);
      attr.needsUpdate = true;
      // El árbol del rayo de cámara debe seguir a los vértices: un marco roto ya no bloquea la cámara
      refitBoundsTree(r.bucket.mesh.geometry);
    }
  }

  /** @param {string | number} id */
  isVisible(id) {
    return this.visible.get(id) === true;
  }
}
