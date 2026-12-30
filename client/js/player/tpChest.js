// client/js/player/tpChest.js
// El arma larga no se mete en el pecho (tercera persona). La guardia y el apuntado ponen la muñeca respecto al cuello o
// la culata en el hueco del hombro (tpCarry.js), igual para todos: en un pecho ancho, con chaqueta o con chaleco, la
// culata y el cajón quedaban 2-5 cm dentro del tronco. Aquí:
//  - measureChestProfile (una vez por cuerpo, en la pose de enlace): el frente y la espalda del tronco (ropa incluida;
//    sin brazos, manos, cabeza ni piernas) en una rejilla de CHEST_CELL m, en el espacio del hueso del pecho, así sigue
//    al tronco cuando se agacha, se inclina o respira;
//  - weaponHullPoints (una vez por arma): unos 24 puntos de su silueta;
//  - chestPenetration (cada pose, soldierAvatar.js paso 3): cuánto hay que adelantar la muñeca para que esos puntos
//    queden CHEST_MARGIN por delante del pecho.
// Medido con tools/medir_culata.mjs.

import * as THREE from 'three';

/** Lado de cada celda de la rejilla del pecho (m). */
export const CHEST_CELL = 0.02;
/** Aire entre el arma y el pecho (m). */
export const CHEST_MARGIN = 0.008;
/** Lo más que se adelanta la muñeca (m): más es que la pose no tiene arreglo así. */
export const CHEST_MAX_PUSH = 0.16;
/** `?sinpecho` en la URL apaga la corrección, para comparar (como `?sinrecorte`). */
export const CHEST_OFF = typeof location !== 'undefined' && /[?&]sinpecho\b/.test(String(location.search || ''));
/** Armas largas que se corrigen (las de puño quedan lejos del pecho; los lanzadores van sobre el hombro). */
export const CHEST_WEAPONS = new Set(['assault_rifle', 'rifle', 'smg', 'shotgun', 'sniper', 'burst_rifle', 'battle_rifle', 'drum_shotgun', 'heavy_sniper', 'lmg_m60']);

const TRUNK = /^(Spine|neck|Hips|LeftShoulder|RightShoulder)/;
// Rejilla (m, respecto al hueso del pecho): de lado y de arriba abajo
const X_RANGE = [-0.36, 0.36];
const Y_RANGE = [-0.55, 0.35];

const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();

/** Hueso del pecho del cuerpo (el de arriba de la columna). */
export function chestBoneOf(bones) {
  return bones.get('Spine') || bones.get('Spine01') || bones.get('Spine02') || null;
}

/**
 * Perfil del tronco de un cuerpo en su pose de enlace. null si no tiene hueso de pecho.
 * @param {THREE.Object3D} scene cuerpo (su raíz mira a +Z)
 * @param {number} scale metros del juego por unidad del modelo
 */
