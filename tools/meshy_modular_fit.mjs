// tools/meshy_modular_fit.mjs
// Personaje modular de prueba: toma el cuerpo con esqueleto de Meshy (cuerpo_rig.glb) y el mismo personaje con
// chaqueta (vestido_modelo.glb, sin esqueleto) que dejó tools/meshy_modular.mjs, y arma un .glb con dos mallas que
// comparten el esqueleto: el cuerpo entero (sin borrar caras) y la chaqueta aparte.
//   1. Alinea el vestido sobre el cuerpo con piernas y cabeza, que son iguales en los dos (ICP con escala).
//   2. La chaqueta son las caras del vestido de color oliva cuyo hueso más cercano es del tronco o los brazos.
//   3. Empuja cada vértice de la chaqueta hasta quedar a CLEARANCE del cuerpo y le copia los pesos del punto del
//      cuerpo más cercano (así se dobla igual que lo que tiene debajo).
//   4. Mide: triángulos, bordes abiertos del cuerpo, holgura en reposo y en cada cuadro de caminar y correr.
// Antes del paso 3, los ajustes de la plantilla sobre el cuerpo (tools/lib/plantillaPesos.mjs; docs/PLANTILLA_PERSONAJE_BASE.md):
// anillos en codos, rodillas y hombros, pesos suavizados en las articulaciones y huesos de torsión en los brazos. La ropa
// los hereda al copiar los pesos. --sin-ajustes los salta (para comparar).
// Uso: node tools/meshy_modular_fit.mjs <carpeta> [--holgura 0.015] [--sin-ajustes] [--salida personaje_modular.glb]
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { refineJointLoops, smoothJointWeights, addTwistBones } from './lib/plantillaPesos.mjs';

const dir = process.argv[2];
if (!dir) throw new Error('Falta la carpeta');
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const CLEARANCE = Number(arg('holgura', 0.015));
const HEM_THIGH = Number(arg('bajo', 1));
// La cadera y el arranque del muslo entran porque el bajo de la chaqueta les queda encima; el color separa la licra.
const JACKET_BONES = /Hips|UpLeg|Spine|Neck|Shoulder|LeftArm$|RightArm$|ForeArm$|ArmTwist$/;
const AJUSTES = !process.argv.includes('--sin-ajustes');

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

// ---------- Cuerpo con esqueleto ----------
const bodyDoc = await io.read(path.join(dir, 'cuerpo_rig.glb'));
const bodyNode = bodyDoc.getRoot().listNodes().find((n) => n.getMesh() && n.getSkin());
if (!bodyNode) throw new Error('El cuerpo no trae malla con esqueleto');
const skin = bodyNode.getSkin();
const joints = skin.listJoints();
const jointNames = joints.map((j) => j.getName().replace(/^mixamorig:?/, ''));
const ibm = skin.getInverseBindMatrices().getArray();
const bindMats = joints.map((j, i) => new THREE.Matrix4().fromArray(j.getWorldMatrix()).multiply(new THREE.Matrix4().fromArray(ibm, i * 16)));
const bodyPrims = bodyNode.getMesh().listPrimitives();
if (bodyPrims.length !== 1) console.warn(`El cuerpo tiene ${bodyPrims.length} primitivas: se usa la primera`);
const bodyPrim = bodyPrims[0];
console.log('Nodo del cuerpo:', bodyNode.getName(), 'matriz', bodyNode.getMatrix().map((v) => +v.toFixed(3)).join(','));
console.log('Huesos:', jointNames.length, jointNames.join(' '));
// Todos los huesos deben dar la misma matriz de amarre (la «bind shape»): si no, la ropa no se podría poner en su espacio.
const bindShape = bindMats[0].clone();
const bindSpread = Math.max(...bindMats.map((m) => m.elements.reduce((s, v, k) => Math.max(s, Math.abs(v - bindShape.elements[k])), 0)));
console.log('Diferencia entre matrices de amarre:', bindSpread.toExponential(2));

