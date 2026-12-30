// tools/medir_plantilla.mjs
// Mide un personaje modular (cuerpo + ropa aparte, docs/PLANTILLA_PERSONAJE_BASE.md) en poses extremas que los clips del
// juego casi no llegan a hacer: codo a 130°, brazo arriba, muñeca y brazo girados, cuello, rodilla y cadera dobladas.
// Por pose y por malla:
//  - estira: lo que más crece una arista respecto a la pose de enlace (cm). Una articulación sana estira 1-3 cm.
//  - aplasta: superficie (cm², medida en reposo) de los triángulos que quedan con menos de un 35 % de su área (pellizco
//    del codo, «caramelo» de la muñeca). En área y no en número: una malla más fina no cuenta más.
//  - ropa: vértices de la ropa dentro del cuerpo (los del pliegue, contra otro hueso, aparte) y holgura mínima.
// Y los anillos de vértices de cada articulación: cuántos caben en la zona que se dobla (la plantilla pide 3).
// Aplica los huesos de torsión (client/js/player/twistBones.js) si el cuerpo los trae, como el juego.
// --dqs: piel por cuaterniones duales (lo que en Blender es «Preserve Volume»), para ver cuánto cambiaría. El juego (three.js)
// usa la lineal: esto solo mide.
// Uso: node tools/medir_plantilla.mjs <personaje.glb> [--json salida.json] [--sin-torsion] [--dqs]
import fs from 'node:fs';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { dequantize } from '@gltf-transform/functions';
import { rotateBoneWorld } from '../client/js/player/boneIK.js';
import { createTwistRig } from '../client/js/player/twistBones.js';

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const jsonOut = flag('--json');
const noTwist = args.includes('--sin-torsion');
const DQS = args.includes('--dqs');
const file = args.find((a) => !a.startsWith('--'));
if (!file) throw new Error('uso: medir_plantilla.mjs <personaje.glb> [--json salida.json] [--sin-torsion]');

await MeshoptDecoder.ready;
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(file);
// Los .glb del juego van cuantizados (meshopt): enteros con la escala metida en cada esqueleto. A flotantes primero.
await doc.transform(dequantize());
const root = doc.getRoot();
const skin = root.listSkins()[0];
const jointNodes = skin.listJoints();
// Toda la escena en three (la armadura puede ir a escala 0,01 bajo un nodo)
const objOf = new Map();
const build = (node, parent) => {
  const isJoint = jointNodes.includes(node);
  const o = isJoint ? new THREE.Bone() : new THREE.Object3D();
  o.name = node.getName().replace(/^mixamorig\d*:/, '');
  o.position.fromArray(node.getTranslation());
  o.quaternion.fromArray(node.getRotation());
  o.scale.fromArray(node.getScale());
  parent.add(o);
  objOf.set(node, o);
  for (const c of node.listChildren()) build(c, o);
};
const scene = new THREE.Group();
for (const n of root.getDefaultScene().listChildren()) build(n, scene);
scene.updateMatrixWorld(true);
const bones = jointNodes.map((n) => /** @type {THREE.Bone} */ (objOf.get(n)));
const ibmArr = skin.getInverseBindMatrices().getArray();
const ibm = bones.map((_, i) => new THREE.Matrix4().fromArray(ibmArr, i * 16));
const skeleton = new THREE.Skeleton(bones, ibm);
const byName = new Map(bones.map((b) => [b.name, b]));
const restQ = bones.map((b) => b.quaternion.clone());
const twist = noTwist ? null : createTwistRig(byName, skeleton);

// Mallas: la más grande con piel es el cuerpo; las demás, ropa
const meshes = [];
for (const node of root.listNodes()) {
  if (!node.getMesh() || !node.getSkin()) continue;
  // Cada malla con su propio esqueleto: el armado del juego deja uno por malla (mismos huesos, otro orden posible)
  const own = node.getSkin();
  const ownIbm = own.getInverseBindMatrices().getArray();
  for (const prim of node.getMesh().listPrimitives()) {
    meshes.push({
      name: node.getName() || node.getMesh().getName(),
      bones: own.listJoints().map((j) => objOf.get(j)),
      ibm: own.listJoints().map((_, i) => new THREE.Matrix4().fromArray(ownIbm, i * 16)),
      pos: prim.getAttribute('POSITION').getArray(),
      J: prim.getAttribute('JOINTS_0').getArray(),
      W: prim.getAttribute('WEIGHTS_0').getArray(),
      index: prim.getIndices().getArray()
    });
  }
}
meshes.sort((a, b) => b.index.length - a.index.length);
const [body, ...clothes] = meshes;

