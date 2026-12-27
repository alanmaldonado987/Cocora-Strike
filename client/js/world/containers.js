// client/js/world/containers.js
// Contenedores del Carguero (map.containers, shared/map/containers.js): una InstancedMesh por modelo (doce llamadas de
// dibujo para un centenar), porque cada uno se mueve por su cuenta al caer o desaparece al destruirse. Las cajas de colisión
// cambian en el acto, aquí se anima lo que se ve: la caída, el polvo, las láminas que saltan y el golpe.
// La cámara en 3.ª persona choca con cajas invisibles iguales a las de colisión (rebuildCameraOccluders no mira las
// InstancedMesh). Métodos mezclados en VoxelWorld.prototype (usan `this` como el mundo).

import * as THREE from 'three';
import { destroyContainers, resetContainers } from '/shared/map/containers.js';
import { computeContainersHdBounds, createContainersHd, placeContainerHd, updateContainersHd } from './containersHd.js';
import { applyRealScenario } from './realScenarios.js';

/** Aceleración de la caída (m/s²): la de los jugadores, para que quien va encima baje a la par. */
const FALL_G = 22;
const SHEETS = 9;
const SHEET_LIFE_S = 7;
/** Color de cada marca: las láminas que saltan y, con los materiales realistas, el marco. */
const BRAND_COLOR = { atsu: '#2f7a35', boru: '#7fa3c7', cbfu: '#59626b', dptu: '#46583a', fvmu: '#6a2a35', glfu: '#2b8390', hymu: '#6b4527', ndsu: '#d0602a', tclu: '#2a5aa8' };

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

const brandOf = (model) => model.split('_')[1];

/**
 * Mallas de los contenedores: una InstancedMesh por modelo, en `group`.
 * @param {THREE.Group} group
 * @param {any} map
 * @param {Map<string, { geometry: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4 }[]>} meshes por modelo
 * @param {number} [hdDistance] > 0: con el modelo detallado hasta esa distancia (containersHd.js)
 */
export function buildContainerMeshes(group, map, meshes, hdDistance = 0) {
  const byModel = new Map();
  for (const c of map.containers) {
    if (!byModel.has(c.model)) byModel.set(c.model, []);
    byModel.get(c.model).push(c);
  }
  /** @type {{ mesh: THREE.InstancedMesh, index: number, local: THREE.Matrix4 }[][]} por id */
  const slots = map.containers.map(() => []);
  const hd = hdDistance > 0 ? createContainersHd(group, byModel, meshes, hdDistance) : null;
  const all = hd ? hd.all : [];
  for (const [model, list] of hd ? [] : byModel) {
    for (const part of meshes.get(model) || []) {
      // Los cerrados se pintan por una cara; la sombra sigue con las dos (con una queda una línea de luz al pie)
      part.material.shadowSide = THREE.DoubleSide;
      applyRealScenario(part.material, 'container', BRAND_COLOR[brandOf(model)]);
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      mesh.name = model;
      mesh.renderOrder = -2; // lo más cercano casi siempre: primero, para no pintar dos veces lo de atrás
      all.push(mesh);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      list.forEach((c, index) => slots[c.id].push({ mesh, index, local: part.matrix }));
      group.add(mesh);
    }
  }
  const view = { slots, meshes: all, hd, falling: [], proxies: buildCameraProxies(group, map) };
  for (const c of map.containers) setInstance(view, c, c.y);
  for (const list of slots) for (const { mesh } of list) mesh.computeBoundingSphere();
  if (hd) {
    computeContainersHdBounds(hd);
    updateContainersHd(hd, null);
  }
  return view;
}

/** Cajas invisibles para el rayo de la cámara, una por caja de colisión (comparten geometría). */
function buildCameraProxies(group, map) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshBasicMaterial();
  return map.containers.map((c) => c.parts.map(({ col }) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    placeProxy(mesh, col);
    group.add(mesh);
    return mesh;
  }));
}

function placeProxy(mesh, col) {
  mesh.userData.noCameraBlock = col.enabled === false;
  mesh.matrix.makeScale(col.maxX - col.minX, col.maxY - col.minY, col.maxZ - col.minZ)
    .setPosition((col.minX + col.maxX) / 2, (col.minY + col.maxY) / 2, (col.minZ + col.maxZ) / 2);
  mesh.matrixWorldNeedsUpdate = true;
}

/** Dibuja el contenedor con su base a la altura y (o lo esconde si está destruido). */
function setInstance(view, c, y) {
  if (view.hd) {
    placeContainerHd(view.hd, c.id, c.destroyed ? null : _m.compose(_p.set(c.x, y, c.z), _q.setFromAxisAngle(_up, c.yaw), _one));
    return;
  }
  for (const { mesh, index, local } of view.slots[c.id]) {
    if (c.destroyed) _m.copy(HIDDEN);
    else _m.compose(_p.set(c.x, y, c.z), _q.setFromAxisAngle(_up, c.yaw), _one).multiply(local);
    mesh.setMatrixAt(index, _m);
    mesh.instanceMatrix.needsUpdate = true;
  }
}

