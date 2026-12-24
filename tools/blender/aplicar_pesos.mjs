// tools/blender/aplicar_pesos.mjs
// Mezcla los pesos automáticos de Blender (tools/blender/pesos_automaticos.py) con los del .glb del juego:
// peso = alfa · automático + (1 − alfa) · actual, en la zona elegida; hasta 4 influencias por vértice, suma 1.
// Uso: node tools/blender/aplicar_pesos.mjs <id> <pesos.json> --salida <archivo.glb> [--alfa 0.5] [--zona todo|falda|piernas]
//   falda / piernas: vértices por debajo de la cadera (el resto queda como está). Sin --salida no escribe nada.
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import fs from 'node:fs';
import { readRig } from '../lib/characterRigFit.mjs';
import { characterFile } from '../../client/js/player/characterModels.js';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i < 0 ? def : args.splice(i, 2)[1];
};
const alfa = Number(opt('--alfa', 0.5));
const zona = opt('--zona', 'falda');
const salida = opt('--salida', null);
const [id, jsonFile] = args;
if (!id || !jsonFile || !characterFile(id)) throw new Error('uso: aplicar_pesos.mjs <id> <pesos.json> --salida <glb> [--alfa 0.5] [--zona todo|falda]');

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(path.resolve('client/assets/models', characterFile(id)));
const rig = readRig(doc);
const data = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
const names = rig.joints.map((j) => j.getName());
const map = data.huesos.map((n) => names.indexOf(n));
const J = rig.prim.getAttribute('JOINTS_0');
const W = rig.prim.getAttribute('WEIGHTS_0');
const n = J.getCount();
if (data.pesos.length !== n) throw new Error(`la malla tiene ${n} vértices y el JSON ${data.pesos.length}`);
const hipsY = rig.P.get('Hips').y;
const J2 = new Uint16Array(n * 4);
const W2 = new Float32Array(n * 4);
const j = [], w = [];
let cambiados = 0;
for (let v = 0; v < n; v++) {
  J.getElement(v, j);
  W.getElement(v, w);
  const inside = zona === 'todo' || rig.pos[v * 3 + 1] < hipsY;
  const acc = new Map();
  for (let k = 0; k < 4; k++) if (w[k] > 0) acc.set(j[k], (acc.get(j[k]) || 0) + w[k] * (inside ? 1 - alfa : 1));
  if (inside && data.pesos[v].length) {
    for (const [bi, bw] of data.pesos[v]) {
      const ji = map[bi];
      if (ji >= 0) acc.set(ji, (acc.get(ji) || 0) + bw * alfa);
    }
    cambiados++;
  }
  const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((t, p) => t + p[1], 0) || 1;
  for (let k = 0; k < 4; k++) {
    J2[v * 4 + k] = top[k] ? top[k][0] : 0;
    W2[v * 4 + k] = top[k] ? top[k][1] / sum : 0;
  }
}
J.setArray(J2).setNormalized(false);
W.setArray(W2).setNormalized(false);
console.log(`${id}: ${cambiados} de ${n} vértices mezclados (alfa ${alfa}, zona ${zona})`);
if (salida) {
  await doc.transform(prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(path.resolve(salida), doc);
}