/** Cuaternión dual (real, dual) de una matriz rígida. */
function toDQ(M) {
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(M));
  const t = new THREE.Vector3().setFromMatrixPosition(M);
  // dual = 0,5 · (0, t) · q
  const d = new THREE.Quaternion(t.x, t.y, t.z, 0).multiply(q);
  return [q, new THREE.Quaternion(d.x / 2, d.y / 2, d.z / 2, d.w / 2)];
}
function skinnedDQ(m, mats) {
  const dq = mats.map(toDQ);
  const n = m.pos.length / 3;
  const out = new Float32Array(n * 3);
  const r = new THREE.Quaternion(), d = new THREE.Quaternion(), v = new THREE.Vector3(), tq = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    r.set(0, 0, 0, 0); d.set(0, 0, 0, 0);
    let first = null;
    for (let k = 0; k < 4; k++) {
      let w = m.W[i * 4 + k];
      if (!w) continue;
      const [qr, qd] = dq[m.J[i * 4 + k]];
      if (!first) first = qr;
      else if (first.dot(qr) < 0) w = -w; // mismo hemisferio
      r.x += qr.x * w; r.y += qr.y * w; r.z += qr.z * w; r.w += qr.w * w;
      d.x += qd.x * w; d.y += qd.y * w; d.z += qd.z * w; d.w += qd.w * w;
    }
    const len = Math.hypot(r.x, r.y, r.z, r.w) || 1;
    r.set(r.x / len, r.y / len, r.z / len, r.w / len);
    d.set(d.x / len, d.y / len, d.z / len, d.w / len);
    // t = 2 · dual · conj(real)
    tq.copy(d).multiply(new THREE.Quaternion(-r.x, -r.y, -r.z, r.w));
    v.fromArray(m.pos, i * 3).applyQuaternion(r).add(new THREE.Vector3(tq.x * 2, tq.y * 2, tq.z * 2)).toArray(out, i * 3);
  }
  return out;
}
function skinned(m) {
  scene.updateMatrixWorld(true);
  const mats = m.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, m.ibm[i]));
  if (DQS) return skinnedDQ(m, mats);
  const n = m.pos.length / 3;
  const out = new Float32Array(n * 3);
  const v = new THREE.Vector3(), t = new THREE.Vector3(), acc = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromArray(m.pos, i * 3);
    acc.set(0, 0, 0);
    let ws = 0;
    for (let k = 0; k < 4; k++) {
      const w = m.W[i * 4 + k];
      if (!w) continue;
      ws += w;
      acc.addScaledVector(t.copy(v).applyMatrix4(mats[m.J[i * 4 + k]]), w);
    }
    acc.divideScalar(ws || 1).toArray(out, i * 3);
  }
  return out;
}
const resetPose = () => bones.forEach((b, i) => b.quaternion.copy(restQ[i]));
resetPose();
const bindBody = skinned(body);
const bindClothes = clothes.map(skinned);
const box = new THREE.Box3().setFromArray(bindBody);
const unit = 1.75 / (box.max.y - box.min.y); // a metros (alto de la plantilla)

