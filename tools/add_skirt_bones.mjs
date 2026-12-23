// tools/add_skirt_bones.mjs
// Añade a un personaje con falda o vestido largo unos huesos colgantes (Skirt_0 .. Skirt_{N-1}, repartidos en sectores
// alrededor de la cadera) y reparte parte de los pesos de la falda entre ellos: client/js/player/secondaryBones.js los mueve
// con un resorte. Las piernas conservan al menos (1 - MAX_SHARE) del peso, así el dobladillo sigue sus pasos.
// Uso: node tools/add_skirt_bones.mjs [--sectores 8] [--parte 0.5] [--salida <archivo>] <id de characterModels.js>
// Sobrescribe el .glb del personaje salvo con --salida. Pasarlo dos veces no hace nada (ya tiene Skirt_0).
import path from 'node:path';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readRig } from './lib/characterRigFit.mjs';
import { characterFile } from '../client/js/player/characterModels.js';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i < 0 ? def : args.splice(i, 2)[1];
};
const N = Number(opt('--sectores', 8));
const MAX_SHARE = Number(opt('--parte', 0.5));
const outArg = opt('--salida', null);
const id = args[0];
if (!id || !characterFile(id)) throw new Error(`uso: node tools/add_skirt_bones.mjs [opciones] <id>. Recibido: ${id}`);

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const file = path.resolve('client/assets/models', characterFile(id));
const doc = await io.read(file);
const rig = readRig(doc);
if (rig.byName.has('Skirt_0')) {
  console.log(`${id}: ya tiene huesos de falda`);
  process.exit(0);
}

const { skin, joints, byName, P, Q, prim, pos, ymin } = rig;
const hipsNode = byName.get('Hips');
const hips = P.get('Hips');
const hipsQ = Q.get('Hips');
const top = hips.y;
const hem = ymin;
const cx = hips.x, cz = hips.z;

// --- Huesos: uno por sector, colgando de la cadera (en el espacio local de Hips)
const ibmAcc = skin.getInverseBindMatrices();
const ibm = new Float32Array(ibmAcc.getArray().length + N * 16);
ibm.set(ibmAcc.getArray());
const b0 = new THREE.Matrix4().fromArray(rig.joints[0].getWorldMatrix()).multiply(new THREE.Matrix4().fromArray(ibmAcc.getElement(0, [])));
const base = joints.length;
const hipsQinv = hipsQ.clone().invert();
for (let s = 0; s < N; s++) {
  const ang = (s / N) * Math.PI * 2;
  const pivot = new THREE.Vector3(cx + Math.cos(ang) * 4, top, cz + Math.sin(ang) * 4); // 4 cm del eje, a la altura de la cadera
  const local = pivot.clone().sub(hips).applyQuaternion(hipsQinv);
  const node = doc.createNode(`Skirt_${s}`).setTranslation([local.x, local.y, local.z]);
  hipsNode.addChild(node);
  skin.addJoint(node);
  const world = new THREE.Matrix4().fromArray(node.getWorldMatrix());
  ibm.set(world.clone().invert().multiply(b0).elements, (base + s) * 16);
}
ibmAcc.setArray(ibm);

// --- Pesos
const J = prim.getAttribute('JOINTS_0');
const W = prim.getAttribute('WEIGHTS_0');
const n = J.getCount();
const J2 = new Uint16Array(n * 4);
const W2 = new Float32Array(n * 4);
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
let moved = 0;
const j = [], w = [];
for (let v = 0; v < n; v++) {
  J.getElement(v, j);
  W.getElement(v, w);
  const y = pos[v * 3 + 1];
  const h = (top - y) / (top - hem);
  const f = MAX_SHARE * smooth(0.12, 0.9, h);
  const infl = [];
  for (let k = 0; k < 4; k++) if (w[k] > 0) infl.push([j[k], w[k] * (1 - f)]);
  if (f > 0.001) {
    const u = ((Math.atan2(pos[v * 3 + 2] - cz, pos[v * 3] - cx) / (Math.PI * 2)) * N + N) % N;
    const s0 = Math.floor(u) % N;
    const a = u - Math.floor(u);
    infl.push([base + s0, f * (1 - a)], [base + ((s0 + 1) % N), f * a]);
    moved++;
  }
  infl.sort((p, q) => q[1] - p[1]);
  const top4 = infl.slice(0, 4);
  const sum = top4.reduce((t, p) => t + p[1], 0) || 1;
  for (let k = 0; k < 4; k++) {
    J2[v * 4 + k] = top4[k] ? top4[k][0] : 0;
    W2[v * 4 + k] = top4[k] ? top4[k][1] / sum : 0;
  }
}
J.setArray(J2).setNormalized(false);
W.setArray(W2).setNormalized(false);
await doc.transform(prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(outArg ? path.resolve(outArg) : file, doc);
console.log(`${id}: ${N} huesos Skirt_*, ${moved} de ${n} vértices comparten peso con ellos (hasta ${(MAX_SHARE * 100).toFixed(0)} %)`);
