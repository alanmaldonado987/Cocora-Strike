// client/js/world/airdrops.js
// Paquete de suministros visto desde el cliente: el C-130 que cruza el mapa y la caja militar que baja en
// paracaídas. El servidor manda la ruta y los tiempos una sola vez (AIRDROP_INBOUND, rust/cocora-sala/src/paquetes.rs) y
// aquí se anima todo a partir de ellos; cuando toca suelo (AIRDROP_LANDED) la caja de verdad llega como botín y la
// que cae se retira, dejando humo verde para que se vea desde lejos.
import * as THREE from 'three';
import { createCocoraModel } from './cocoraAssets.js';
import { createParachuteRig, disposeParachuteRig } from '../player/parachuteModel.js';

/** Tiempo que el avión sigue visible tras pasar el punto de lanzamiento (lo que tarda en salir del mapa). */
const PLANE_TAIL_MS = 9000;
/** Apertura del paracaídas tras soltar la caja. */
const CHUTE_OPEN_MS = 1400;
const CHUTE_SCALE = 1.9;

/**
 * @param {THREE.Scene} scene
 * @param {{ onLanded?: (drop: { x: number, y: number, z: number }) => void }} [deps]
 */
export function createAirdropFx(scene, { onLanded = null } = {}) {
  /** @type {Map<string, any>} */
  const drops = new Map();
  const _pos = new THREE.Vector3();

  function makePlane() {
    const plane = createCocoraModel('c130');
    if (plane) return plane;
    // Respaldo sin modelo (pruebas): un fuselaje y unas alas grises
    const g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: 0x6b7280 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 30), mat);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(40, 0.6, 5), mat);
    g.add(body, wing);
    return g;
  }

  function makeFallingCrate(seed) {
    const g = new THREE.Group();
    const crate = createCocoraModel('military_crate');
    if (crate) g.add(crate);
    const chute = createParachuteRig(seed);
    chute.position.set(0, 0.45, 0);
    chute.scale.setScalar(0.01);
    chute.visible = true;
    g.add(chute);
    g.userData.chute = chute;
    g.visible = false;
    return g;
  }

  const api = {
    /** Anuncio del servidor: arranca el avión (los tiempos cuentan desde este momento). */
    start(data, nowMs = performance.now()) {
      if (drops.has(data.id)) return;
      const plane = makePlane();
      const len = Math.hypot(data.ex - data.sx, data.ez - data.sz) || 1;
      const dirX = (data.ex - data.sx) / len;
      const dirZ = (data.ez - data.sz) / len;
      plane.rotation.y = Math.atan2(dirX, dirZ);
      scene.add(plane);
      const crate = makeFallingCrate(data.id.length + Math.round(data.tx));
      scene.add(crate);
      drops.set(data.id, { data, t0: nowMs, plane, crate, dirX, dirZ, len, landed: false });
    },

    /** La caja tocó suelo (ya es botín): se retira la que cae y se avisa para el humo verde. */
    landed(msg) {
      const d = drops.get(msg.id);
      if (!d || d.landed) return;
      d.landed = true;
      d.crate.visible = false;
      onLanded?.({ x: msg.x, y: msg.y, z: msg.z });
    },

    update(nowMs = performance.now()) {
      for (const [id, d] of drops) {
        const { data } = d;
        const t = nowMs - d.t0;
        // Avión: línea recta a velocidad constante, con un leve cabeceo de crucero
        const s = (data.speed * t) / 1000;
        d.plane.position.set(data.sx + d.dirX * s, data.altY, data.sz + d.dirZ * s);
        d.plane.rotation.z = Math.sin(t * 0.0006) * 0.03;
        // Caja: se suelta al pasar sobre el punto y baja hasta el suelo justo cuando el servidor la hace aterrizar
        if (!d.landed && t >= data.dropInMs) {
          const fallMs = Math.max(1, data.landInMs - data.dropInMs);
          const k = Math.min(1, (t - data.dropInMs) / fallMs);
          const y = data.altY - 3 - (data.altY - 3 - data.ty) * k;
          d.crate.visible = true;
          d.crate.position.set(data.tx, y, data.tz);
          const sway = (t - data.dropInMs) * 0.0016;
          d.crate.rotation.set(Math.sin(sway) * 0.08, sway * 0.15, Math.cos(sway * 1.3) * 0.08);
          const open = Math.min(1, (t - data.dropInMs) / CHUTE_OPEN_MS);
          d.crate.userData.chute.scale.setScalar(CHUTE_SCALE * (0.15 + 0.85 * open * open));
          if (k >= 1) api.landed({ id, x: data.tx, y: data.ty, z: data.tz });
        }
        // Fuera del mapa y con la caja en tierra: se retira todo
        if (d.landed && s > d.len + (data.speed * PLANE_TAIL_MS) / 1000) api.remove(id);
      }
    },

    remove(id) {
      const d = drops.get(id);
      if (!d) return;
      scene.remove(d.plane);
      scene.remove(d.crate);
      disposeParachuteRig(d.crate.userData.chute);
      drops.delete(id);
    },

    reset() {
      for (const id of [...drops.keys()]) api.remove(id);
    },

    /** Para el minimapa y el sonido: aviones en vuelo y puntos de caída pendientes. */
    planes() {
      return [...drops.values()].map((d) => ({ x: d.plane.position.x, z: d.plane.position.z, y: d.plane.position.y }));
    },
    pendingTargets() {
      return [...drops.values()].filter((d) => !d.landed).map((d) => ({ x: d.data.tx, z: d.data.tz }));
    },
    /** Distancia al avión de suministros más cercano (motor en el ambiente). */
    nearestPlaneDistance(p) {
      let best = Infinity;
      for (const d of drops.values()) best = Math.min(best, _pos.copy(d.plane.position).distanceTo(p));
      return best;
    }
  };
  return api;
}