// ---------- Ajustes de la plantilla sobre el cuerpo (antes de copiar sus pesos a la ropa) ----------
if (AJUSTES) {
  const at = (n) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(joints[jointNames.indexOf(n)].getWorldMatrix()));
  const zones = [];
  for (const s of ['Left', 'Right']) {
    // [articulación, hacia dónde va el hueso, media zona que se dobla, radio del miembro] (m)
    zones.push({ name: `codo${s}`, center: at(`${s}ForeArm`), tip: at(`${s}Hand`), half: 0.04, radius: 0.075 });
    zones.push({ name: `rodilla${s}`, center: at(`${s}Leg`), tip: at(`${s}Foot`), half: 0.05, radius: 0.1 });
    zones.push({ name: `hombro${s}`, center: at(`${s}Arm`), tip: at(`${s}ForeArm`), half: 0.05, radius: 0.1 });
  }
  const loops = refineJointLoops(bodyPrim, zones, bindShape);
  console.log('Anillos en articulaciones:', loops);
  // Codos y rodillas, poco (más suavizado los pellizca más al doblarse); hombros, cuello y cadera, mucho (estiran menos).
  // Medido con tools/medir_plantilla.mjs: ver docs/PLANTILLA_PERSONAJE_BASE.md.
  const hinge = zones.filter((z) => /codo|rodilla/.test(z.name)).map((z) => ({ center: z.center, radius: /codo/.test(z.name) ? 0.07 : 0.08 }));
  const ball = zones.filter((z) => /hombro/.test(z.name)).map((z) => ({ center: z.center, radius: 0.145 }));
  for (const s of ['Left', 'Right']) ball.push({ center: at(`${s}UpLeg`), radius: 0.16 });
  ball.push({ center: at('Neck'), radius: 0.13 });
  console.log('Pesos suavizados (codos y rodillas):', smoothJointWeights(bodyPrim, hinge, bindShape, { rounds: 3, factor: 0.5 }));
  const ballRounds = Number(arg('vueltas-hombro', 8));
  if (ballRounds) console.log('Pesos suavizados (hombros, cuello, cadera):', smoothJointWeights(bodyPrim, ball, bindShape, { rounds: ballRounds, factor: 0.5 }));
  const prefix = joints[0].getName().match(/^mixamorig\d*:/)?.[0] ?? '';
  if (!process.argv.includes('--sin-torsion')) console.log('Huesos de torsión:', addTwistBones(bodyDoc, skin, [bodyPrim], bindShape, (n) => prefix + n));
  // El resto del script ve los huesos nuevos como los demás
  for (const j of skin.listJoints().slice(joints.length)) {
    joints.push(j);
    jointNames.push(j.getName().replace(/^mixamorig:?/, ''));
    bindMats.push(bindShape.clone());
  }
}

function skinnedPositions(prim, mats) {
  const pos = prim.getAttribute('POSITION').getArray();
  const jn = prim.getAttribute('JOINTS_0').getArray();
  const wt = prim.getAttribute('WEIGHTS_0').getArray();
  const out = new Float32Array(pos.length);
  const v = new THREE.Vector3();
  const acc = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  for (let i = 0; i < pos.length / 3; i++) {
    v.fromArray(pos, i * 3);
    acc.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = wt[i * 4 + k];
      if (w) acc.addScaledVector(tmp.copy(v).applyMatrix4(mats[jn[i * 4 + k]]), w);
    }
    acc.toArray(out, i * 3);
  }
  return out;
}

const bodyIndex = bodyPrim.getIndices().getArray();
const bodyJ = bodyPrim.getAttribute('JOINTS_0').getArray();
const bodyW = bodyPrim.getAttribute('WEIGHTS_0').getArray();
const bodyVertCount = bodyPrim.getAttribute('POSITION').getCount();

/** Geometría con BVH; `soldar` une los vértices repetidos por las costuras de la textura para medir bordes abiertos. */
function bodyGeometry(positions) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(new THREE.BufferAttribute(bodyIndex, 1));
  g.boundsTree = new MeshBVH(g);
  return g;
}
const bodyRest = skinnedPositions(bodyPrim, bindMats);
const bodyGeo = bodyGeometry(bodyRest);
const bodyBox = new THREE.Box3().setFromBufferAttribute(bodyGeo.getAttribute('position'));
const H = bodyBox.max.y - bodyBox.min.y;
console.log(`Cuerpo: ${bodyVertCount} vértices, ${bodyIndex.length / 3} triángulos, alto ${H.toFixed(3)} m`);

// Normales de cara y de vértice (soldados por posición) para saber qué es afuera.
function weldMap(positions, eps = 1e-5) {
  const map = new Map();
  const id = new Int32Array(positions.length / 3);
  let n = 0;
  for (let i = 0; i < id.length; i++) {
    const key = `${Math.round(positions[i * 3] / eps)},${Math.round(positions[i * 3 + 1] / eps)},${Math.round(positions[i * 3 + 2] / eps)}`;
    let k = map.get(key);
    if (k === undefined) map.set(key, (k = n++));
    id[i] = k;
  }
  return { id, count: n };
}

