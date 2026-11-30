// client/js/world/grenades.js
// Granadas en vuelo del lado del cliente: cada GRENADE_THROWN se simula con la MISMA física que el servidor
// (shared/grenade.js, paso fijo) y se dibuja con el modelo del botín (mismo material ya compilado al empezar la
// partida: sin tirón de shader al lanzar la primera). GRENADE_EXPLODED la retira; el efecto lo pone main.js.

import * as THREE from 'three';
import { GRENADE_CONFIG, stepGrenade } from '/shared/grenade.js';
import { LOOT_TYPES } from '/shared/mapData.js';
import { createCocoraModel } from './cocoraAssets.js';

/** Pasos de simulación como máximo por fotograma (tras una pausa larga no se congela intentando alcanzar). */
const MAX_STEPS_PER_FRAME = 12;
/** Si no llega la explosión (paquete perdido), la granada se retira igual pasado este margen. */
const ORPHAN_MARGIN_MS = 2500;

export class GrenadeView {
  /**
   * @param {THREE.Object3D} parent
   * @param {any} world mundo del cliente (mapData con física y materiales del botín)
   */
  constructor(parent, world) {
    this.parent = parent;
    this.world = world;
    this.items = new Map();
    this.pool = [];
    this._accent = new THREE.Color(LOOT_TYPES.grenade?.color || '#65a30d');
  }

  _acquireMesh() {
    const pooled = this.pool.pop();
    if (pooled) return pooled;
    let mesh = createCocoraModel('grenade');
    if (mesh) {
      mesh.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = false;
        if (this.world._lootLitMaterial) child.material = this.world._lootLitMaterial('grenade', 'grenade', child.material, this._accent);
      });
    } else {
      mesh = new THREE.Mesh(
        new THREE.SphereGeometry(GRENADE_CONFIG.radius, 10, 8),
        new THREE.MeshStandardMaterial({ color: '#3f4f1e', roughness: 0.7 })
      );
    }
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.name = 'grenade';
    return holder;
  }

  spawn(data, now = performance.now()) {
    if (this.items.has(data.id)) return;
    const mesh = this._acquireMesh();
    const g = { x: data.x, y: data.y, z: data.z, vx: data.vx, vy: data.vy, vz: data.vz, resting: false };
    mesh.position.set(g.x, g.y, g.z);
    mesh.visible = true;
    this.parent.add(mesh);
    this.items.set(data.id, { g, mesh, acc: 0, spin: 0, expiresAt: now + (data.fuseLeftMs || GRENADE_CONFIG.fuseMs) + ORPHAN_MARGIN_MS });
  }

  /** Quita la granada; devuelve su última posición simulada (o null). */
  remove(id) {
    const it = this.items.get(id);
    if (!it) return null;
    this.items.delete(id);
    it.mesh.removeFromParent();
    this.pool.push(it.mesh);
    return it.g;
  }

  update(dt, now = performance.now()) {
    if (this.items.size === 0) return;
    const map = this.world.mapData;
    const step = GRENADE_CONFIG.stepDt;
    for (const [id, it] of this.items) {
      if (now > it.expiresAt) {
        this.remove(id);
        continue;
      }
      it.acc += dt;
      let n = 0;
      while (it.acc >= step && n < MAX_STEPS_PER_FRAME) {
        if (map) stepGrenade(map, it.g);
        it.acc -= step;
        n++;
      }
      if (n === MAX_STEPS_PER_FRAME) it.acc = 0;
      const g = it.g;
      it.mesh.position.set(g.x, g.y, g.z);
      if (!g.resting) {
        const speed = Math.hypot(g.vx, g.vy, g.vz);
        it.spin += speed * dt * 2.2;
        it.mesh.rotation.set(it.spin, Math.atan2(g.vx, g.vz), 0);
      }
    }
  }

  clear() {
    for (const id of [...this.items.keys()]) this.remove(id);
  }
}
