// client/js/world/thrownBlades.js
// Armas blancas lanzadas (machete, cuchillos): el modelo vuela girando por la misma parábola que calcula el servidor
// (shared/melee.js thrownBladeAt) desde el aviso MELEE_THROWN y, al llegar MELEE_LANDED, queda un momento clavado donde
// dio (en el mapa) o desaparece (en un cuerpo). Lo que se recoge después es el botín que deja el servidor.

import * as THREE from 'three';
import { MELEE_THROW, thrownBladeAt } from '/shared/melee.js';

/** Vueltas del arma en el aire (rad/s) y cuánto se queda clavada a la vista (s). */
const SPIN_RAD_S = 17;
const STUCK_S = 2.2;
/** Parte de la hoja que entra en lo que golpea. */
const SINK = 0.35;

const _pos = { x: 0, y: 0, z: 0 };
const _ahead = new THREE.Vector3();

/**
 * @param {THREE.Scene} scene
 * @param {{ createMesh: (variant: string) => THREE.Object3D, disposeMesh: (mesh: THREE.Object3D) => void }} deps
 */
export function createThrownBlades(scene, { createMesh, disposeMesh }) {
  /** @type {Map<string, { mesh: THREE.Object3D, b: any, t: number, stuck: number, tip: number }>} */
  const flying = new Map();

  function remove(id) {
    const e = flying.get(id);
    if (!e) return;
    scene.remove(e.mesh);
    disposeMesh(e.mesh);
    flying.delete(id);
  }

  return {
    /** Alguien lanzó su arma: { id, variant, x, y, z, vx, vy, vz }. */
    spawn(data) {
      if (!data?.id || flying.has(data.id)) return;
      const mesh = createMesh(data.variant);
      mesh.traverse((o) => {
        if (o.isMesh) o.castShadow = false;
      });
      mesh.position.set(data.x, data.y, data.z);
      scene.add(mesh);
      const tip = mesh.userData.muzzleTip?.position.z || 0.3;
      flying.set(data.id, { mesh, b: { x: data.x, y: data.y, z: data.z, vx: data.vx, vy: data.vy, vz: data.vz }, t: 0, stuck: -1, tip });
    },

    /** Dio en algo: { id, x, y, z, dx, dy, dz, hit }. En el mapa queda clavada un momento; en un cuerpo, fuera. */
    land(data) {
      const e = flying.get(data?.id);
      if (!e) return;
      if (data.hit !== 'world') {
        remove(data.id);
        return;
      }
      const back = e.tip * (1 - SINK);
      e.mesh.position.set(data.x - data.dx * back, data.y - data.dy * back, data.z - data.dz * back);
      e.mesh.lookAt(_ahead.set(data.x + data.dx, data.y + data.dy, data.z + data.dz));
      e.stuck = 0;
    },

    update(dt) {
      for (const [id, e] of flying) {
        if (e.stuck >= 0) {
          e.stuck += dt;
          if (e.stuck > STUCK_S) remove(id);
          continue;
        }
        e.t += dt;
        if (e.t * 1000 > MELEE_THROW.maxLifeMs + 1000) {
          remove(id);
          continue;
        }
        thrownBladeAt(e.b, e.t, _pos);
        e.mesh.position.set(_pos.x, _pos.y, _pos.z);
        // La punta por delante de la velocidad y, sobre eso, las vueltas
        _ahead.set(_pos.x + e.b.vx, _pos.y + e.b.vy - MELEE_THROW.gravity * e.t, _pos.z + e.b.vz);
        e.mesh.lookAt(_ahead);
        e.mesh.rotateX(e.t * SPIN_RAD_S);
      }
    },

    clear() {
      for (const id of [...flying.keys()]) remove(id);
    },

    get size() {
      return flying.size;
    }
  };
}
