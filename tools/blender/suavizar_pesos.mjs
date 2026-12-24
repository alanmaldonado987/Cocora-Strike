// tools/blender/suavizar_pesos.mjs
// Suaviza los pesos de piel de los brazos y los hombros de un personaje, con los vértices gemelos de las costuras de la
// textura contados como uno solo (el pincel de Blur no los junta: uno se pinta y el otro no, y la costura se abre).
// Cada vuelta, cada vértice de la zona toma una parte (--factor) de la media de sus vecinos; la suma sigue en 1 y quedan
// 4 influencias como máximo. Los vértices fuera de la zona no cambian.
// Zona: vértices que pesan más de --umbral sobre alguno de los grupos (por defecto, brazos, antebrazos y hombros de los dos lados).
// Uso: node tools/blender/suavizar_pesos.mjs <id> --salida <archivo.glb> [--vueltas 3] [--factor 0.5] [--umbral 0.05] [--grupos A,B,...]
// Luego: node tools/blender/medir.mjs <archivo.glb> <id> --base <original.glb>
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { characterFile } from '../../client/js/player/characterModels.js';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i < 0 ? def : args.splice(i, 2)[1];
};
const salida = opt('--salida', null);
const vueltas = Number(opt('--vueltas', 3));
const factor = Number(opt('--factor', 0.5));
const umbral = Number(opt('--umbral', 0.05));
const origen = opt('--origen', null);
const grupos = opt('--grupos', 'LeftShoulder,LeftArm,LeftForeArm,RightShoulder,RightArm,RightForeArm').split(',');
const id = args[0];
if (!id || !characterFile(id) || !salida) throw new Error('uso: suavizar_pesos.mjs <id> --salida <glb> [--vueltas 3] [--factor 0.5] [--umbral 0.05] [--origen <glb>]');

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(origen ? path.resolve(origen) : path.resolve('client/assets/models', characterFile(id)));
const skin = doc.getRoot().listSkins()[0];
const names = skin.listJoints().map((j) => j.getName());
const G = names.length;
const prim = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).find((p) => p.getAttribute('JOINTS_0'));
const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
const n = P.getCount();
const pos = new Float64Array(n * 3);
const t = [];
for (let i = 0; i < n; i++) {
  P.getElement(i, t);
  pos.set(t, i * 3);
}
// Vértices en el mismo sitio -> un solo nodo
let size = 0;
for (let c = 0; c < 3; c++) {
  let lo = Infinity, hi = -Infinity;
  for (let i = c; i < pos.length; i += 3) { lo = Math.min(lo, pos[i]); hi = Math.max(hi, pos[i]); }
  size = Math.max(size, hi - lo);
}
const q = size * 1e-5;
const nodeOf = new Int32Array(n);
const seen = new Map();
let nodes = 0;
for (let i = 0; i < n; i++) {
  const k = `${Math.round(pos[i * 3] / q)},${Math.round(pos[i * 3 + 1] / q)},${Math.round(pos[i * 3 + 2] / q)}`;
  let id2 = seen.get(k);
  if (id2 === undefined) seen.set(k, (id2 = nodes++));
  nodeOf[i] = id2;
}
// Pesos densos por nodo (media de los gemelos)
const w = new Float64Array(nodes * G);
const count = new Int32Array(nodes);
const j = [], ww = [];
for (let i = 0; i < n; i++) {
  J.getElement(i, j);
  W.getElement(i, ww);
  const o = nodeOf[i] * G;
  for (let k = 0; k < 4; k++) w[o + j[k]] += ww[k];
  count[nodeOf[i]]++;
}
for (let a = 0; a < nodes; a++) for (let g = 0; g < G; g++) w[a * G + g] /= count[a];
// Vecinos (aristas de los triángulos)
const idx = prim.getIndices().getArray();
const nb = Array.from({ length: nodes }, () => new Set());
for (let f = 0; f < idx.length; f += 3) {
  for (let e = 0; e < 3; e++) {
    const a = nodeOf[idx[f + e]], b = nodeOf[idx[f + ((e + 1) % 3)]];
    if (a !== b) { nb[a].add(b); nb[b].add(a); }
  }
}
// Zona
const sel = grupos.map((g) => names.indexOf(g)).filter((x) => x >= 0);
const zona = new Uint8Array(nodes);
let enZona = 0;
for (let a = 0; a < nodes; a++) {
  let s = 0;
  for (const g of sel) s += w[a * G + g];
  if (s > umbral) { zona[a] = 1; enZona++; }
}
// Vueltas
let cur = w;
for (let v = 0; v < vueltas; v++) {
  const next = Float64Array.from(cur);
  for (let a = 0; a < nodes; a++) {
    if (!zona[a] || !nb[a].size) continue;
    for (let g = 0; g < G; g++) {
      let m = 0;
      for (const b of nb[a]) m += cur[b * G + g];
      next[a * G + g] = (1 - factor) * cur[a * G + g] + (factor * m) / nb[a].size;
    }
  }
  cur = next;
}
// De vuelta al archivo: solo cambian los vértices de la zona
const J2 = new Uint16Array(n * 4), W2 = new Float32Array(n * 4);
let cambiados = 0;
for (let i = 0; i < n; i++) {
  const a = nodeOf[i];
  J.getElement(i, j);
  W.getElement(i, ww);
  let jj = j, wv = ww;
  if (zona[a]) {
    const top = [];
    for (let g = 0; g < G; g++) if (cur[a * G + g] > 1e-4) top.push([g, cur[a * G + g]]);
    top.sort((x, y) => y[1] - x[1]);
    const t4 = top.slice(0, 4);
    const sum = t4.reduce((s, p2) => s + p2[1], 0) || 1;
    jj = [0, 0, 0, 0];
    wv = [0, 0, 0, 0];
    t4.forEach(([g, x], k) => { jj[k] = g; wv[k] = x / sum; });
    cambiados++;
  }
  for (let k = 0; k < 4; k++) {
    J2[i * 4 + k] = jj[k];
    W2[i * 4 + k] = wv[k];
  }
}
J.setArray(J2).setNormalized(false);
W.setArray(W2).setNormalized(false);
await doc.transform(prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(path.resolve(salida), doc);
console.log(`${id}: ${nodes} puntos (${n} vértices), ${enZona} en la zona, ${cambiados} vértices reescritos; ${vueltas} vueltas, factor ${factor}`);