function openEdges(positions, index) {
  const { id } = weldMap(positions);
  const edges = new Map();
  let degenerate = 0;
  for (let f = 0; f < index.length; f += 3) {
    const a = id[index[f]], b = id[index[f + 1]], c = id[index[f + 2]];
    if (a === b || b === c || a === c) degenerate++;
    for (const [u, w] of [[a, b], [b, c], [c, a]]) {
      const key = u < w ? `${u}_${w}` : `${w}_${u}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let open = 0, nonManifold = 0;
  for (const c of edges.values()) {
    if (c === 1) open++;
    else if (c > 2) nonManifold++;
  }
  return { open, nonManifold, degenerate, edges: edges.size };
}

const tri = new THREE.Triangle();
const ta = new THREE.Vector3(), tb = new THREE.Vector3(), tc = new THREE.Vector3();
/** Punto del cuerpo más cercano: posición, normal de la cara, distancia con signo (+ afuera) y pesos interpolados. */
function closestOnBody(geo, p, target = {}) {
  const hit = geo.boundsTree.closestPointToPoint(p);
  const pos = geo.getAttribute('position').array;
  const f = hit.faceIndex * 3;
  const ia = bodyIndex[f], ib = bodyIndex[f + 1], ic = bodyIndex[f + 2];
  ta.fromArray(pos, ia * 3);
  tb.fromArray(pos, ib * 3);
  tc.fromArray(pos, ic * 3);
  tri.set(ta, tb, tc);
  const n = tri.getNormal(new THREE.Vector3());
  const bary = tri.getBarycoord(hit.point, new THREE.Vector3());
  target.point = hit.point.clone();
  target.normal = n;
  target.signed = new THREE.Vector3().subVectors(p, hit.point).dot(n) >= 0 ? hit.distance : -hit.distance;
  target.face = hit.faceIndex;
  target.verts = [ia, ib, ic];
  target.bary = [bary.x, bary.y, bary.z];
  return target;
}

function blendWeights(verts, bary) {
  const w = new Map();
  verts.forEach((v, k) => {
    for (let j = 0; j < 4; j++) {
      const ww = bodyW[v * 4 + j] * bary[k];
      if (ww > 0) w.set(bodyJ[v * 4 + j], (w.get(bodyJ[v * 4 + j]) ?? 0) + ww);
    }
  });
  const top = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0) || 1;
  while (top.length < 4) top.push([0, 0]);
  return top.map(([j, ww]) => [j, ww / sum]);
}

// ---------- Personaje vestido (sin esqueleto) ----------
const dressDoc = await io.read(path.join(dir, 'vestido_modelo.glb'));
const dressNode = dressDoc.getRoot().listNodes().find((n) => n.getMesh());
const dressPrim = dressNode.getMesh().listPrimitives()[0];
const dressWorld = new THREE.Matrix4().fromArray(dressNode.getWorldMatrix());
const dPosRaw = dressPrim.getAttribute('POSITION').getArray();
const dUV = dressPrim.getAttribute('TEXCOORD_0').getArray();
const dIndex = dressPrim.getIndices().getArray();
const dCount = dPosRaw.length / 3;
const dPos = new Float32Array(dPosRaw.length);
const vv = new THREE.Vector3();
for (let i = 0; i < dCount; i++) vv.fromArray(dPosRaw, i * 3).applyMatrix4(dressWorld).toArray(dPos, i * 3);
console.log(`Vestido: ${dCount} vértices, ${dIndex.length / 3} triángulos`);

// 1. Alineación inicial por la caja: mismo alto, pies en el mismo sitio.
const dBox = new THREE.Box3().setFromArray(dPos);
const s0 = H / (dBox.max.y - dBox.min.y);
const align = new THREE.Matrix4()
  .makeTranslation((bodyBox.min.x + bodyBox.max.x) / 2, bodyBox.min.y, (bodyBox.min.z + bodyBox.max.z) / 2)
  .multiply(new THREE.Matrix4().makeScale(s0, s0, s0))
  .multiply(new THREE.Matrix4().makeTranslation(-(dBox.min.x + dBox.max.x) / 2, -dBox.min.y, -(dBox.min.z + dBox.max.z) / 2));

// 2. ICP con escala sobre lo que no cambia: piernas (bajo la mitad del muslo) y cabeza.
function umeyama(src, dst) {
  const n = src.length;
  const ms = new THREE.Vector3(), md = new THREE.Vector3();
  src.forEach((p) => ms.add(p));
  dst.forEach((p) => md.add(p));
  ms.divideScalar(n);
  md.divideScalar(n);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let varS = 0;
  for (let i = 0; i < n; i++) {
    const a = src[i].clone().sub(ms), b = dst[i].clone().sub(md);
    varS += a.lengthSq();
    const av = [a.x, a.y, a.z], bv = [b.x, b.y, b.z];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r][c] += bv[r] * av[c];
  }
  // Rotación por el método de Horn (cuaternión): autovector mayor de la matriz 4x4 simétrica.
  const [[Sxx, Sxy, Sxz], [Syx, Syy, Syz], [Szx, Szy, Szz]] = [[C[0][0], C[1][0], C[2][0]], [C[0][1], C[1][1], C[2][1]], [C[0][2], C[1][2], C[2][2]]];
  const N = [
    [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx],
    [Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
    [Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
    [Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz]
  ];
  let q = [1, 0, 0, 0];
  const shift = 1e3 * (Math.abs(Sxx) + Math.abs(Syy) + Math.abs(Szz) + 1);
  for (let it = 0; it < 200; it++) {
    const nq = N.map((row, r) => row.reduce((s, v, c) => s + v * q[c], 0) + shift * q[r]);
    const len = Math.hypot(...nq);
    q = nq.map((v) => v / len);
  }
  const R = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(q[1], q[2], q[3], q[0]));
  let num = 0;
  for (let i = 0; i < n; i++) num += dst[i].clone().sub(md).dot(src[i].clone().sub(ms).applyMatrix4(R));
  const s = num / varS;
  const t = md.clone().sub(ms.clone().applyMatrix4(R).multiplyScalar(s));
  return new THREE.Matrix4().makeTranslation(t.x, t.y, t.z).multiply(R).multiply(new THREE.Matrix4().makeScale(s, s, s));
}

const sampleIds = [];
for (let i = 0; i < dCount; i += 2) {
  const y = (dPos[i * 3 + 1] - dBox.min.y) / (dBox.max.y - dBox.min.y);
  if (y < 0.4 || y > 0.88) sampleIds.push(i);
}
for (let it = 0; it < 25; it++) {
  const src = [], dst = [];
  let err = 0;
  for (const i of sampleIds) {
    const p = vv.fromArray(dPos, i * 3).applyMatrix4(align).clone();
    const c = closestOnBody(bodyGeo, p);
    const d = Math.abs(c.signed);
    if (it > 3 && d > 0.03) continue;
    src.push(p);
    dst.push(c.point);
    err += d;
  }
  align.premultiply(umeyama(src, dst));
  if (it % 6 === 0 || it === 24) console.log(`  ICP ${it}: ${src.length} puntos, error medio ${((err / src.length) * 1000).toFixed(1)} mm`);
}
for (let i = 0; i < dCount; i++) vv.fromArray(dPos, i * 3).applyMatrix4(align).toArray(dPos, i * 3);

// 3. Color de la textura en cada cara (oliva = chaqueta).
const dMat = dressPrim.getMaterial();
const dTex = dMat.getBaseColorTexture();
const { data: texPx, info: texInfo } = await sharp(Buffer.from(dTex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
function sampleColor(u, v) {
  const x = Math.min(texInfo.width - 1, Math.max(0, Math.floor((u - Math.floor(u)) * texInfo.width)));
  const y = Math.min(texInfo.height - 1, Math.max(0, Math.floor((v - Math.floor(v)) * texInfo.height)));
  const k = (y * texInfo.width + x) * 4;
  return [texPx[k], texPx[k + 1], texPx[k + 2]];
}
const isOlive = ([r, g, b]) => g > b + 6 && g >= r - 4 && Math.max(r, g, b) > 30;

const faceCount = dIndex.length / 3;
const label = new Uint8Array(faceCount);
const faceBone = new Array(faceCount);
const fc = new THREE.Vector3();
for (let f = 0; f < faceCount; f++) {
  let olive = 0;
  // 4 muestras por cara: el centro y hacia cada esquina.
  for (const w of [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]]) {
    let u = 0, v = 0;
    for (let k = 0; k < 3; k++) {
      u += dUV[dIndex[f * 3 + k] * 2] * w[k];
      v += dUV[dIndex[f * 3 + k] * 2 + 1] * w[k];
    }
    if (isOlive(sampleColor(u, v))) olive++;
  }
  fc.set(0, 0, 0);
  for (let k = 0; k < 3; k++) fc.add(vv.fromArray(dPos, dIndex[f * 3 + k] * 3));
  fc.divideScalar(3);
  const c = closestOnBody(bodyGeo, fc);
  const top = blendWeights(c.verts, c.bary)[0][0];
  faceBone[f] = jointNames[top];
  label[f] = olive >= 2 && JACKET_BONES.test(jointNames[top]) ? 1 : 0;
}

// Vecindad de caras por aristas (soldando por posición) para limpiar islas.
const { id: dWeld } = weldMap(dPos, 1e-4);
const edgeFaces = new Map();
for (let f = 0; f < faceCount; f++) {
  for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
    const u = dWeld[dIndex[f * 3 + a]], w = dWeld[dIndex[f * 3 + b]];
    const key = u < w ? `${u}_${w}` : `${w}_${u}`;
    const l = edgeFaces.get(key);
    if (l) l.push(f);
    else edgeFaces.set(key, [f]);
  }
}
const nbrs = Array.from({ length: faceCount }, () => []);
for (const l of edgeFaces.values()) for (const a of l) for (const b of l) if (a !== b) nbrs[a].push(b);

function components(want) {
  const comp = new Int32Array(faceCount).fill(-1);
  const sizes = [];
  for (let f = 0; f < faceCount; f++) {
    if (label[f] !== want || comp[f] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    const stack = [f];
    comp[f] = id;
    while (stack.length) {
      const g = stack.pop();
      size++;
      for (const h of nbrs[g]) if (label[h] === want && comp[h] < 0) { comp[h] = id; stack.push(h); }
    }
    sizes.push(size);
  }
  return { comp, sizes };
}
// Borde parejo: cada cara toma lo que diga la mayoría de sus vecinas (el color de la textura deja el borde dentado).
for (let it = 0; it < 4; it++) {
  const next = new Uint8Array(label);
  for (let f = 0; f < faceCount; f++) {
    if (!nbrs[f].length || !JACKET_BONES.test(faceBone[f])) continue;
    const yes = nbrs[f].reduce((s, g) => s + label[g], 0);
    if (yes * 2 > nbrs[f].length) next[f] = 1;
    else if (yes * 2 < nbrs[f].length) next[f] = 0;
  }
  label.set(next);
}
// Huecos pequeños dentro de la chaqueta (cremallera, botones, sombras) pasan a chaqueta; islas sueltas, fuera.
{
  const { comp, sizes } = components(0);
  const biggest = sizes.indexOf(Math.max(...sizes));
  for (let f = 0; f < faceCount; f++) {
    if (label[f] === 0 && comp[f] !== biggest && sizes[comp[f]] < 400 && JACKET_BONES.test(faceBone[f])) label[f] = 1;
  }
  const j = components(1);
  const main = j.sizes.indexOf(Math.max(...j.sizes));
  for (let f = 0; f < faceCount; f++) if (label[f] === 1 && j.comp[f] !== main) label[f] = 0;
  console.log(`Chaqueta: ${label.reduce((s, v) => s + v, 0)} caras; islas descartadas: ${j.sizes.length - 1}`);
}

// 4. Malla de la chaqueta: vértices propios, empujados afuera hasta CLEARANCE, pesos del cuerpo.
const remap = new Int32Array(dCount).fill(-1);
const gIndex = [];
let gCount = 0;
for (let f = 0; f < faceCount; f++) {
  if (!label[f]) continue;
  for (let k = 0; k < 3; k++) {
    const i = dIndex[f * 3 + k];
    if (remap[i] < 0) remap[i] = gCount++;
    gIndex.push(remap[i]);
  }
}
const gPos = new Float32Array(gCount * 3);
const gUV = new Float32Array(gCount * 2);
for (let i = 0; i < dCount; i++) {
  if (remap[i] < 0) continue;
  gPos.set(dPos.subarray(i * 3, i * 3 + 3), remap[i] * 3);
  gUV.set(dUV.subarray(i * 2, i * 2 + 2), remap[i] * 2);
}
const { id: gWeld, count: gWeldCount } = weldMap(gPos, 1e-4);
const gNbr = Array.from({ length: gWeldCount }, () => new Set());
for (let f = 0; f < gIndex.length; f += 3) {
  for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
    gNbr[gWeld[gIndex[f + a]]].add(gWeld[gIndex[f + b]]);
    gNbr[gWeld[gIndex[f + b]]].add(gWeld[gIndex[f + a]]);
  }
}
// Desplazamiento por vértice soldado: empujar, suavizar el empuje con los vecinos y repetir.
const disp = new Float32Array(gWeldCount * 3);
const basePos = new Float32Array(gWeldCount * 3);
for (let i = 0; i < gCount; i++) basePos.set(gPos.subarray(i * 3, i * 3 + 3), gWeld[i] * 3);
let pushed = 0;
const PUSH_ROUNDS = 10;
for (let round = 0; round < PUSH_ROUNDS; round++) {
  pushed = 0;
  for (let w = 0; w < gWeldCount; w++) {
    const p = new THREE.Vector3().fromArray(basePos, w * 3).add(new THREE.Vector3().fromArray(disp, w * 3));
    const c = closestOnBody(bodyGeo, p);
    if (c.signed < CLEARANCE) {
      // Sale en la dirección del punto del cuerpo al vértice (o de la normal si está dentro o justo encima).
      const dirOut = c.signed > 0.002 ? p.clone().sub(c.point).normalize() : c.normal;
      const target = c.point.clone().addScaledVector(dirOut, CLEARANCE * 1.05);
      new THREE.Vector3().fromArray(disp, w * 3).add(target.sub(p)).toArray(disp, w * 3);
      pushed++;
    }
  }
  if (round < PUSH_ROUNDS - 4) {
    const sm = new Float32Array(disp);
    for (let w = 0; w < gWeldCount; w++) {
      const acc = new THREE.Vector3().fromArray(disp, w * 3);
      for (const n of gNbr[w]) acc.add(new THREE.Vector3().fromArray(disp, n * 3));
      acc.divideScalar(gNbr[w].size + 1);
      // Nunca reduce el empuje propio: el suavizado solo arrastra a los vecinos hacia fuera.
      const own = new THREE.Vector3().fromArray(disp, w * 3);
      (acc.lengthSq() > own.lengthSq() ? acc : own).toArray(sm, w * 3);
    }
    disp.set(sm);
  }
}
for (let i = 0; i < gCount; i++) {
  const w = gWeld[i];
  for (let k = 0; k < 3; k++) gPos[i * 3 + k] = basePos[w * 3 + k] + disp[w * 3 + k];
}
console.log(`Vértices empujados afuera en la última pasada: ${pushed} de ${gWeldCount}`);

const gJ = new Uint16Array(gCount * 4);
const gW = new Float32Array(gCount * 4);
const gp = new THREE.Vector3();
// Pesos del cuerpo por vértice soldado y luego suavizados en las mangas: la tela no se pliega tan cerrada como la
// piel en el codo, y así la cara interior de la manga no se mete en el antebrazo al doblarlo.
const weldW = Array.from({ length: gWeldCount }, () => new Map());
for (let w = 0; w < gWeldCount; w++) {
  const c = closestOnBody(bodyGeo, gp.fromArray(basePos, w * 3).add(new THREE.Vector3().fromArray(disp, w * 3)));
  for (const [j, ww] of blendWeights(c.verts, c.bary)) {
    if (!(ww > 0)) continue;
    // El bajo sigue al muslo solo en parte (--bajo, 0 a 1): del todo se estira con cada paso, nada y el muslo lo cruza.
    if (/UpLeg$/.test(jointNames[j])) {
      const hips = jointNames.indexOf('Hips');
      weldW[w].set(hips, (weldW[w].get(hips) ?? 0) + ww * (1 - HEM_THIGH));
      weldW[w].set(j, (weldW[w].get(j) ?? 0) + ww * HEM_THIGH);
    } else weldW[w].set(j, (weldW[w].get(j) ?? 0) + ww);
  }
}
const ARM = /Arm$|ForeArm$|Twist$/;
const SMOOTH_W = Number(arg('suavizar', 6));
for (let it = 0; it < SMOOTH_W; it++) {
  const next = weldW.map((m, w) => {
    const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!top || !ARM.test(jointNames[top[0]])) return m;
    const acc = new Map(m);
    for (const n of gNbr[w]) for (const [j, ww] of weldW[n]) acc.set(j, (acc.get(j) ?? 0) + ww);
    const sum = [...acc.values()].reduce((s, v) => s + v, 0);
    return new Map([...acc.entries()].map(([j, ww]) => [j, ww / sum]));
  });
  for (let w = 0; w < gWeldCount; w++) weldW[w] = next[w];
}
for (let i = 0; i < gCount; i++) {
  const top = [...weldW[gWeld[i]].entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0) || 1;
  top.forEach(([j, w], k) => {
    gJ[i * 4 + k] = j;
    gW[i * 4 + k] = w / sum;
  });
}

// ---------- Medidas ----------
/** `inside` cuenta vértices de ropa dentro del cuerpo; `crease` los que lo están contra otro hueso (pliegue del codo). */
function clearanceStats(bodyPositions, garmentPositions, garmentJoints = null) {
  const geo = bodyGeometry(bodyPositions);
  let min = Infinity, minOwn = Infinity, inside = 0, crease = 0, under5 = 0;
  const p = new THREE.Vector3();
  for (let i = 0; i < garmentPositions.length / 3; i++) {
    const c = closestOnBody(geo, p.fromArray(garmentPositions, i * 3));
    const other = garmentJoints && garmentJoints[i * 4] !== blendWeights(c.verts, c.bary)[0][0];
    min = Math.min(min, c.signed);
    if (!other) minOwn = Math.min(minOwn, c.signed);
    if (c.signed < 0) other ? crease++ : inside++;
    if (c.signed < 0.005) under5++;
  }
  return { min, minOwn, inside, crease, under5 };
}
const rest = clearanceStats(bodyRest, gPos);
console.log(`Reposo: holgura mínima ${(rest.min * 1000).toFixed(1)} mm, vértices dentro del cuerpo ${rest.inside}, a menos de 5 mm ${rest.under5}`);
const bodyEdges = openEdges(bodyRest, bodyIndex);
console.log(`Cuerpo: ${bodyEdges.open} aristas abiertas, ${bodyEdges.nonManifold} no variedad, ${bodyEdges.degenerate} caras degeneradas`);

// ---------- Escribir el .glb ----------
const inv = bindShape.clone().invert();
const gLocal = new Float32Array(gPos.length);
for (let i = 0; i < gCount; i++) gp.fromArray(gPos, i * 3).applyMatrix4(inv).toArray(gLocal, i * 3);
const gGeo = new THREE.BufferGeometry();
gGeo.setAttribute('position', new THREE.BufferAttribute(gLocal, 3));
gGeo.setIndex(gIndex);
gGeo.computeVertexNormals();

const buffer = bodyDoc.getRoot().listBuffers()[0];
const acc = (type, array) => bodyDoc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
// Texturas a 1024 JPEG, como los demás cuerpos del juego (tools/build_meshy_character.mjs).
const toJpeg = async (img) => new Uint8Array(await sharp(Buffer.from(img)).resize(1024, 1024, { fit: 'inside' }).jpeg({ quality: 88 }).toBuffer());
for (const t of bodyDoc.getRoot().listTextures()) t.setImage(await toJpeg(t.getImage())).setMimeType('image/jpeg');
const tex = bodyDoc.createTexture('chaqueta').setImage(await toJpeg(dTex.getImage())).setMimeType('image/jpeg');
const mat = bodyDoc.createMaterial('chaqueta').setBaseColorTexture(tex).setRoughnessFactor(0.9).setMetallicFactor(0).setDoubleSided(true);
const prim = bodyDoc.createPrimitive()
  .setAttribute('POSITION', acc('VEC3', gLocal))
  .setAttribute('NORMAL', acc('VEC3', new Float32Array(gGeo.getAttribute('normal').array)))
  .setAttribute('TEXCOORD_0', acc('VEC2', gUV))
  .setAttribute('JOINTS_0', acc('VEC4', gJ))
  .setAttribute('WEIGHTS_0', acc('VEC4', gW))
  .setIndices(acc('SCALAR', new Uint32Array(gIndex)))
  .setMaterial(mat);
const garmentNode = bodyDoc.createNode('chaqueta').setMesh(bodyDoc.createMesh('chaqueta').addPrimitive(prim)).setSkin(skin)
  .setMatrix(bodyNode.getMatrix());
const parent = bodyNode.getParentNode();
if (parent) parent.addChild(garmentNode);
else bodyDoc.getRoot().getDefaultScene().addChild(garmentNode);
bodyNode.setName('cuerpo_base');
bodyNode.getMesh().setName('cuerpo_base');
for (const p of bodyNode.getMesh().listPrimitives()) p.getMaterial()?.setDoubleSided(false);
// Sin las animaciones de Meshy dentro del modelo (el juego usa las suyas).
for (const a of bodyDoc.getRoot().listAnimations()) a.dispose();
const outFile = path.join(dir, arg('salida', 'personaje_modular.glb'));
await io.write(outFile, bodyDoc);

// ---------- Prueba en movimiento: caminar y correr de Meshy sobre el mismo esqueleto ----------
async function animated(file) {
  if (!fs.existsSync(file)) return null;
  const doc = await io.read(file);
  const anim = doc.getRoot().listAnimations()[0];
  if (!anim) return null;
  const tracks = new Map();
  let dur = 0;
  for (const ch of anim.listChannels()) {
    const name = ch.getTargetNode().getName().replace(/^mixamorig:?/, '');
    const s = ch.getSampler();
    const times = s.getInput().getArray();
    dur = Math.max(dur, times[times.length - 1]);
    (tracks.get(name) ?? tracks.set(name, {}).get(name))[ch.getTargetPath()] = { times, values: s.getOutput().getArray() };
  }
  return { tracks, dur };
}
function sample(track, t, size) {
  const { times, values } = track;
  let i = 0;
  while (i < times.length - 2 && times[i + 1] < t) i++;
  const t0 = times[i], t1 = times[Math.min(i + 1, times.length - 1)];
  const a = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0;
  const v0 = values.slice(i * size, i * size + size), v1 = values.slice(Math.min(i + 1, times.length - 1) * size, Math.min(i + 1, times.length - 1) * size + size);
  if (size === 4) return new THREE.Quaternion().fromArray(v0).slerp(new THREE.Quaternion().fromArray(v1), a);
  return new THREE.Vector3().fromArray(v0).lerp(new THREE.Vector3().fromArray(v1), a);
}
const outDoc = await io.read(outFile);
const oBody = outDoc.getRoot().listNodes().find((n) => n.getName() === 'cuerpo_base');
const oGarm = outDoc.getRoot().listNodes().find((n) => n.getName() === 'chaqueta');
const oJoints = oBody.getSkin().listJoints();
const oIbm = oBody.getSkin().getInverseBindMatrices().getArray();
const baseTRS = new Map(oJoints.map((j) => [j, { t: j.getTranslation(), r: j.getRotation(), s: j.getScale() }]));
const posed = [];
for (const [label2, file] of [['caminar', 'cuerpo_caminar.glb'], ['correr', 'cuerpo_correr.glb']]) {
  const an = await animated(path.join(dir, file));
  if (!an) continue;
  let worst = Infinity, worstOwn = Infinity, insideFrames = 0, insideMax = 0, creaseMax = 0, frames = 0;
  const gJoints = oGarm.getMesh().listPrimitives()[0].getAttribute('JOINTS_0').getArray();
  for (let t = 0; t <= an.dur + 1e-6; t += an.dur / 24) {
    for (const j of oJoints) {
      const tr = an.tracks.get(j.getName().replace(/^mixamorig:?/, ''));
      const b = baseTRS.get(j);
      // Solo la rotación: la traslación de la cadera de Meshy movería al personaje por el mundo y aquí no importa.
      j.setTranslation(b.t).setScale(b.s).setRotation(tr?.rotation ? sample(tr.rotation, t, 4).toArray() : b.r);
    }
    const mats = oJoints.map((j, i) => new THREE.Matrix4().fromArray(j.getWorldMatrix()).multiply(new THREE.Matrix4().fromArray(oIbm, i * 16)));
    const st = clearanceStats(skinnedPositions(oBody.getMesh().listPrimitives()[0], mats), skinnedPositions(oGarm.getMesh().listPrimitives()[0], mats), gJoints);
    worst = Math.min(worst, st.min);
    worstOwn = Math.min(worstOwn, st.minOwn);
    if (st.inside) insideFrames++;
    insideMax = Math.max(insideMax, st.inside);
    creaseMax = Math.max(creaseMax, st.crease);
    frames++;
  }
  posed.push({
    clip: label2, cuadros: frames, holguraMinimaMm: +(worst * 1000).toFixed(1), holguraMinimaMismoHuesoMm: +(worstOwn * 1000).toFixed(1),
    cuadrosConCruce: insideFrames, maxVerticesCruce: insideMax, maxVerticesPliegue: creaseMax
  });
}

const report = {
  holguraM: CLEARANCE,
  cuerpo: { triangulos: bodyIndex.length / 3, vertices: bodyVertCount, ...bodyEdges, dobleCara: false },
  chaqueta: { triangulos: gIndex.length / 3, vertices: gCount, dobleCara: true, ...openEdges(gPos, new Uint32Array(gIndex)) },
  reposo: { holguraMinimaMm: +(rest.min * 1000).toFixed(1), verticesDentro: rest.inside, verticesAMenosDe5mm: rest.under5 },
  movimiento: posed,
  archivo: { ruta: outFile, kb: Math.round(fs.statSync(outFile).size / 1024) },
  huesos: jointNames
};
fs.writeFileSync(path.join(dir, 'informe.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, huesos: report.huesos.length }, null, 2));