export const containersMethods = {
  /** Aviso del servidor: contenedores destruidos ({ ids, x, y, z }); los de arriba caen. */
  applyContainersDestroyed(data, animate = true) {
    const map = this.mapData;
    if (!map?.containers) return;
    const { destroyed, fallen } = destroyContainers(map, data.ids || []);
    const view = this.containersView;
    if (!view) return; // los modelos aún cargan: se dibujarán ya con este estado
    for (const c of destroyed) {
      view.falling = view.falling.filter((f) => f.c !== c);
      if (animate) this.spawnContainerSheets(c, data);
      setInstance(view, c, c.y);
    }
    for (const { c, fromY, toY } of fallen) {
      // Si ya venía cayendo, sigue desde donde se ve
      const prev = view.falling.find((f) => f.c === c);
      if (prev) view.falling = view.falling.filter((f) => f !== prev);
      if (animate) view.falling.push({ c, y: prev ? prev.y : fromY, vy: prev ? prev.vy : 0, toY });
      else setInstance(view, c, toY);
    }
    this.refreshContainerProxies([...destroyed, ...fallen.map((f) => f.c)]);
  },

  /** Estado al empezar o al entrar a la partida: todos enteros y luego los destruidos. */
  syncContainers(ids = []) {
    const map = this.mapData;
    if (!map?.containers) return;
    resetContainers(map);
    const view = this.containersView;
    if (view) {
      view.falling = [];
      for (const c of map.containers) setInstance(view, c, c.y);
      this.refreshContainerProxies(map.containers);
    }
    this.clearContainerSheets();
    if (ids.length) this.applyContainersDestroyed({ ids }, false);
  },

  refreshContainerProxies(list) {
    const view = this.containersView;
    for (const c of list) view.proxies[c.id].forEach((mesh, i) => placeProxy(mesh, c.parts[i].col));
    this.rebuildCameraOccluders();
  },

  /** Cada fotograma: los que caen y las láminas sueltas. */
  updateContainers(dt, viewerPos = null) {
    const view = this.containersView;
    if (view?.falling.length) {
      view.falling = view.falling.filter((f) => {
        f.vy += FALL_G * dt;
        f.y -= f.vy * dt;
        const landed = f.y <= f.toY;
        if (landed) f.y = f.toY;
        setInstance(view, f.c, f.y);
        if (landed) this.containerLanded(f.c, f.vy);
        return !landed;
      });
    }
    if (view?.hd) updateContainersHd(view.hd, viewerPos);
    const sheets = this.containerSheets;
    if (!sheets?.length) return;
    this.containerSheets = sheets.filter((s) => {
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.removeFromParent();
        return false;
      }
      if (s.life < 0.6) s.mesh.scale.setScalar(s.life / 0.6);
      if (s.still) return true;
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.z += s.spin.z * dt;
      const floor = this.mapData.getFloorBelowY(s.mesh.position.x, s.mesh.position.y, s.mesh.position.z) + 0.04;
      if (s.vel.y < 0 && s.mesh.position.y <= floor) {
        s.mesh.position.y = floor;
        s.mesh.rotation.x = 0;
        s.mesh.rotation.z = 0;
        s.still = true;
      }
      return true;
    });
  },

  /** Golpe contra el piso o contra el de abajo: polvo alrededor y sonido de chapa (onContainerLanded, main.js). */
  containerLanded(c, speed) {
    const { minX, maxX, minZ, maxZ } = c.foot;
    for (let i = 0; i < 12; i++) {
      const u = Math.random();
      const side = i % 4;
      const x = side === 0 ? minX : side === 1 ? maxX : minX + u * (maxX - minX);
      const z = side === 2 ? minZ : side === 3 ? maxZ : minZ + u * (maxZ - minZ);
      this._acquireParticle(x, c.y + 0.15, z, (x - c.x) * 0.5, 0.5 + Math.random() * 0.6, (z - c.z) * 0.5, this.poolMats.dust, 0.9, 0.1, 1.6, 0.6);
    }
    this.onContainerLanded?.({ x: c.x, y: c.y, z: c.z }, speed);
  },

  /** Láminas del color del contenedor que saltan hacia fuera de la explosión. */
  spawnContainerSheets(c, blast) {
    this._sheetGeo ??= new THREE.BoxGeometry(1.3, 0.05, 0.9);
    this._sheetMats ??= {};
    const brand = brandOf(c.model);
    const mat = (this._sheetMats[brand] ??= new THREE.MeshLambertMaterial({ color: BRAND_COLOR[brand] || '#666' }));
    this.containerSheets ??= [];
    for (let i = 0; i < SHEETS; i++) {
      const mesh = new THREE.Mesh(this._sheetGeo, mat);
      mesh.castShadow = this.qualityPreset?.id !== 'baja';
      mesh.position.set(
        c.foot.minX + Math.random() * (c.foot.maxX - c.foot.minX), c.y + 0.4 + Math.random() * 1.9, c.foot.minZ + Math.random() * (c.foot.maxZ - c.foot.minZ)
      );
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const dx = mesh.position.x - (blast.x ?? c.x);
      const dz = mesh.position.z - (blast.z ?? c.z);
      const d = Math.hypot(dx, dz) || 1;
      const v = 2.5 + Math.random() * 3.5;
      this.structuresGroup.add(mesh);
      this.containerSheets.push({
        mesh, life: SHEET_LIFE_S + Math.random() * 2, still: false,
        vel: new THREE.Vector3((dx / d) * v, 2.5 + Math.random() * 3.5, (dz / d) * v),
        spin: new THREE.Vector3((Math.random() - 0.5) * 9, 0, (Math.random() - 0.5) * 9)
      });
      mesh.userData.noCameraBlock = true;
    }
    for (let i = 0; i < 10; i++) {
      this._acquireParticle(c.x + (Math.random() - 0.5) * 2, c.y + 0.5 + Math.random() * 1.5, c.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2, this.poolMats.darkSmoke, 1.4, -0.1, 1.9, 0.7);
    }
  },

  clearContainerSheets() {
    for (const s of this.containerSheets || []) s.mesh.removeFromParent();
    this.containerSheets = [];
  }
};
