// client/js/world/giftBatch.js
// Regalos del evento de Navidad instanciados. Todo el botín del mapa sale de regalos (rust/cocora-sala/src/botin.rs): unos 170,
// cada uno con 5-6 mallas y 4.5-9 mil triángulos, más su brillo en el suelo. Con 30-40 regalos a la vista eran 200-300
// llamadas de dibujo. Aquí cada modelo (4 cerrados y 4 abiertos) va fundido en una malla con el color por vértice
// (eventModels.giftTemplate) y todos los regalos de un modelo se dibujan en una llamada (InstancedMesh), con una versión
// simplificada a partir de GIFT_NEAR_DISTANCE m y nada más allá de la distancia del botín. Los brillos, en otra.
// Los regalos no se mueven hasta abrirse: las matrices se rehacen solo al cambiar algo o al moverse el jugador 2 m.
// Módulo hoja (solo THREE): se prueba en Node.

import * as THREE from 'three';

/** Hasta aquí (m) el regalo se dibuja con el modelo completo; más lejos, con el simplificado. */
export const GIFT_NEAR_DISTANCE = 25;
/** Margen (m) para no saltar de una versión a otra en el borde. */
export const GIFT_LOD_HYSTERESIS = 3;
/** Margen (m) para dejar de dibujar un regalo que ya se ve (como el resto del botín). */
export const GIFT_HIDE_HYSTERESIS = 5;
/** Tamaño del brillo del suelo respecto del de los demás objetos. */
const GLOW_SCALE = 1.3;

const _m = new THREE.Matrix4();
const _s = new THREE.Matrix4();
const _v = new THREE.Vector3();

/**
 * @typedef {{ geometry: THREE.BufferGeometry, material: THREE.Material }} GiftPart
 * @typedef {{ near: GiftPart[], far: GiftPart[] | null }} GiftTemplate
 * @typedef {{ key: string, opened: boolean, x: number, y: number, z: number, rotY: number, scale: number, lod: number }} GiftEntry
 */

export class GiftBatcher {
  /**
   * @param {THREE.Object3D} parent grupo del botín
   * @param {(key: string) => GiftTemplate | null} templateOf modelo fundido de un regalo (null si no cargó)
   * @param {{ geometry: THREE.BufferGeometry, material: THREE.Material } | null} glow brillo del suelo de los cerrados
   */
  constructor(parent, templateOf, glow) {
    this.parent = parent;
    this.templateOf = templateOf;
    this.glow = glow;
    /** @type {Map<string, GiftEntry>} */
    this.gifts = new Map();
    /** @type {Map<string, THREE.InstancedMesh>} lote por modelo, versión y parte */
    this.batches = new Map();
    /** @type {THREE.InstancedMesh | null} */
    this.glowMesh = null;
    this.dirty = true;
    this.timer = 0;
    this.vx = Infinity;
    this.vz = Infinity;
    this.maxD = -1;
  }

  /** Si hay modelo fundido para este regalo (si no, loot.js lo dibuja como antes). */
  canBatch(key) {
    return Boolean(key && this.templateOf(key));
  }

  /**
   * @param {string | number} id
   * @param {string} key modelo cerrado (regalo_N); abierto usa `${key}_abierto`
   */
  add(id, key, opened, x, y, z, rotY = 0, scale = 1) {
    this.gifts.set(String(id), { key, opened: Boolean(opened), x, y, z, rotY, scale: scale > 0 ? scale : 1, lod: -1 });
    this.ensureBatches(key);
    this.dirty = true;
  }

  /**
   * Lotes (vacíos) de las dos versiones del regalo cerrado y abierto, y el de los brillos: así el calentado de la GPU
   * (core/quality.js: queueMapWarmUp) compila sus programas antes de que se vea ninguno.
   * @param {string} key
   */
  ensureBatches(key) {
    for (const k of [key, `${key}_abierto`]) {
      const tpl = this.templateOf(k);
      if (!tpl) continue;
      tpl.near.forEach((part, i) => this.batchFor(`${k}|0|${i}`, part, true, 1));
      tpl.far?.forEach((part, i) => this.batchFor(`${k}|1|${i}`, part, false, 1));
    }
    if (this.glow && !this.glowMesh) this.glowFor(1);
  }

  has(id) {
    return this.gifts.has(String(id));
  }

  setOpened(id, opened = true) {
    const g = this.gifts.get(String(id));
    if (!g || g.opened === opened) return;
    g.opened = opened;
    this.dirty = true;
  }

  remove(id) {
    if (this.gifts.delete(String(id))) this.dirty = true;
  }

  clear() {
    this.gifts.clear();
    this.dirty = true;
  }

  /** Modelo que se dibuja ahora para un regalo. */
  modelKey(g) {
    return g.opened ? `${g.key}_abierto` : g.key;
  }

  /**
   * Lote de un modelo, versión y parte con sitio para `n` regalos (crece al doble cuando hace falta).
   * @param {string} id
   * @param {GiftPart} part
   * @param {boolean} near
   * @param {number} n
   */
  batchFor(id, part, near, n) {
    let mesh = this.batches.get(id);
    if (mesh && mesh.instanceMatrix.count >= n) return mesh;
    let cap = 16;
    while (cap < n) cap *= 2;
    if (mesh) {
      mesh.removeFromParent();
      mesh.dispose(); // solo sus búferes de instancias: geometría y material son de la plantilla
    }
    mesh = new THREE.InstancedMesh(part.geometry, part.material, cap);
    mesh.name = `regalos_${id}`;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // También los lejanos: la sombra del sol llega a 56 m y sin ella aparecía de golpe al pasar a la versión completa
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    this.parent.add(mesh);
    this.batches.set(id, mesh);
    return mesh;
  }