// ---------- Anillos en las articulaciones ----------
const wp = (name) => byName.get(name)?.getWorldPosition(new THREE.Vector3());
const JOINTS = {
  codoI: ['LeftForeArm', 'LeftHand', 0.04, 0.075], codoD: ['RightForeArm', 'RightHand', 0.04, 0.075],
  rodillaI: ['LeftLeg', 'LeftFoot', 0.05, 0.1], rodillaD: ['RightLeg', 'RightFoot', 0.05, 0.1],
  hombroI: ['LeftArm', 'LeftForeArm', 0.05, 0.1], hombroD: ['RightArm', 'RightForeArm', 0.05, 0.1]
};
function rings(pos, index) {
  const out = {};
  for (const [k, [jn, cn, half, radius]] of Object.entries(JOINTS)) {
    const J = wp(jn), C = wp(cn);
    if (!J || !C) continue;
    const a = C.clone().sub(J).normalize();
    const H = half / unit, R = radius / unit;
    const axial = [];
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    const inZone = (v) => {
      const s = v.clone().sub(J).dot(a);
      const r = v.clone().sub(J).addScaledVector(a, -s).length();
      return Math.abs(s) <= H && r <= R;
    };
    for (let f = 0; f < index.length; f += 3) {
      for (let e = 0; e < 3; e++) {
        p.fromArray(pos, index[f + e] * 3);
        q.fromArray(pos, index[f + ((e + 1) % 3)] * 3);
        if (inZone(p) && inZone(q)) axial.push(Math.abs(q.clone().sub(p).dot(a)) * unit);
      }
    }
    if (axial.length < 6) continue;
    axial.sort((x, y) => x - y);
    const p90 = axial[Math.floor(axial.length * 0.9)];
    out[k] = { anillos: +((2 * half) / p90).toFixed(1), aristaAxialP90cm: +(p90 * 100).toFixed(1) };
  }
  return out;
}

// ---------- Poses extremas ----------
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1), BACK = new THREE.Vector3(0, 0, -1);
const dir = (a, b) => wp(b).sub(wp(a)).normalize();
const turnToward = (boneName, childName, toward, angle) => {
  scene.updateMatrixWorld(true);
  const u = dir(boneName, childName);
  const axis = new THREE.Vector3().crossVectors(u, toward);
  if (axis.lengthSq() < 1e-6) return;
  rotateBoneWorld(byName.get(boneName), axis.normalize(), angle);
};
const spin = (boneName, childName, angle) => {
  scene.updateMatrixWorld(true);
  rotateBoneWorld(byName.get(boneName), dir(boneName, childName), angle);
};
const deg = (d) => (d * Math.PI) / 180;
const SIDES = [['Left', 1], ['Right', -1]];
const POSES = {
  codo_130: () => { for (const [s] of SIDES) turnToward(`${s}ForeArm`, `${s}Hand`, FWD, deg(130)); },
  brazo_arriba: () => { for (const [s] of SIDES) turnToward(`${s}Arm`, `${s}ForeArm`, UP, deg(105)); },
  brazo_al_frente_codo_120: () => { for (const [s] of SIDES) { turnToward(`${s}Arm`, `${s}ForeArm`, FWD, deg(80)); turnToward(`${s}ForeArm`, `${s}Hand`, UP, deg(120)); } },
  // (la mano gira alrededor del eje del antebrazo: pronación)
  munieca_giro_90: () => { for (const [s, k] of SIDES) { scene.updateMatrixWorld(true); rotateBoneWorld(byName.get(`${s}Hand`), dir(`${s}ForeArm`, `${s}Hand`), k * deg(90)); } },
  brazo_giro_60: () => { for (const [s, k] of SIDES) spin(`${s}Arm`, `${s}ForeArm`, k * deg(60)); },
  apuntar_extremo: () => { for (const [s, k] of SIDES) { turnToward(`${s}Arm`, `${s}ForeArm`, FWD, deg(85)); turnToward(`${s}ForeArm`, `${s}Hand`, UP, deg(110)); scene.updateMatrixWorld(true); rotateBoneWorld(byName.get(`${s}Hand`), dir(`${s}ForeArm`, `${s}Hand`), k * deg(80)); } },
  cuello: () => { scene.updateMatrixWorld(true); rotateBoneWorld(byName.get('neck') || byName.get('Neck'), UP, deg(55)); scene.updateMatrixWorld(true); rotateBoneWorld(byName.get('Head'), new THREE.Vector3(1, 0, 0), deg(30)); },
  rodilla_130: () => { for (const [s] of SIDES) turnToward(`${s}Leg`, `${s}Foot`, BACK, deg(130)); },
  cadera_100: () => { for (const [s] of SIDES) turnToward(`${s}UpLeg`, `${s}Leg`, FWD, deg(100)); }
};

