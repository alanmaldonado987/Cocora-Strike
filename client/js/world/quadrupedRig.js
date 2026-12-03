// client/js/world/quadrupedRig.js
// Esqueleto automático para los animales de cuatro patas en GLB (jaguar, danta y oso de Meshy, chigüiro del repo).
// Esos modelos vienen sin huesos (el rigging de Meshy es solo para humanoides), así que las patas no se movían:
// el animal se deslizaba balanceándose. Aquí se reparte la malla en patas, cabeza y cola según su forma y se le
// pone un hueso a cada parte; wildlife.js ya anima esos pivotes (paso, cabeza que pasta o mira, cola).
//
// Cómo se reparte (modelo con el frente hacia +Z y la Y hacia arriba):
// - Pies: los vértices del 12 % más bajo se agrupan en 4 por delante/detrás y por lado: el centro de cada grupo es
//   el de una pata.
// - Vientre: lo más bajo del cuerpo entre las patas; las patas van del suelo hasta un poco por encima de él.
// - Cabeza: lo que queda por delante de las patas delanteras; cola: lo que queda por detrás de las traseras.
// - Pesos suaves (la articulación se dobla, no se corta) y dos influencias por vértice: la parte y el cuerpo.
// Si la malla no tiene esa forma (p. ej. varias mallas o pies que no se separan en cuatro), no se toca.

import * as THREE from 'three';

const BONE_ROOT = 0;
const BONE_LEGS = [1, 2, 3, 4]; // FL, FR, BL, BR
const BONE_HEAD = 5;
const BONE_TAIL = 6;

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Pesos y posición de los huesos (en el espacio de la malla) para una geometría; se calcula una vez por geometría
 * (las copias del modelo la comparten) y se guarda en geometry.userData.quadRig. null si no se pudo.
 * @param {THREE.BufferGeometry} geo
 * @param {THREE.Matrix4} toRoot de la malla al espacio del modelo (frente +Z, arriba +Y)
 */
function buildRigData(geo, toRoot) {
  if (geo.userData.quadRig !== undefined) return geo.userData.quadRig;
  geo.userData.quadRig = null;
  const pos = geo.attributes.position;
  const n = pos.count;
  const P = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  let minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(toRoot);
    P[i * 3] = v.x;
    P[i * 3 + 1] = v.y;
    P[i * 3 + 2] = v.z;
    minY = Math.min(minY, v.y);
    maxY = Math.max(maxY, v.y);
    minZ = Math.min(minZ, v.z);
    maxZ = Math.max(maxZ, v.z);
  }
  const H = maxY - minY;
  const L = maxZ - minZ;
  if (!(H > 0) || !(L > 0)) return null;

  // Pies: vértices bajos, en 4 grupos
  const footY = minY + H * 0.12;
  let fx = 0, fz = 0, fn = 0;
  for (let i = 0; i < n; i++) if (P[i * 3 + 1] < footY) { fx += P[i * 3]; fz += P[i * 3 + 2]; fn++; }
  if (fn < 8) return null;
  const cx = fx / fn;
  const cz = fz / fn;
  const feet = [0, 1, 2, 3].map(() => ({ x: 0, z: 0, n: 0 }));
  const quad = (x, z) => (z >= cz ? 0 : 2) + (x >= cx ? 0 : 1); // 0 FL, 1 FR, 2 BL, 3 BR (izquierda = +X)
  for (let i = 0; i < n; i++) {
    if (P[i * 3 + 1] >= footY) continue;
    const f = feet[quad(P[i * 3], P[i * 3 + 2])];
    f.x += P[i * 3];
    f.z += P[i * 3 + 2];
    f.n++;
  }
  if (feet.some((f) => f.n < 3)) return null;
  for (const f of feet) {
    f.x /= f.n;
    f.z /= f.n;
  }
  const frontZ = (feet[0].z + feet[1].z) / 2;
  const backZ = (feet[2].z + feet[3].z) / 2;
  if (frontZ - backZ < L * 0.15) return null;
  const halfGauge = Math.max(Math.abs(feet[0].x - feet[1].x), Math.abs(feet[2].x - feet[3].x)) / 2;
  const legR = Math.max(halfGauge * 0.95, L * 0.06);

  // Vientre: lo más bajo del cuerpo en el tramo entre las patas, lejos de ellas
  let belly = Infinity;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (z < backZ + (frontZ - backZ) * 0.3 || z > backZ + (frontZ - backZ) * 0.7) continue;
    if (Math.abs(x - cx) > halfGauge * 0.6) continue;
    if (y < belly) belly = y;
  }
  if (!Number.isFinite(belly) || belly < minY + H * 0.12) belly = minY + H * 0.4;
  const legTop = belly + H * 0.08;
  const legBlend = H * 0.2;

  const neckZ = frontZ + L * 0.05;
  const tailZ = backZ - L * 0.08;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  const headY = { s: 0, n: 0 };
  const tailY = { s: 0, n: 0 };
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    let bone = BONE_ROOT;
    let w = 0;
    const q = quad(x, z);
    const f = feet[q];
    if (y < legTop && Math.hypot(x - f.x, z - f.z) < legR) {
      bone = BONE_LEGS[q];
      w = smooth(legTop, legTop - legBlend, y);
    } else if (z > neckZ && y > belly) {
      bone = BONE_HEAD;
      w = smooth(neckZ, neckZ + L * 0.12, z);
      if (z < neckZ + L * 0.08) { headY.s += y; headY.n++; }
    } else if (z < tailZ) {
      bone = BONE_TAIL;
      w = smooth(tailZ, tailZ - L * 0.1, z);
      if (z > tailZ - L * 0.06) { tailY.s += y; tailY.n++; }
    }
    skinIndex[i * 4] = bone;
    skinIndex[i * 4 + 1] = BONE_ROOT;
    skinWeight[i * 4] = w;
    skinWeight[i * 4 + 1] = 1 - w;
  }
  const pivots = [
    new THREE.Vector3(0, 0, 0),
    ...feet.map((f) => new THREE.Vector3(f.x, legTop, f.z)),
    new THREE.Vector3(cx, headY.n ? headY.s / headY.n : (belly + maxY) / 2, neckZ),
    new THREE.Vector3(cx, tailY.n ? tailY.s / tailY.n : (belly + maxY) / 2, tailZ)
  ];
  // Los huesos van en el espacio de la malla
  const toMesh = toRoot.clone().invert();
  for (const p of pivots.slice(1)) p.applyMatrix4(toMesh);
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geo.userData.quadRig = { pivots };
  return geo.userData.quadRig;
}