export function measureChestProfile(scene, scale) {
  const bones = new Map();
  scene.traverse((o) => { if (/** @type {any} */ (o).isBone) bones.set(o.name, o); });
  const spine = chestBoneOf(bones);
  if (!spine) return null;
  scene.updateMatrixWorld(true);
  const inv = spine.matrixWorld.clone().invert();
  // Ejes de la raíz (lado, arriba, adelante) en el espacio del hueso, y cuánto mide una unidad de ese espacio en metros
  spine.getWorldQuaternion(_q).invert();
  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((a) => a.applyQuaternion(_q).normalize());
  const mpl = spine.getWorldScale(_v).x * scale;
  const nx = Math.round((X_RANGE[1] - X_RANGE[0]) / CHEST_CELL);
  const ny = Math.round((Y_RANGE[1] - Y_RANGE[0]) / CHEST_CELL);
  const front = new Float32Array(nx * ny).fill(-Infinity);
  const back = new Float32Array(nx * ny).fill(Infinity);
  const put = (a, b, c) => {
    const ix = Math.floor((a - X_RANGE[0]) / CHEST_CELL), iy = Math.floor((b - Y_RANGE[0]) / CHEST_CELL);
    if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) return;
    const k = iy * nx + ix;
    if (c > front[k]) front[k] = c;
    if (c < back[k]) back[k] = c;
  };
  scene.traverse((o) => {
    const mesh = /** @type {any} */ (o);
    if (!mesh.isSkinnedMesh) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!position || !skinIndex || !skinWeight) return;
    const names = mesh.skeleton.bones.map((b) => b.name);
    // Cada vértice en (lado, arriba, adelante), m respecto al hueso del pecho, y si es del tronco
    const n = position.count;
    const abc = new Float32Array(n * 3);
    const trunk = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let best = -1, bw = 0;
      for (let k = 0; k < 4; k++) {
        const w = skinWeight.getComponent(i, k);
        if (w > bw) { bw = w; best = skinIndex.getComponent(i, k); }
      }
      trunk[i] = TRUNK.test(names[best] || '') ? 1 : 0;
      _v.fromBufferAttribute(position, i);
      mesh.applyBoneTransform(i, _v);
      _v.applyMatrix4(mesh.matrixWorld).applyMatrix4(inv);
      abc[i * 3] = _v.dot(axes[0]) * mpl;
      abc[i * 3 + 1] = _v.dot(axes[1]) * mpl;
      abc[i * 3 + 2] = _v.dot(axes[2]) * mpl;
    }
    // Los triángulos del tronco rellenos de puntos a menos de una celda (los cuerpos de 4 mil triángulos tienen caras
    // de varios centímetros: solo con sus vértices, la rejilla quedaba con huecos y ahí no se veía el pecho)
    const index = mesh.geometry.index;
    const tris = index ? index.count / 3 : n / 3;
    const at = (t, e) => (index ? index.getX(t * 3 + e) : t * 3 + e);
    for (let t = 0; t < tris; t++) {
      const i0 = at(t, 0), i1 = at(t, 1), i2 = at(t, 2);
      if (trunk[i0] + trunk[i1] + trunk[i2] < 2) continue;
      let edge = 0;
      for (const [p, q] of [[i0, i1], [i1, i2], [i2, i0]]) {
        edge = Math.max(edge, Math.hypot(abc[p * 3] - abc[q * 3], abc[p * 3 + 1] - abc[q * 3 + 1]));
      }
      const steps = Math.min(40, Math.max(1, Math.ceil(edge / (CHEST_CELL * 0.6))));
      for (let u = 0; u <= steps; u++) {
        for (let w = 0; w <= steps - u; w++) {
          const s0 = u / steps, s1 = w / steps, s2 = 1 - s0 - s1;
          put(
            abc[i0 * 3] * s0 + abc[i1 * 3] * s1 + abc[i2 * 3] * s2,
            abc[i0 * 3 + 1] * s0 + abc[i1 * 3 + 1] * s1 + abc[i2 * 3 + 1] * s2,
            abc[i0 * 3 + 2] * s0 + abc[i1 * 3 + 2] * s1 + abc[i2 * 3 + 2] * s2
          );
        }
      }
    }
  });
  // Celdas sueltas sin vértices dentro del tronco: las de sus vecinas (una pasada)
  const f2 = front.slice(), b2 = back.slice();
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const k = iy * nx + ix;
      if (Number.isFinite(front[k])) continue;
      let n = 0, fs = -Infinity, bs = Infinity;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = ix + dx, y = iy + dy;
        if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
        const j = y * nx + x;
        if (!Number.isFinite(front[j])) continue;
        n++;
        fs = Math.max(fs, front[j]);
        bs = Math.min(bs, back[j]);
      }
      if (n >= 3) { f2[k] = fs; b2[k] = bs; }
    }
  }
  return { bone: spine.name, axes, mpl, nx, ny, front: f2, back: b2 };
}

