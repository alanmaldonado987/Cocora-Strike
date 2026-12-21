// client/js/world/doorBatch.js
// Puertas interactivas instanciadas con pivote exacto en su bisagra lateral:
// - Si se pasan prototipos GLB optimizados (`variantPrototypes`, normalizados en X=[0..1], Y=[0..1], Z=[-0.5..0.5]
//   y empaquetados sobre un único atlas doors_atlas.jpg), agrupa todas las puertas por variante en como máximo
//   6 InstancedMesh para todo el mapa, escalando cada hoja exactamente al ancho y alto del vano.
// - Si no hay prototipos GLB cargados (o en pruebas sin activos), conserva intacta la construcción de 3 InstancedMesh
//   (hoja, panel y pomo) compatible vértice a vértice con el diseño anterior.

import * as THREE from 'three';

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _yAxis = new THREE.Vector3(0, 1, 0);
const _doorSph = new THREE.Sphere(new THREE.Vector3(), 2.35);

/** Medidas y posición (en el pivote) de cada pieza procedural, igual que la construcción anterior por mallas. */
export function doorPartLayout(d) {
  const w = d.width;
  const h = d.height;
  // hingeMax: la bisagra está en el borde mayor y la hoja se extiende hacia el menor (hoja derecha de una contraventana)
  const sg = d.hingeMax ? -1 : 1;
  const halfW = w * 0.5 * sg;
  const handleAlong = (w - 0.20) * sg;
  // La manija a 1,05 m en una puerta; en una hoja baja (contraventana), a media altura
  const handleY = Math.min(1.05, h * 0.5);
  if (d.axis === 'z') {
    return {
      leaf: { size: [w, h, 0.11], pos: [halfW, h * 0.5, 0] },
      inset: { size: [w * 0.72, h * 0.36, 0.14], pos: [halfW, h * 0.70, 0] },
      handle: { pos: [handleAlong, handleY, 0.08] }
    };
  }
  return {
    leaf: { size: [0.11, h, w], pos: [0, h * 0.5, halfW] },
    inset: { size: [0.14, h * 0.36, w * 0.72], pos: [0, h * 0.70, halfW] },
    handle: { pos: [0.08, handleY, handleAlong] }
  };
}

/**
 * Calcula la matriz local respecto al pivote en la bisagra (0, 0, 0) para una geometría GLB unitaria
 * X=[0..1], Y=[0..1], Z=[-0.5..0.5], orientando la cara labrada hacia el exterior sin invertir normales.
 */
export function computeGlbDoorLocalMatrix(d, out = new THREE.Matrix4()) {
  const w = d.width;
  const h = d.height;
  const thick = d.depth || 0.13;
  const outSign = d.outwardSign ?? 1;

  // Hoja con su bisagra en x = 0 (el barco): gira hacia el lado en que se extiende, sin cambiar la bisagra de borde
  if (d.exactHinge) {
    const sg = d.hingeMax ? -1 : 1;
    _q.setFromAxisAngle(_yAxis, d.axis === 'z' ? (sg > 0 ? 0 : Math.PI) : -sg * Math.PI * 0.5);
    return out.compose(_p.set(0, 0, 0), _q, _s.set(w, h, thick));
  }

  if (d.axis === 'z') {
    if (outSign >= 0) {
      _p.set(0, 0, 0);
      _q.identity();
    } else {
      _p.set(w, 0, 0);
      _q.setFromAxisAngle(_yAxis, Math.PI);
    }
    _s.set(w, h, thick);
  } else {
    if (outSign < 0) {
      _p.set(0, 0, 0);
      _q.setFromAxisAngle(_yAxis, -Math.PI * 0.5);
    } else {
      _p.set(0, 0, w);
      _q.setFromAxisAngle(_yAxis, Math.PI * 0.5);
    }
    _s.set(w, h, thick);
  }
  return out.compose(_p, _q, _s);
}

