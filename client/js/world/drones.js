// client/js/world/drones.js
// Drones en el aire (shared/drones.js, rust/cocora-sala/src/drones.rs): el modelo de cada uno (client/assets/models/vehicles,
// npm run drones), con las hélices girando, el movimiento suavizado entre ticks y, en el Halcón, los misiles y bombas
// que ya disparó escondidos. Las piezas que se mueven vienen del horneado con nombre "<grupo>__<pieza>".
// Cada modelo (115-128 nodos, 18-34 materiales) se prepara una vez (createDroneModel): las piezas fijas fundidas por
// material y cada grupo que se mueve (hélices, misiles y bombas del Halcón) fundido aparte bajo su pivote.
// Mixin de VoxelWorld (usa `this` como el mundo).

import * as THREE from 'three';
import { DRONE_TYPES } from '/shared/drones.js';
import { createCocoraModel, markSharedCocoraResource } from './cocoraAssets.js';
import { mergeByMaterial } from './modelMerge.js';

/** Vueltas por segundo de las hélices. */
const ROTOR_SPIN = { atlas: 38, halcon: 22 };
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();
const _prev = new THREE.Vector3();
/** Grupos que giran (hélices): se eligen una vez al crear el dron, no con una expresión regular por fotograma. */
const ROTOR_GROUP = /^(H[ée]lice_|rotor_helice)/;
/** Prefijo del pivote de cada grupo que se mueve. */
const PIVOT_PREFIX = 'pivot_';

/** Agrupa las piezas "<grupo>__<pieza>" bajo un pivote en el centro del grupo (para girar las hélices). */
function collectGroups(model) {
  const byGroup = new Map();
  model.traverse((o) => {
    const i = o.name?.indexOf('__') ?? -1;
    if (i > 0 && o.isMesh) {
      const g = o.name.slice(0, i);
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push(o);
    }
  });
  model.updateMatrixWorld(true);
  const groups = new Map();
  for (const [name, parts] of byGroup) {
    _box.makeEmpty();
    for (const p of parts) _box.expandByObject(p);
    _box.getCenter(_center);
    _box.getSize(_size);
    // Eje de giro: el lado más corto de la caja (el disco de la hélice es delgado en ese eje)
    const axis = _size.x <= _size.y && _size.x <= _size.z ? 'x' : _size.y <= _size.z ? 'y' : 'z';
    const pivot = new THREE.Group();
    pivot.name = `${PIVOT_PREFIX}${name}`;
    pivot.userData.spinAxis = axis;
    model.worldToLocal(pivot.position.copy(_center));
    model.add(pivot);
    for (const p of parts) pivot.attach(p);
    groups.set(name, { pivot, axis });
  }
  return groups;
}

const _droneTemplates = new Map();

/**
 * Prepara la plantilla de un dron (en su sitio): pivotes de los grupos que se mueven, cada grupo fundido por material
 * y las piezas fijas fundidas por material. Devuelve los grupos.
 * @param {THREE.Object3D} model
 */
export function prepareDroneTemplate(model) {
  const groups = collectGroups(model);
  for (const { pivot } of groups.values()) mergeByMaterial(pivot, { colorToVertex: true });
  mergeByMaterial(model, { keep: (o) => o.name.startsWith(PIVOT_PREFIX), colorToVertex: true });
  return groups;
}

/**
 * Modelo de un dron listo para usar (en el aire o como botín): copia de una plantilla con las piezas fijas fundidas por
 * material y cada grupo que se mueve bajo su pivote (userData.spinAxis), también fundido. Comparte geometría y
 * materiales con la plantilla. null si el GLB no cargó.
 * @param {string} key dron_atlas | dron_halcon
 * @returns {THREE.Object3D | null}
 */
export function createDroneModel(key) {
  let tpl = _droneTemplates.get(key);
  if (!tpl) {
    tpl = createCocoraModel(key);
    if (!tpl) return null;
    prepareDroneTemplate(tpl);
    tpl.traverse((o) => {
      if (!o.isMesh) return;
      markSharedCocoraResource(o.geometry);
      markSharedCocoraResource(o.material);
    });
    _droneTemplates.set(key, tpl);
  }
  return tpl.clone(true);
}