/** arma -> puntos de su silueta (espacio del arma). */
const _hulls = new WeakMap();

/**
 * Unos 40 puntos de la silueta del arma (espacio de su raíz): en 10 tramos a lo largo del cañón, lo más alto, lo más
 * bajo y los dos lados de cada tramo. Una vez por arma.
 * @param {THREE.Object3D} weapon
 */
export function weaponHullPoints(weapon) {
  let pts = _hulls.get(weapon);
  if (pts) return pts;
  weapon.updateMatrixWorld(true);
  const inv = _m.copy(weapon.matrixWorld).invert();
  const all = [];
  const rel = new THREE.Matrix4();
  weapon.traverse((o) => {
    const mesh = /** @type {any} */ (o);
    if (!mesh.isMesh || mesh.isSkinnedMesh || !mesh.geometry?.attributes?.position) return;
    for (let q = o; q && q !== weapon; q = q.parent) if (!q.visible) return;
    rel.multiplyMatrices(inv, mesh.matrixWorld);
    const p = mesh.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(p.count / 1500));
    for (let i = 0; i < p.count; i += stride) all.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(rel));
  });
  pts = [];
  if (all.length) {
    let z0 = Infinity, z1 = -Infinity;
    for (const v of all) { z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); }
    const SLICES = 10;
    for (let s = 0; s < SLICES; s++) {
      const lo = z0 + ((z1 - z0) * s) / SLICES, hi = z0 + ((z1 - z0) * (s + 1)) / SLICES;
      const inS = all.filter((v) => v.z >= lo && v.z <= hi);
      if (!inS.length) continue;
      for (const [axis, sign] of [['y', 1], ['y', -1], ['x', 1], ['x', -1]]) {
        let best = inS[0];
        for (const v of inS) if (v[axis] * sign > best[axis] * sign) best = v;
        pts.push(best.clone());
      }
    }
  }
  _hulls.set(weapon, pts);
  return pts;
}

/**
 * Cuánto (m) hay que adelantar el arma para que los puntos (mundo) queden CHEST_MARGIN por delante del pecho, con el
 * hueso del pecho en su pose de ahora; 0 si ninguno se mete. outDir: hacia dónde (el adelante del pecho, mundo).
 * Sin asignaciones.
 * @param {ReturnType<typeof measureChestProfile>} profile
 * @param {THREE.Object3D} spine
 * @param {THREE.Vector3[]} pointsWorld
 * @param {THREE.Vector3} outDir
 * @param {number} [count] cuántos puntos de la lista mirar
 */
export function chestPenetration(profile, spine, pointsWorld, outDir, count = pointsWorld.length) {
  const { axes, nx, ny, front, back } = profile;
  // (metros de ahora por metro de la medida: 1 salvo que el cuerpo vaya escalado distinto)
  const toWorld = spine.getWorldScale(_v).x / profile.mpl;
  _m.copy(spine.matrixWorld).invert();
  let pen = 0;
  for (let i = 0; i < count; i++) {
    // Al espacio del hueso y de ahí a los metros de la medida
    _v.copy(pointsWorld[i]).applyMatrix4(_m);
    const a = _v.dot(axes[0]) * profile.mpl, b = _v.dot(axes[1]) * profile.mpl, c = _v.dot(axes[2]) * profile.mpl;
    const ix = Math.floor((a - X_RANGE[0]) / CHEST_CELL), iy = Math.floor((b - Y_RANGE[0]) / CHEST_CELL);
    if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) continue;
    const k = iy * nx + ix;
    const f = front[k];
    if (!Number.isFinite(f) || c <= back[k]) continue;
    const d = f + CHEST_MARGIN - c;
    if (d > pen) pen = d;
  }
  spine.getWorldQuaternion(_q);
  outDir.copy(axes[2]).applyQuaternion(_q).normalize();
  return Math.min(pen * toWorld, CHEST_MAX_PUSH);
}
