// client/js/world/zombieThrows.js
// Modo Zombie: lo que arrojan los jefes (rust/cocora-sala/src/zombis_lanzar.rs). Mientras el jefe lo levanta va sobre
// su cabeza, entre las manos (`getHands`); al soltarlo vuela con la misma parábola que el servidor (sale de x, y, z con
// vx, vy, vz y gravedad g) girando, y al caer (`land`, con el aviso `zombie_throw_hit`) se quita y deja polvo y
// astillas (`onLand`). Las piedras, los terrones y los trozos de casa se hacen por código: no hay GLB.
import * as THREE from 'three';

/** Lo que tarda como mucho en el aire sin aviso de caída (s): después se quita solo. */
const MAX_FLIGHT_S = 5;
/** Lo que sigue en el aire, por si el aviso de caída llegó antes que el dibujo al suelo (s). */
const LAND_GRACE_S = 0.08;

const _hands = new THREE.Vector3();

/** Una roca: un icosaedro con los vértices movidos al azar, de caras planas. */
function rockGeometry(radius, seed) {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.attributes.position;
  // Los vértices repetidos (uno por cara) se mueven igual: la roca no se abre
  const moved = new Map();
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let k = moved.get(key);
    if (k === undefined) moved.set(key, (k = 0.72 + rnd() * 0.5));
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.85, pos.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Un trozo de casa: un pedazo de pared de bloque con su revoque y un par de tablas del techo clavadas. */
function debrisMesh(materials) {
  const g = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.32), materials.block);
  wall.rotation.z = 0.18;
  g.add(wall);
  const plaster = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.48, 0.05), materials.plaster);
  plaster.position.set(-0.08, 0.04, 0.18);
  plaster.rotation.z = 0.18;
  g.add(plaster);
  for (const [x, rz] of [[0.25, 0.9], [-0.3, -0.6]]) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.09, 0.2), materials.wood);
    plank.position.set(x, 0.35, -0.05);
    plank.rotation.set(0.2, 0.3, rz);
    g.add(plank);
  }
  return g;
}

/**
 * @param {THREE.Scene} scene
 * @param {{ getHands: (bossId: string, out: THREE.Vector3) => boolean, onLand: (kind: string, point: {x: number, y: number, z: number}) => void }} hooks
 *   `getHands` deja en `out` el punto entre las manos del jefe (false si no se ve); `onLand` hace el polvo al caer.
 */
export function createZombieThrows(scene, { getHands, onLand }) {
  const materials = {
    rock: new THREE.MeshStandardMaterial({ color: 0x77716a, roughness: 0.95, flatShading: true }),
    dirt: new THREE.MeshStandardMaterial({ color: 0x5c4532, roughness: 1, flatShading: true }),
    block: new THREE.MeshStandardMaterial({ color: 0x8d8478, roughness: 0.95 }),
    plaster: new THREE.MeshStandardMaterial({ color: 0xd8cbb4, roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 })
  };
  /** @type {Map<number, any>} */
  const flying = new Map();

  function makeMesh(kind, id) {
    if (kind === 'debris') return debrisMesh(materials);
    const radius = kind === 'dirt' ? 0.5 : 0.42;
    const mesh = new THREE.Mesh(rockGeometry(radius, 1 + (id % 97) * 7919), kind === 'dirt' ? materials.dirt : materials.rock);
    if (kind === 'dirt') {
      // El terrón suelta tierra: dos pegotes más pequeños pegados
      for (const [x, y, z] of [[0.32, 0.12, 0.1], [-0.25, -0.15, 0.22]]) {
        const lump = new THREE.Mesh(rockGeometry(0.22, 7 + id + x * 100), materials.dirt);
        lump.position.set(x, y, z);
        mesh.add(lump);
      }
    }
    return mesh;
  }

  function dispose(t) {
    scene.remove(t.mesh);
    t.mesh.traverse((o) => o.geometry?.dispose());
    flying.delete(t.id);
  }

  /** Aviso `zombie_throw`: el jefe levanta algo. `now` en ms (performance.now). */
  function add(data, now) {
    if (flying.has(data.id)) return;
    const mesh = makeMesh(data.kind, data.id);
    mesh.position.set(data.x, data.y, data.z);
    mesh.castShadow = true;
    scene.add(mesh);
    flying.set(data.id, {
      id: data.id,
      kind: data.kind,
      bossId: data.bossId,
      mesh,
      p0: [data.x, data.y, data.z],
      v: [data.vx, data.vy, data.vz],
      g: data.g,
      releaseAt: now + (data.releaseInMs || 0),
      landAt: 0,
      spin: [(Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9]
    });
  }

  /** Aviso `zombie_throw_hit`: cayó en x, y, z, o se le cayó al jefe (`dropped`). */
  function land(data, now) {
    const t = flying.get(data.id);
    if (data.dropped) {
      if (t) dispose(t);
      return;
    }
    const point = { x: data.x, y: data.y, z: data.z };
    if (!t) return onLand(data.kind, point);
    // Si aún va en el aire en el dibujo, termina el vuelo hasta ahí en un instante
    t.landAt = now + LAND_GRACE_S * 1000;
    t.landPoint = point;
  }

  function update(now, dt) {
    for (const t of flying.values()) {
      const m = t.mesh;
      if (t.landAt && now >= t.landAt) {
        onLand(t.kind, t.landPoint);
        dispose(t);
        continue;
      }
      if (now < t.releaseAt) {
        // En las manos del jefe, sobre su cabeza
        if (getHands(t.bossId, _hands)) m.position.copy(_hands);
        continue;
      }
      const s = (now - t.releaseAt) / 1000;
      if (s > MAX_FLIGHT_S) {
        dispose(t);
        continue;
      }
      if (t.landAt) {
        m.position.lerp(_hands.set(t.landPoint.x, t.landPoint.y, t.landPoint.z), Math.min(1, dt * 20));
      } else {
        m.position.set(t.p0[0] + t.v[0] * s, t.p0[1] + t.v[1] * s - 0.5 * t.g * s * s, t.p0[2] + t.v[2] * s);
      }
      m.rotation.x += t.spin[0] * dt;
      m.rotation.y += t.spin[1] * dt;
      m.rotation.z += t.spin[2] * dt;
    }
  }

  function clear() {
    for (const t of [...flying.values()]) dispose(t);
  }

  return { add, land, update, clear };
}