export class DoorBatcher {
  /**
   * @param {THREE.Object3D} root grupo en el origen donde viven los pivotes (structuresGroup)
   * @param {{ leaf: THREE.Material, inset: THREE.Material, handle: THREE.Material }} mats
   * @param {Map<string, { geo: THREE.BufferGeometry, mat: THREE.Material }> | null} [variantPrototypes]
   */
  constructor(root, mats, variantPrototypes = null) {
    this.root = root;
    this.mats = mats;
    this.variantPrototypes = variantPrototypes && variantPrototypes.size > 0 ? variantPrototypes : null;
    this.unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.handleGeo = new THREE.SphereGeometry(0.055, 6, 6);
    // Material que three nunca dibuja (material.visible = false) pero que el Raycaster sí atraviesa
    this.occluderMat = new THREE.MeshBasicMaterial({ visible: false });
    this.doors = [];
    this.meshes = null;
    this._variantGroups = new Map(); // styleId -> { proto, doorIndices: number[], mesh: InstancedMesh | null }
    this._legacyDoorIndices = [];
    this._legacyMeshes = null;
  }

  /**
   * Registra una puerta. El pivote ya debe tener su posición en el borde de bisagra; queda como hijo de root.
   * @returns {number} índice de la puerta en el lote
   */
  add(d, pivot) {
    const L = doorPartLayout(d);
    const leafOccluderMatrix = new THREE.Matrix4().compose(
      _p.fromArray(L.leaf.pos),
      _q.identity(),
      _s.fromArray(L.leaf.size)
    );

    // Solo para la cámara en 3ra persona (rebuildCameraOccluders): no se dibuja
    const occluder = new THREE.Mesh(this.unitBox, this.occluderMat);
    occluder.name = 'doorOccluder';
    occluder.matrixAutoUpdate = false;
    occluder.matrix.copy(leafOccluderMatrix);
    occluder.matrixWorldNeedsUpdate = true;
    pivot.add(occluder);
    this.root.add(pivot);

    const doorIdx = this.doors.length;
    const proto = d.style && this.variantPrototypes ? this.variantPrototypes.get(d.style) : null;

    if (proto) {
      let grp = this._variantGroups.get(d.style);
      if (!grp) {
        grp = {
          style: d.style,
          proto,
          doorIndices: [],
          centers: [],
          baseMatrices: [],
          activeSlotOf: [],
          isCulled: false,
          mesh: null
        };
        this._variantGroups.set(d.style, grp);
      }
      const instSlot = grp.doorIndices.length;
      grp.doorIndices.push(doorIdx);
      grp.centers.push(new THREE.Vector3(d.x, d.y + d.height * 0.5, d.z));
      grp.baseMatrices.push(new THREE.Matrix4());
      grp.activeSlotOf.push(instSlot);
      const glbLocal = computeGlbDoorLocalMatrix(d, new THREE.Matrix4());
      this.doors.push({
        pivot,
        visible: true,
        isGlb: true,
        grp,
        instSlot,
        glbLocal
      });
    } else {
      const local = [
        leafOccluderMatrix,
        new THREE.Matrix4().compose(_p.fromArray(L.inset.pos), _q.identity(), _s.fromArray(L.inset.size)),
        new THREE.Matrix4().makeTranslation(L.handle.pos[0], L.handle.pos[1], L.handle.pos[2])
      ];
      const legacySlot = this._legacyDoorIndices.length;
      this._legacyDoorIndices.push(doorIdx);
      this.doors.push({
        pivot,
        visible: true,
        isGlb: false,
        legacySlot,
        local
      });
    }

    return doorIdx;
  }

