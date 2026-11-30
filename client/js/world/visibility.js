// client/js/world/visibility.js
// Dibujar solo lo visible, parte 2: además del recorte por cámara que ya hace three (frustum), se ocultan los
// objetos estáticos que el relieve tapa por completo (horizonCulling.js). Se aplica a bloques de terreno,
// celdas de estructuras fusionadas, lotes de ventanas, edificaciones GLB y bloques de vegetación.
// Los objetos que proyectan sombra no se ocultan cerca del jugador: su sombra puede caer en una zona visible.

import * as THREE from 'three';
import { HorizonCuller } from './horizonCulling.js';

/** Distancia (m) bajo la cual lo que proyecta sombra nunca se oculta (la sombra solar cubre ~56 m). */
export const SHADOW_KEEP_DISTANCE = 90;
/** Altura de la cámara sobre el terreno (m) a partir de la cual no se calcula la oclusión. */
export const HORIZON_MAX_AGL = 80;
/** Lo más ancho que se registra: un objeto de todo el mapa (agua, puertas instanciadas) no se oculta. */
const MAX_REGISTER_EXTENT = 200;

const _box = new THREE.Box3();
const _eye = new THREE.Vector3();

function toBox(b) {
  return { minX: b.min.x, maxX: b.max.x, minY: b.min.y, maxY: b.max.y, minZ: b.min.z, maxZ: b.max.z };
}

export const visibilityMethods = {
  /** Registra los objetos estáticos del mapa recién construido. */
  buildHorizonCulling(map) {
    this.horizonCuller = new HorizonCuller((x, z) => map.getTerrainHeightAt(x, z));
    /** @type {Array<{ obj: THREE.Object3D, b: any, shadow: boolean, occluded: boolean }>} */
    this.horizonEntries = [];
    this.horizonCulledCount = 0;
    const doorPivots = new Set([...this.doorVisuals.values()].map((d) => d.pivot));
    const register = (obj, shadow) => {
      _box.setFromObject(obj);
      if (_box.isEmpty()) return;
      if (_box.max.x - _box.min.x > MAX_REGISTER_EXTENT || _box.max.z - _box.min.z > MAX_REGISTER_EXTENT) return;
      this.horizonEntries.push({ obj, b: toBox(_box), shadow, occluded: false });
    };
    this.terrainGroup.updateMatrixWorld(true);
    this.structuresGroup.updateMatrixWorld(true);
    for (const o of this.terrainGroup.children) if (o.isMesh && !o.isInstancedMesh) register(o, o.castShadow);
    for (const o of this.structuresGroup.children) {
      if (o.isMesh && !o.isInstancedMesh && !doorPivots.has(o) && o.material?.visible !== false) register(o, o.castShadow);
    }
    for (const m of this.eraModels || []) register(m, true);
    for (const t of this.foliageTiles || []) {
      if (!t.hi.boundingBox) t.hi.computeBoundingBox();
      _box.copy(t.hi.boundingBox).applyMatrix4(t.hi.matrixWorld);
      t.hzBox = toBox(_box);
      t.hzShadow = t.hi.castShadow;
      t.occluded = false;
    }
  },

  /** Muestra todo lo que estaba oculto y olvida el horizonte (se recalcula al volver a bajar). */
  clearHorizonCulling() {
    for (const e of this.horizonEntries || []) {
      if (e.occluded) {
        e.occluded = false;
        e.obj.visible = true;
      }
    }
    for (const t of this.foliageTiles || []) {
      if (t.occluded) {
        t.occluded = false;
        this.applyFoliageTileVisibility(t);
      }
    }
    this.horizonCulledCount = 0;
    this.horizonCuller.eye.x = NaN;
  },

  /** @param {any} b caja @param {boolean} shadow */
  isHorizonCulled(b, shadow) {
    const c = this.horizonCuller;
    if (shadow) {
      const dx = Math.max(b.minX - c.eye.x, 0, c.eye.x - b.maxX);
      const dz = Math.max(b.minZ - c.eye.z, 0, c.eye.z - b.maxZ);
      if (dx * dx + dz * dz < SHADOW_KEEP_DISTANCE * SHADOW_KEEP_DISTANCE) return false;
    }
    return c.isOccluded(b);
  },

  /**
   * Recalcula el horizonte desde la cámara (solo si se movió) y oculta/muestra lo que cambió.
   * @param {THREE.Camera} camera
   */
  updateHorizonCulling(camera) {
    const c = this.horizonCuller;
    if (!c || !camera) return;
    camera.getWorldPosition(_eye);
    // En el avión o en caída libre casi nada queda tapado y el ojo se mueve rápido: se muestra todo
    const agl = this.mapData ? _eye.y - this.mapData.getTerrainHeightAt(_eye.x, _eye.z) : 0;
    if (agl > HORIZON_MAX_AGL) {
      if (this.horizonCulledCount > 0 || Number.isFinite(c.eye.x)) this.clearHorizonCulling();
      return;
    }
    if (!c.update(_eye.x, _eye.y, _eye.z)) return;
    let culled = 0;
    for (const e of this.horizonEntries) {
      const occ = this.isHorizonCulled(e.b, e.shadow);
      if (occ) culled++;
      if (occ !== e.occluded) {
        e.occluded = occ;
        e.obj.visible = !occ;
      }
    }
    for (const t of this.foliageTiles || []) {
      if (!t.hzBox) continue;
      const occ = this.isHorizonCulled(t.hzBox, t.hzShadow);
      if (occ) culled++;
      if (occ !== t.occluded) {
        t.occluded = occ;
        this.applyFoliageTileVisibility(t);
      }
    }
    this.horizonCulledCount = culled;
  }
};
