// client/js/world/doorBatch.js
// Puertas interactivas instanciadas: hoja, panel y pomo de TODAS las puertas se dibujan en tres InstancedMesh
// (antes eran tres mallas por puerta: ~90 llamadas de dibujo solo al mirar el pueblo). Cada puerta conserva su
// pivote (la animación de apertura gira ese pivote) y una hoja invisible para la colisión de la cámara.
// Las cajas usan una geometría unitaria escalada: mismas caras, normales (three corrige la escala no uniforme
// en instancias) y UV que la BoxGeometry de cada puerta.

import * as THREE from 'three';

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** Medidas y posición (en el pivote) de cada pieza, igual que la construcción anterior por mallas. */
export function doorPartLayout(d) {
  const w = d.width;
  const h = d.height;
  const halfW = w * 0.5;
  if (d.axis === 'z') {
    return {
      leaf: { size: [w, h, 0.11], pos: [halfW, h * 0.5, 0] },
      inset: { size: [w * 0.72, h * 0.36, 0.14], pos: [halfW, h * 0.70, 0] },
      handle: { pos: [w - 0.20, 1.05, 0.08] }
    };
  }
  return {
    leaf: { size: [0.11, h, w], pos: [0, h * 0.5, halfW] },
    inset: { size: [0.14, h * 0.36, w * 0.72], pos: [0, h * 0.70, halfW] },
    handle: { pos: [0.08, 1.05, w - 0.20] }
  };
}

export class DoorBatcher {
  /**
   * @param {THREE.Object3D} root grupo en el origen donde viven los pivotes (structuresGroup)
   * @param {{ leaf: THREE.Material, inset: THREE.Material, handle: THREE.Material }} mats
   */
  constructor(root, mats) {
    this.root = root;
    this.mats = mats;
    this.unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.handleGeo = new THREE.SphereGeometry(0.055, 6, 6);
    // Material que three nunca dibuja (material.visible = false) pero que el Raycaster sí atraviesa
    this.occluderMat = new THREE.MeshBasicMaterial({ visible: false });
    this.doors = []; // { pivot, local: [leaf, inset, handle] Matrix4, visible }
    this.meshes = null;
  }

  /**
   * Registra una puerta. El pivote ya debe tener su posición; queda como hijo de root.
   * @returns {number} índice de la puerta en el lote
   */
  add(d, pivot) {
    const L = doorPartLayout(d);
    const local = [
      new THREE.Matrix4().compose(_p.fromArray(L.leaf.pos), _q.identity(), _s.fromArray(L.leaf.size)),
      new THREE.Matrix4().compose(_p.fromArray(L.inset.pos), _q.identity(), _s.fromArray(L.inset.size)),
      new THREE.Matrix4().makeTranslation(L.handle.pos[0], L.handle.pos[1], L.handle.pos[2])
    ];
    // Solo para la cámara en 3ra persona (rebuildCameraOccluders): no se dibuja
    const occluder = new THREE.Mesh(this.unitBox, this.occluderMat);
    occluder.name = 'doorOccluder';
    occluder.matrixAutoUpdate = false;
    occluder.matrix.copy(local[0]);
    occluder.matrixWorldNeedsUpdate = true; // matriz puesta a mano (desde r185 updateWorldMatrix lo respeta)
    pivot.add(occluder);
    this.root.add(pivot);
    this.doors.push({ pivot, local, visible: true });
    return this.doors.length - 1;
  }

  /** Crea las tres mallas instanciadas. Llamar una vez, después de registrar todas las puertas. */
  build() {
    const n = this.doors.length;
    const specs = [
      { name: 'doorLeaves', geo: this.unitBox, mat: this.mats.leaf, castShadow: true, receiveShadow: true },
      { name: 'doorInsets', geo: this.unitBox, mat: this.mats.inset, castShadow: false, receiveShadow: false },
      { name: 'doorHandles', geo: this.handleGeo, mat: this.mats.handle, castShadow: false, receiveShadow: false }
    ];
    this.meshes = specs.map((s) => {
      const mesh = new THREE.InstancedMesh(s.geo, s.mat, Math.max(1, n));
      mesh.name = s.name;
      mesh.count = n;
      mesh.castShadow = s.castShadow;
      mesh.receiveShadow = s.receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      return mesh;
    });
    for (let i = 0; i < n; i++) this.update(i);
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
    for (let k = 0; k < 3; k++) {
      const mesh = this.meshes[k];
      if (door.visible) mesh.setMatrixAt(i, _m.multiplyMatrices(door.pivot.matrix, door.local[k]));
      else mesh.setMatrixAt(i, HIDDEN);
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
}