  /**
   * Rehace las listas de instancias si cambió algo, si el jugador se movió 2 m o cada 0.25 s.
   * @param {number} dt
   * @param {{ x: number, z: number } | null} viewer
   * @param {number} maxDistance distancia del botín (LOOT_VISIBLE_DISTANCE o la del alivio de rendimiento)
   * @returns {boolean} si se rehizo
   */
  update(dt, viewer, maxDistance) {
    this.timer -= dt;
    const vx = viewer ? viewer.x : 0;
    const vz = viewer ? viewer.z : 0;
    const moved = Math.abs(vx - this.vx) + Math.abs(vz - this.vz) > 2;
    if (!this.dirty && !moved && this.timer > 0 && maxDistance === this.maxD) return false;
    this.dirty = false;
    this.timer = 0.25;
    this.vx = vx;
    this.vz = vz;
    this.maxD = maxDistance;
    this.rebuild(viewer, maxDistance);
    return true;
  }

  /** @param {{ x: number, z: number } | null} viewer @param {number} maxDistance */
  rebuild(viewer, maxDistance) {
    // 1) Versión de cada regalo según la distancia (con histéresis)
    const lists = new Map();
    let glows = 0;
    for (const g of this.gifts.values()) {
      const tpl = this.templateOf(this.modelKey(g));
      const d = viewer ? Math.hypot(g.x - viewer.x, g.z - viewer.z) : 0;
      let lod;
      if (!tpl || d >= maxDistance + (g.lod >= 0 ? GIFT_HIDE_HYSTERESIS : 0)) lod = -1;
      else if (!tpl.far || d < GIFT_NEAR_DISTANCE + (g.lod === 0 ? GIFT_LOD_HYSTERESIS : 0)) lod = 0;
      else lod = 1;
      g.lod = lod;
      if (lod < 0) continue;
      const parts = lod === 0 ? tpl.near : tpl.far;
      for (let i = 0; i < parts.length; i++) {
        const id = `${this.modelKey(g)}|${lod}|${i}`;
        let list = lists.get(id);
        if (!list) lists.set(id, (list = { part: parts[i], near: lod === 0, gifts: [] }));
        list.gifts.push(g);
      }
      if (!g.opened) glows++;
    }
    // 2) Matrices de cada lote; los que quedan sin regalos se apagan
    for (const [id, mesh] of this.batches) {
      if (!lists.has(id)) {
        mesh.count = 0;
        mesh.visible = false;
      }
    }
    for (const [id, list] of lists) {
      const mesh = this.batchFor(id, list.part, list.near, list.gifts.length);
      const arr = mesh.instanceMatrix.array;
      for (let i = 0; i < list.gifts.length; i++) {
        const g = list.gifts[i];
        _m.makeRotationY(g.rotY);
        // (las cajitas de los arbolitos de las casas van a la mitad: item.scale del servidor)
        if (g.scale !== 1) _m.scale(_v.set(g.scale, g.scale, g.scale));
        _m.setPosition(g.x, g.y, g.z);
        _m.toArray(arr, i * 16);
      }
      this.commit(mesh, list.gifts.length);
    }
    // 3) Brillos de los regalos cerrados que se ven
    if (this.glow) {
      const arr = this.glowFor(glows).instanceMatrix.array;
      let n = 0;
      for (const g of this.gifts.values()) {
        if (g.lod < 0 || g.opened) continue;
        const gs = GLOW_SCALE * g.scale;
        _s.makeScale(gs, gs, gs);
        _m.makeTranslation(g.x, g.y + 0.02, g.z).multiply(_s);
        _m.toArray(arr, n * 16);
        n++;
      }
      this.commit(this.glowMesh, n);
    }
  }

  /** Lote de los brillos con sitio para . */
  glowFor(n) {
    if (this.glowMesh && this.glowMesh.instanceMatrix.count >= n) return this.glowMesh;
    let cap = 32;
    while (cap < n) cap *= 2;
    if (this.glowMesh) {
      this.glowMesh.removeFromParent();
      this.glowMesh.dispose();
    }
    const mesh = new THREE.InstancedMesh(this.glow.geometry, this.glow.material, cap);
    mesh.name = 'regalos_brillo';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    mesh.raycast = () => {};
    mesh.count = 0;
    mesh.visible = false;
    this.parent.add(mesh);
    this.glowMesh = mesh;
    return mesh;
  }

  /** Sube solo lo usado del búfer de instancias y ajusta la esfera para el recorte por encuadre. */
  commit(mesh, n) {
    mesh.count = n;
    mesh.visible = n > 0;
    if (!n) return;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, n * 16);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  /** Llamadas de dibujo de los regalos ahora (depuración y pruebas). */
  get drawCalls() {
    let n = 0;
    for (const m of this.batches.values()) if (m.visible && m.count > 0) n++;
    if (this.glowMesh?.visible && this.glowMesh.count > 0) n++;
    return n;
  }
}
