// client/js/world/bridges.js
// Puentes destructibles en el cliente (shared/map/bridges.js, server/room/bridges.js): el modelo de cada puente se parte
// en sus tramos (los triángulos de cada malla por su posición a lo largo del puente); cuando el servidor avisa que cayó
// un tramo, se esconde esa parte, sus tablones caen al río y en el mapa local se apaga su colisión y su piso.
// Mixin de VoxelWorld (usa `this` como el mundo).

import * as THREE from 'three';
import { BRIDGE_SECTIONS, bridgeSectionOfX, resetBridgeDamage, setBridgeSectionBroken } from '/shared/map/bridges.js';

/** Tablones que caen por cada malla del tramo que se rompe (como mucho). */
const PLANKS_PER_SECTION = 10;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

export const bridgeMethods = {
  /**
   * Parte el modelo del puente `bi` en sus tramos. Cada malla se reemplaza por una por tramo (misma geometría con los
   * índices de sus triángulos), guardadas en this.bridgeSections[bi][k].
   */
  setupBridgeSections(model, bi) {
    const br = this.mapData?.bridges?.[bi];
    if (!br) return;
    this.bridgeSections ??= [];
    const sections = Array.from({ length: BRIDGE_SECTIONS }, () => []);
    model.updateMatrixWorld(true);
    const meshes = [];
    model.traverse((o) => {
      if (o.isMesh) meshes.push(o);
    });
    for (const mesh of meshes) {
      const g = mesh.geometry;
      const pos = g.attributes.position;
      const index = g.index ? g.index.array : null;
      const triCount = index ? index.length / 3 : pos.count / 3;
      const buckets = Array.from({ length: BRIDGE_SECTIONS }, () => []);
      for (let t = 0; t < triCount; t++) {
        const i0 = index ? index[t * 3] : t * 3;
        const i1 = index ? index[t * 3 + 1] : t * 3 + 1;
        const i2 = index ? index[t * 3 + 2] : t * 3 + 2;
        _a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
        _b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
        _c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
        const k = bridgeSectionOfX(br.x, br.sectionLen, (_a.x + _b.x + _c.x) / 3);
        buckets[k].push(i0, i1, i2);
      }
      const parent = mesh.parent;
      buckets.forEach((idx, k) => {
        if (!idx.length) return;
        const sg = new THREE.BufferGeometry();
        for (const name of Object.keys(g.attributes)) sg.setAttribute(name, g.attributes[name]);
        sg.setIndex(idx);
        sg.computeBoundingSphere();
        sg.computeBoundingBox();
        const sm = new THREE.Mesh(sg, mesh.material);
        sm.name = `${mesh.name}_tramo${k}`;
        sm.castShadow = mesh.castShadow;
        sm.receiveShadow = mesh.receiveShadow;
        sm.matrixAutoUpdate = false;
        sm.matrix.copy(mesh.matrix);
        parent.add(sm);
        sm.updateMatrixWorld(true);
        sections[k].push(sm);
      });
      mesh.removeFromParent();
    }
    this.bridgeSections[bi] = sections;
  },

  /** Cayeron tramos de un puente: { bridge, sections, x, y, z }. `animate`: tablones cayendo (no al sincronizar). */
  applyBridgeDamage(data, animate = true) {
    const bi = data.bridge;
    const br = this.mapData?.bridges?.[bi];
    for (const k of data.sections || []) {
      if (br?.broken?.[k] && !animate) continue;
      if (this.mapData) setBridgeSectionBroken(this.mapData, bi, k, true);
      const meshes = this.bridgeSections?.[bi]?.[k] || [];
      for (const m of meshes) {
        if (!m.visible) continue;
        m.visible = false;
        if (animate) this.spawnBridgePlanks(m, data);
      }
    }
  },

  /** Tablones del tramo caído: cajas del tamaño de la malla con su material, que caen y se quedan en el lecho. */
  spawnBridgePlanks(mesh, blast) {
    if (!this.spawnDebrisPiece || !mesh.geometry.boundingBox) return;
    const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    const size = box.getSize(new THREE.Vector3());
    if (size.x * size.z < 0.3) return;
    const n = Math.min(PLANKS_PER_SECTION, Math.max(2, Math.round(size.x * size.z / 3)));
    const geo = new THREE.BoxGeometry(Math.min(2.2, size.x / 2 + 0.2), 0.16, Math.min(0.5, size.z / 3 + 0.1));
    const center = new THREE.Vector3((blast.x ?? box.min.x), (blast.y ?? box.max.y), (blast.z ?? box.min.z));
    for (let i = 0; i < n; i++) {
      const p = new THREE.Vector3(
        box.min.x + Math.random() * size.x,
        box.min.y + Math.random() * size.y,
        box.min.z + Math.random() * size.z
      );
      const away = p.clone().sub(center);
      away.y = 0;
      const d = Math.max(0.5, away.length());
      away.divideScalar(d).multiplyScalar(2 + Math.random() * 3);
      const vel = new THREE.Vector3(away.x, 1 + Math.random() * 3, away.z);
      this.spawnDebrisPiece(geo, mesh.material, p, vel, true, null, true);
    }
  },

  /** Estado de los puentes al entrar a la partida: todos enteros y luego los tramos caídos [[puente, [tramos]]]. */
  syncBridgeDamage(list = []) {
    if (this.mapData) resetBridgeDamage(this.mapData);
    for (const sections of this.bridgeSections || []) {
      for (const meshes of sections || []) for (const m of meshes) m.visible = true;
    }
    for (const [bridge, sections] of list) this.applyBridgeDamage({ bridge, sections }, false);
  }
};