const triArea = (p, a, b, c) => {
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
};
const edgeLen = (p, a, b) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
const domBone = (m, v) => {
  let best = 0, bw = -1;
  for (let k = 0; k < 4; k++) if (m.W[v * 4 + k] > bw) { bw = m.W[v * 4 + k]; best = m.J[v * 4 + k]; }
  return best;
};
function deform(m, bindP, p) {
  let grow = 0, squash = 0, minRatio = 1, where = '', growAt = '';
  for (let f = 0; f < m.index.length; f += 3) {
    const [a, b, c] = [m.index[f], m.index[f + 1], m.index[f + 2]];
    const a0 = triArea(bindP, a, b, c);
    if (a0 > 1e-10) {
      const r = triArea(p, a, b, c) / a0;
      if (r < 0.35) squash += a0 * unit * unit * 1e4;
      if (r < minRatio) { minRatio = r; where = m.bones[domBone(m, a)].name; }
    }
    for (const [x, y] of [[a, b], [b, c], [c, a]]) {
      const g = (edgeLen(p, x, y) - edgeLen(bindP, x, y)) * unit;
      if (g > grow) { grow = g; growAt = `${m.bones[domBone(m, x)].name}-${m.bones[domBone(m, y)].name}`; }
    }
  }
  return { estiraCm: +(grow * 100).toFixed(1), estiraDonde: growAt, aplastadosCm2: +squash.toFixed(1), areaMinima: +minRatio.toFixed(2), donde: where };
}
function clearance(bodyP, clothM, clothP) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(bodyP, 3));
  g.setIndex(new THREE.BufferAttribute(body.index, 1));
  const bvh = new MeshBVH(g);
  const tri = new THREE.Triangle(), n = new THREE.Vector3(), v = new THREE.Vector3();
  let inside = 0, crease = 0, min = Infinity;
  for (let i = 0; i < clothP.length / 3; i++) {
    v.fromArray(clothP, i * 3);
    const hit = bvh.closestPointToPoint(v);
    const f = hit.faceIndex * 3;
    tri.setFromAttributeAndIndices(g.getAttribute('position'), body.index[f], body.index[f + 1], body.index[f + 2]);
    tri.getNormal(n);
    const d = (v.clone().sub(hit.point).dot(n) >= 0 ? hit.distance : -hit.distance) * unit;
    min = Math.min(min, d);
    if (d < 0) (clothM.bones[domBone(clothM, i)] === body.bones[domBone(body, body.index[f])] ? inside++ : crease++);
  }
  return { dentro: inside, pliegue: crease, holguraMinMm: +(min * 1000).toFixed(1) };
}

const report = {
  archivo: file,
  triangulos: Object.fromEntries(meshes.map((m) => [m.name, m.index.length / 3])),
  huesosTorsion: twist ? twist.bones.map((b) => b.name) : [],
  anillos: { [body.name]: rings(bindBody, body.index), ...Object.fromEntries(clothes.map((c, i) => [c.name, rings(bindClothes[i], c.index)])) },
  poses: {}
};
for (const [name, set] of Object.entries(POSES)) {
  resetPose();
  set();
  twist?.apply();
  const bp = skinned(body);
  const row = { [body.name]: deform(body, bindBody, bp) };
  clothes.forEach((c, i) => {
    const cp = skinned(c);
    row[c.name] = { ...deform(c, bindClothes[i], cp), ...clearance(bp, c, cp) };
  });
  report.poses[name] = row;
}
resetPose();

if (DQS) console.log('Piel por cuaterniones duales (--dqs): el juego usa la lineal');
console.log(`${file}: ${Object.entries(report.triangulos).map(([k, v]) => `${k} ${v}`).join(', ')} triángulos; torsión: ${report.huesosTorsion.join(', ') || 'no'}`);
console.log('Anillos en la zona que se dobla (pide 3):');
for (const [m, r] of Object.entries(report.anillos)) console.log(`  ${m}: ${Object.entries(r).map(([k, v]) => `${k} ${v.anillos}`).join(', ')}`);
console.log('pose'.padEnd(26), 'malla'.padEnd(12), 'estira cm'.padStart(9), 'aplast cm²'.padStart(10), 'área mín'.padStart(9), '  dónde', '   ropa dentro/pliegue/holgura mm');
for (const [pose, row] of Object.entries(report.poses)) {
  for (const [m, r] of Object.entries(row)) {
    console.log(pose.padEnd(26), m.padEnd(12), String(r.estiraCm).padStart(9), String(r.aplastadosCm2).padStart(10), String(r.areaMinima).padStart(9), `  ${r.donde.padEnd(18)}`, r.dentro !== undefined ? ` ${r.dentro}/${r.pliegue}/${r.holguraMinMm}` : '');
  }
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(report, null, 2));
