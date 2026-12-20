// tools/blender/injertar_pesos.mjs
// Pasa los pesos pintados en Blender a un .glb del juego solo en una zona, sin tocar el resto del cuerpo. Sirve cuando en Blender
// hubo que soldar vértices (Merge by Distance) para poder pintar: la soldadura cambia los pesos de costuras que no se tocaron, y
// aquí se descartan.
// La zona: vértices cuyos pesos, en el original o en el pintado, incluyen alguno de los --grupos con más de --umbral.
// --solo-origen: la zona son solo los vértices que YA pesaban sobre esos grupos en el original (si no, también los que el pintado
//   les da, y un peso de brazo pintado en el costado del tronco acaba arrastrando las costillas).
// Uso: node tools/blender/injertar_pesos.mjs <original.glb> <pintado.glb> <salida.glb> --grupos RightArm,RightShoulder,RightForeArm [--umbral 0.02]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i < 0 ? def : args.splice(i, 2)[1];
};
const grupos = opt('--grupos', '').split(',').filter(Boolean);
const umbral = Number(opt('--umbral', 0.02));
const soloOrigen = args.includes('--solo-origen');
if (soloOrigen) args.splice(args.indexOf('--solo-origen'), 1);
const [origen, pintado, salida] = args;
if (!origen || !pintado || !salida || !grupos.length) throw new Error('uso: injertar_pesos.mjs <original.glb> <pintado.glb> <salida.glb> --grupos A,B');

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [dO, dP] = await Promise.all([io.read(origen), io.read(pintado)]);
const skinned = (d) => d.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).find((p) => p.getAttribute('JOINTS_0'));
const pO = skinned(dO), pP = skinned(dP);
const namesO = dO.getRoot().listSkins()[0].listJoints().map((j) => j.getName());
const namesP = dP.getRoot().listSkins()[0].listJoints().map((j) => j.getName());
const toO = namesP.map((n) => namesO.indexOf(n));
const read = (acc, k) => {
  const n = acc.getCount(), out = new Float64Array(n * k), e = [];
  for (let i = 0; i < n; i++) {
    acc.getElement(i, e);
    for (let c = 0; c < k; c++) out[i * k + c] = e[c];
  }
  return out;
};
const posO = read(pO.getAttribute('POSITION'), 3), posP = read(pP.getAttribute('POSITION'), 3);
const bbox = (p) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p[i + c]); hi[c] = Math.max(hi[c], p[i + c]); }
  return { lo, hi };
};
const bO = bbox(posO), bP = bbox(posP);
// El pintado, al espacio del original (misma caja)
for (let i = 0; i < posP.length; i += 3) for (let c = 0; c < 3; c++) posP[i + c] = bO.lo[c] + ((posP[i + c] - bP.lo[c]) / (bP.hi[c] - bP.lo[c] || 1)) * (bO.hi[c] - bO.lo[c]);
const size = Math.max(...bO.hi.map((h, c) => h - bO.lo[c]));
const cell = size * 2e-3, tol = size * 2e-4;
const grid = new Map();
const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
for (let i = 0; i < posP.length / 3; i++) {
  const k = key(posP[i * 3], posP[i * 3 + 1], posP[i * 3 + 2]);
  (grid.get(k) || grid.set(k, []).get(k)).push(i);
}
const nearest = (x, y, z) => {
  let best = -1, bd = tol;
  const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    for (const i of grid.get(`${cx + a},${cy + b},${cz + c}`) || []) {
      const d = Math.hypot(posP[i * 3] - x, posP[i * 3 + 1] - y, posP[i * 3 + 2] - z);
      if (d <= bd) { bd = d; best = i; }
    }
  }
  return best;
};
const idxG = new Set(grupos.map((g) => namesO.indexOf(g)).filter((i) => i >= 0));
const JO = pO.getAttribute('JOINTS_0'), WO = pO.getAttribute('WEIGHTS_0');
const JP = pP.getAttribute('JOINTS_0'), WP = pP.getAttribute('WEIGHTS_0');
const n = JO.getCount();
const J2 = new Uint16Array(n * 4), W2 = new Float32Array(n * 4);
const jo = [], wo = [], jp = [], wp = [];
let tocados = 0, sinPar = 0;
for (let v = 0; v < n; v++) {
  JO.getElement(v, jo);
  WO.getElement(v, wo);
  let j = [...jo], w = [...wo];
  const q = nearest(posO[v * 3], posO[v * 3 + 1], posO[v * 3 + 2]);
  if (q < 0) sinPar++;
  else {
    JP.getElement(q, jp);
    WP.getElement(q, wp);
    const jpO = jp.map((x) => toO[x]);
    const enZona = (js, ws) => js.some((x, k) => idxG.has(x) && ws[k] > umbral);
    if (enZona(jo, wo) || (!soloOrigen && enZona(jpO, wp))) {
      j = jpO;
      w = [...wp];
      tocados++;
    }
  }
  for (let k = 0; k < 4; k++) {
    J2[v * 4 + k] = j[k];
    W2[v * 4 + k] = w[k];
  }
}
JO.setArray(J2).setNormalized(false);
WO.setArray(W2).setNormalized(false);
await dO.transform(prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(salida, dO);
console.log(`${n} vértices: ${tocados} con los pesos pintados, ${sinPar} sin pareja en el pintado (se quedan como estaban); zona: ${grupos.join(', ')}`);
