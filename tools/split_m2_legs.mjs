// tools/split_m2_legs.mjs
// Parte la M2 .50 (client/assets/models/weapons/m2_50cal.glb, una sola malla con el arma y su bípode) en el cuerpo y
// las dos patas delanteras como nodos aparte, para plegarlas bajo el cañón al llevarla en brazos (player/m2Legs.js) y
// abrirlas al emplazarla. No mueve ni recalcula vértices: cada parte se queda con sus triángulos y sus vértices
// (posiciones cuantizadas, normales, UV tal cual) y con el mismo transform de nodo que tenía el modelo, así se ve igual
// (el emplazamiento, deployProps.deformTripodGeometries, deforma las patas mirando todas las partes). Cada pata lleva en
// `extras` (userData en three.js) la bisagra (arriba, en la cabeza del bípode) y el pie, en el espacio del nodo.
//
// Las patas se reconocen por islas de triángulos conectados (soldando posiciones repetidas por las costuras de UV):
// las que quedan bajo el cajón (y máx. < -0.1 en el espacio del nodo, de -1 a 1), bajan hasta el suelo (y mín. < -0.3) y
// están delante (centro en x < 0.3; el cañón va hacia -X), cada una por su lado (z). La cabeza del bípode (islas pequeñas
// en y -0.22..-0.13) y la varilla larga con la culata que llega al suelo por detrás se quedan con el cuerpo (al
// emplazarla, la culata se recorta en una placa: deployProps.js).
//
// Uso: node tools/split_m2_legs.mjs [entrada.glb] [salida.glb]   (por defecto, el de la M2 en su sitio)
// Origen y licencia del modelo: client/assets/models/CREDITOS.md (no cambia: solo se reparten sus triángulos).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const DEFAULT = 'client/assets/models/weapons/m2_50cal.glb';
const inPath = process.argv[2] || DEFAULT;
const outPath = process.argv[3] || inPath;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inPath);
const root = doc.getRoot();
if (root.listNodes().some((n) => n.getName().startsWith('m2_leg'))) {
  console.log('ya está partido:', inPath);
  process.exit(0);
}
const nodes = root.listNodes().filter((n) => n.getMesh());
if (nodes.length !== 1) throw new Error(`se esperaba un nodo con malla y hay ${nodes.length}`);
const node = nodes[0];
const prim = node.getMesh().listPrimitives()[0];
const pos = prim.getAttribute('POSITION');
const idx = prim.getIndices();
const ia = idx.getArray();
const n = pos.getCount();
const v = [];
for (let i = 0; i < n; i++) v.push(pos.getElement(i, []));

// Islas: unión de vértices con la misma posición y de los de cada triángulo
const rep = new Int32Array(n);
const byKey = new Map();
for (let i = 0; i < n; i++) {
  const k = v[i].map((x) => Math.round(x * 2000)).join(',');
  if (!byKey.has(k)) byKey.set(k, i);
  rep[i] = byKey.get(k);
}
const par = Int32Array.from({ length: n }, (_, i) => i);
const find = (x) => {
  while (par[x] !== x) x = par[x] = par[par[x]];
  return x;
};
for (let t = 0; t < ia.length; t += 3) {
  const a = find(rep[ia[t]]);
  for (let k = 1; k < 3; k++) {
    const b = find(rep[ia[t + k]]);
    if (a !== b) par[b] = a;
  }
}
const islands = new Map();
for (let t = 0; t < ia.length; t += 3) {
  const r = find(rep[ia[t]]);
  let e = islands.get(r);
  if (!e) islands.set(r, (e = { tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }));
  e.tris.push(t);
  for (let k = 0; k < 3; k++) {
    const q = v[ia[t + k]];
    for (let c = 0; c < 3; c++) {
      e.min[c] = Math.min(e.min[c], q[c]);
      e.max[c] = Math.max(e.max[c], q[c]);
    }
  }
}

/** Grupo de cada isla: 'body' o la pata. */
function groupOf(e) {
  if (!(e.max[1] < -0.1) || !(e.min[1] < -0.3) || !((e.min[0] + e.max[0]) / 2 < 0.3)) return 'body';
  return (e.min[2] + e.max[2]) / 2 >= 0 ? 'zp' : 'zn';
}
const groups = { body: [], zp: [], zn: [] };
for (const e of islands.values()) groups[groupOf(e)].push(...e.tris);
for (const [g, tris] of Object.entries(groups)) console.log(g, tris.length, 'triángulos');
if (!groups.zp.length || !groups.zn.length) throw new Error('no se encontraron las dos patas');

const IndexArray = ia.constructor;
function indicesOf(tris) {
  const out = new IndexArray(tris.length * 3);
  tris.forEach((t, i) => out.set(ia.subarray(t, t + 3), i * 3));
  return out;
}

/** Bisagra (lo más alto de la pata, en la cabeza del bípode) y pie (el punto más lejano). */
function legEnds(tris) {
  const ids = new Set();
  for (const t of tris) for (let k = 0; k < 3; k++) ids.add(ia[t + k]);
  const pts = [...ids].map((i) => v[i]);
  const best = Math.max(...pts.map((p) => p[1]));
  const top = pts.filter((p) => p[1] > best - 0.02);
  const hinge = [0, 1, 2].map((c) => top.reduce((s, p) => s + p[c], 0) / top.length);
  let foot = hinge;
  let far = -1;
  for (const p of pts) {
    const d = Math.hypot(p[0] - hinge[0], p[1] - hinge[1], p[2] - hinge[2]);
    if (d > far) {
      far = d;
      foot = p;
    }
  }
  const r = (a) => a.map((x) => Math.round(x * 1e4) / 1e4);
  return { hinge: r(hinge), foot: r(foot) };
}

const parent = node.getParentNode();
const scenes = root.listScenes().filter((s) => s.listChildren().includes(node));
const idxBuffer = idx.getBuffer();
for (const kind of ['zp', 'zn']) {
  const legPrim = prim.clone();
  legPrim.setIndices(doc.createAccessor(`m2_leg_${kind}_indices`).setType('SCALAR').setArray(indicesOf(groups[kind])).setBuffer(idxBuffer));
  compactPrimitive(legPrim);
  const mesh = doc.createMesh(`m2_leg_${kind}`).addPrimitive(legPrim);
  const legNode = doc
    .createNode(`m2_leg_${kind}`)
    .setMesh(mesh)
    .setTranslation(node.getTranslation())
    .setRotation(node.getRotation())
    .setScale(node.getScale())
    .setExtras({ m2Leg: 'front', ...legEnds(groups[kind]) });
  if (parent) parent.addChild(legNode);
  for (const s of scenes) s.addChild(legNode);
  console.log(legNode.getName(), JSON.stringify(legNode.getExtras()));
}
idx.setArray(indicesOf(groups.body));
compactPrimitive(prim);
node.setName('m2_body');
node.getMesh().setName('m2_body');
await doc.transform(prune());
await io.write(outPath, doc);
console.log('escrito', outPath);