/** Pivotes de los grupos que se mueven de un modelo de createDroneModel: nombre -> { pivot, axis }. */
export function droneGroups(model) {
  const groups = new Map();
  model.traverse((o) => {
    if (o.name?.startsWith(PIVOT_PREFIX)) groups.set(o.name.slice(PIVOT_PREFIX.length), { pivot: o, axis: o.userData.spinAxis || 'y' });
  });
  return groups;
}

export const droneMethods = {
  /** Estado de los drones que manda el servidor en cada tick. */
  syncDrones(list) {
    this.dronesById ??= new Map();
    const seen = new Set();
    for (const s of list || []) {
      seen.add(s.id);
      let e = this.dronesById.get(s.id);
      if (!e) {
        const spec = DRONE_TYPES[s.type];
        const root = new THREE.Group();
        root.name = `drone_${s.id}`;
        const model = createDroneModel(spec.model);
        const holder = new THREE.Group();
        if (model) {
          // El modelo normalizado se apoya en y = 0: se centra en la posición del dron
          _box.setFromObject(model);
          model.position.y -= (_box.min.y + _box.max.y) / 2;
          holder.add(model);
        }
        root.add(holder);
        root.position.set(s.x, s.y, s.z);
        this.scene.add(root);
        const groups = model ? droneGroups(model) : new Map();
        const rotors = [...groups].filter(([name]) => ROTOR_GROUP.test(name)).map(([, g]) => g);
        e = { id: s.id, type: s.type, root, holder, model, groups, rotors, cur: new THREE.Vector3(s.x, s.y, s.z), yaw: s.yaw, vel: new THREE.Vector3() };
        this.dronesById.set(s.id, e);
      }
      e.state = s;
      e.target = e.target || new THREE.Vector3();
      e.target.set(s.x, s.y, s.z);
      e.targetYaw = s.yaw;
      // Halcón: esconde lo que ya disparó
      if (s.fired) for (const name of s.fired) {
        const g = e.groups.get(name);
        if (g) g.pivot.visible = false;
      }
    }
    for (const id of [...this.dronesById.keys()]) if (!seen.has(id)) this.removeDrone(id);
  },

  removeDrone(id) {
    const e = this.dronesById?.get(id);
    if (!e) return;
    e.root.removeFromParent();
    this.dronesById.delete(id);
  },

  /** Interpolación y hélices (una vez por fotograma). */
  updateDrones(dt) {
    if (!this.dronesById?.size) return;
    const k = 1 - Math.exp(-12 * dt);
    for (const e of this.dronesById.values()) {
      if (!e.target) continue;
      _prev.copy(e.cur);
      e.cur.lerp(e.target, k);
      e.vel.copy(e.cur).sub(_prev).divideScalar(Math.max(1e-3, dt));
      e.root.position.copy(e.cur);
      let dy = e.targetYaw - e.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      e.yaw += dy * k;
      e.root.rotation.set(0, e.yaw, 0);
      if (e.type === 'atlas') {
        // Se inclina hacia donde avanza
        const fwd = e.vel.x * Math.sin(e.yaw) + e.vel.z * Math.cos(e.yaw);
        const side = e.vel.x * -Math.cos(e.yaw) + e.vel.z * Math.sin(e.yaw);
        e.holder.rotation.x += (Math.max(-0.35, Math.min(0.35, fwd * 0.025)) - e.holder.rotation.x) * k;
        e.holder.rotation.z += (Math.max(-0.35, Math.min(0.35, -side * 0.025)) - e.holder.rotation.z) * k;
      } else {
        // Inclinado hacia el centro de la órbita
        e.holder.rotation.z += (0.28 - e.holder.rotation.z) * k;
      }
      const spin = ROTOR_SPIN[e.type] * dt * Math.PI * 2;
      for (const g of e.rotors) g.pivot.rotation[g.axis] += spin;
    }
  },

  /** Dron por id (para la cámara del control remoto). */
  getDroneView(id) {
    return this.dronesById?.get(id) || null;
  }
};