  /** Crea las mallas instanciadas (1 por variante GLB usada y/o las 3 de respaldo). Llamar una vez tras registrar todas. */
  build() {
    this.meshes = [];

    // 1. Lotes de respaldo procedural (si no hay variantes GLB o alguna puerta no define style)
    if (this._legacyDoorIndices.length > 0 || this._variantGroups.size === 0) {
      const nLeg = this._legacyDoorIndices.length;
      const specs = [
        { name: 'doorLeaves', geo: this.unitBox, mat: this.mats.leaf, castShadow: true, receiveShadow: true },
        { name: 'doorInsets', geo: this.unitBox, mat: this.mats.inset, castShadow: false, receiveShadow: false },
        { name: 'doorHandles', geo: this.handleGeo, mat: this.mats.handle, castShadow: false, receiveShadow: false }
      ];
      this._legacyMeshes = specs.map((s) => {
        const mesh = new THREE.InstancedMesh(s.geo, s.mat, Math.max(1, nLeg));
        mesh.name = s.name;
        mesh.count = nLeg;
        mesh.castShadow = s.castShadow;
        mesh.receiveShadow = s.receiveShadow;
        mesh.matrixAutoUpdate = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        return mesh;
      });
      this.meshes.push(...this._legacyMeshes);
    }

    // 2. Lotes GLB instanciados por estilo (comparten un único material doors_atlas.jpg)
    for (const grp of this._variantGroups.values()) {
      const count = grp.doorIndices.length;
      if (count === 0) continue;
      const mesh = new THREE.InstancedMesh(grp.proto.geo, grp.proto.mat, count);
      mesh.name = `doorGlb_${grp.style}`;
      mesh.count = count;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      grp.mesh = mesh;
      this.meshes.push(mesh);
    }

    for (let i = 0; i < this.doors.length; i++) this.update(i);

    for (const mesh of this.meshes) {
      mesh.computeBoundingSphere();
      // Las hojas giran hasta ~1.5 rad alrededor de su bisagra: margen para no recortarlas al abrirse
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 2.5;
      this.root.add(mesh);
    }
  }

  /** Recalcula las matrices de la puerta `i` (tras girar su pivote o cambiar su visibilidad). */
  update(i) {
    const door = this.doors[i];
    if (!door || !this.meshes) return;
    door.pivot.updateMatrix();

    if (door.isGlb) {
      const grp = door.grp;
      const mesh = grp.mesh;
      if (!mesh) return;
      const targetMat = door.visible
        ? grp.baseMatrices[door.instSlot].multiplyMatrices(door.pivot.matrix, door.glbLocal)
        : grp.baseMatrices[door.instSlot].copy(HIDDEN);
      const activeSlot = grp.isCulled ? grp.activeSlotOf[door.instSlot] : door.instSlot;
      if (activeSlot >= 0) {
        mesh.setMatrixAt(activeSlot, targetMat);
        mesh.instanceMatrix.needsUpdate = true;
      }
      return;
    }

    if (!this._legacyMeshes) return;
    for (let k = 0; k < 3; k++) {
      const mesh = this._legacyMeshes[k];
      if (door.visible) mesh.setMatrixAt(door.legacySlot, _m.multiplyMatrices(door.pivot.matrix, door.local[k]));
      else mesh.setMatrixAt(door.legacySlot, HIDDEN);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Oculta (puerta destruida) o muestra la puerta `i`. */
  setVisible(i, visible) {
    const door = this.doors[i];
    if (!door || door.visible === visible) return;
    door.visible = visible;
    door.pivot.visible = visible; // la hoja invisible deja de bloquear la cámara
    this.update(i);
  }

  /**
   * Empaqueta únicamente las puertas GLB dentro del frustum y distancia máxima (LOD/culling por instancia),
   * anulando draw calls (count = 0) de variantes fuera de vista sin afectar puertas legacy.
   * @param {THREE.Frustum} frustum
   * @param {THREE.Vector3} eye
   * @param {number} [maxDist]
   */
  cullFrustum(frustum, eye, maxDist = 230) {
    if (this._variantGroups.size === 0) return;
    const maxDistSq = maxDist * maxDist;
    for (const grp of this._variantGroups.values()) {
      const mesh = grp.mesh;
      if (!mesh) continue;
      grp.isCulled = true;
      let activeCount = 0;
      const total = grp.doorIndices.length;
      for (let s = 0; s < total; s++) {
        const door = this.doors[grp.doorIndices[s]];
        const c = grp.centers[s];
        if (!door.visible || eye.distanceToSquared(c) > maxDistSq) {
          grp.activeSlotOf[s] = -1;
          continue;
        }
        _doorSph.center.copy(c);
        if (!frustum.intersectsSphere(_doorSph)) {
          grp.activeSlotOf[s] = -1;
          continue;
        }
        grp.activeSlotOf[s] = activeCount;
        mesh.setMatrixAt(activeCount, grp.baseMatrices[s]);
        activeCount++;
      }
      mesh.count = activeCount;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