/**
 * Cambia la malla del animal por una con esqueleto y devuelve sus huesos para animarlos, o null si no se pudo.
 * @param {THREE.Object3D} model copia del GLB (frente hacia +Z)
 * @returns {null | { legs: THREE.Bone[], head: THREE.Bone, tail: THREE.Bone }}
 */
export function rigQuadruped(model) {
  const meshes = [];
  model.traverse((o) => {
    if (o.isMesh && !o.isSkinnedMesh) meshes.push(o);
  });
  if (meshes.length !== 1) return null;
  const mesh = meshes[0];
  model.updateMatrixWorld(true);
  const toRoot = model.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  // Los huesos giran en los ejes de la malla: solo vale si la malla no está girada respecto del modelo
  const q = new THREE.Quaternion();
  toRoot.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  if (Math.abs(q.w) < 0.999) return null;
  const data = buildRigData(mesh.geometry, toRoot);
  if (!data) return null;

  const skinned = new THREE.SkinnedMesh(mesh.geometry, mesh.material);
  skinned.name = mesh.name;
  skinned.position.copy(mesh.position);
  skinned.quaternion.copy(mesh.quaternion);
  skinned.scale.copy(mesh.scale);
  skinned.castShadow = mesh.castShadow;
  skinned.receiveShadow = mesh.receiveShadow;
  skinned.frustumCulled = false; // los huesos mueven la malla fuera de su caja original
  const bones = data.pivots.map((p, i) => {
    const b = new THREE.Bone();
    b.name = ['root', 'legFL', 'legFR', 'legBL', 'legBR', 'head', 'tail'][i];
    b.position.copy(p);
    return b;
  });
  for (let i = 1; i < bones.length; i++) bones[0].add(bones[i]);
  skinned.add(bones[0]);
  mesh.parent.add(skinned);
  mesh.parent.remove(mesh);
  skinned.updateMatrixWorld(true);
  skinned.bind(new THREE.Skeleton(bones));
  return { legs: bones.slice(1, 5), head: bones[BONE_HEAD], tail: bones[BONE_TAIL] };
}
