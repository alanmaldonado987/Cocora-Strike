// tools/measure_iron_lines.mjs
// Mide la línea de mira de hierro de un arma GLB en su espacio normalizado (el de createCocoraModel).
// Uso: node tools/measure_iron_lines.mjs <glb> <size> <grip> [--rear nodo] [--front nodo] [--step mm] [--band mm] [--yaw rad]
//   Normaliza como normalizeTemplate (cocoraAssets.js): giro yaw (por defecto π), escala para que el lado más largo
//   mida `size`, origen a `grip` del largo desde la culata (z) y a 0.45 de la altura (y), centrado en x.
//   Imprime el perfil superior (y máxima por tramo de z, solo la franja central |x| < --band) y, si se dan, la cima de
//   los nodos del alza (--rear) y del punto de mira (--front); un nombre vale también para sus descendientes.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : def; };
const rearName = opt('--rear', null);
const frontName = opt('--front', null);
const step = Number(opt('--step', 2)) / 1000;
const band = Number(opt('--band', 10)) / 1000;
const yaw = Number(opt('--yaw', Math.PI));
const [file, sizeArg, gripArg] = args;
if (!file || !sizeArg || !gripArg) {
  console.error('Uso: node tools/measure_iron_lines.mjs <glb> <size> <grip> [--rear nodo] [--front nodo] [--step mm]');
  process.exit(1);
}
const size = Number(sizeArg);
const grip = Number(gripArg);

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(file);

// Vértices en el espacio del mundo del GLB, agrupados por nodo
const cy = Math.cos(yaw), sy = Math.sin(yaw);
const verts = [];
doc.getRoot().listNodes().forEach((node) => {
  const mesh = node.getMesh();
  if (!mesh) return;
  const m = node.getWorldMatrix();
  // Nombres del nodo, de sus ancestros y de su malla: --rear / --front aceptan cualquiera
  const names = [mesh.getName()];
  for (let p = node; p; p = p.getParentNode()) names.push(p.getName());
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    if (!pos) continue;
    const a = [0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, a);
      const x = m[0] * a[0] + m[4] * a[1] + m[8] * a[2] + m[12];
      const y = m[1] * a[0] + m[5] * a[1] + m[9] * a[2] + m[13];
      const z = m[2] * a[0] + m[6] * a[1] + m[10] * a[2] + m[14];
      // Giro en Y (yaw): x' = x cos + z sin, z' = -x sin + z cos
      verts.push({ n: names, x: x * cy + z * sy, y, z: -x * sy + z * cy });
    }
  }
});

const bb = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
for (const v of verts) {
  bb.x0 = Math.min(bb.x0, v.x); bb.x1 = Math.max(bb.x1, v.x);
  bb.y0 = Math.min(bb.y0, v.y); bb.y1 = Math.max(bb.y1, v.y);
  bb.z0 = Math.min(bb.z0, v.z); bb.z1 = Math.max(bb.z1, v.z);
}
const s = size / Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0, bb.z1 - bb.z0);
const ox = -((bb.x0 + bb.x1) / 2) * s;
const oy = -(bb.y0 + (bb.y1 - bb.y0) * 0.45) * s;
const oz = -(bb.z0 + (bb.z1 - bb.z0) * grip) * s;
for (const v of verts) { v.x = v.x * s + ox; v.y = v.y * s + oy; v.z = v.z * s + oz; }

const f = (n) => n.toFixed(4);
console.log(`${file}  escala ${s.toFixed(5)}  z ${f(bb.z0 * s + oz)}..${f(bb.z1 * s + oz)}  y ${f(bb.y0 * s + oy)}..${f(bb.y1 * s + oy)}  x ${f(bb.x0 * s + ox)}..${f(bb.x1 * s + ox)}`);

const nodeTop = (name) => {
  const vs = verts.filter((v) => v.n.includes(name));
  if (!vs.length) return console.log(`  nodo "${name}": sin geometría`);
  const top = vs.reduce((a, b) => (b.y > a.y ? b : a));
  const z0 = Math.min(...vs.map((v) => v.z)), z1 = Math.max(...vs.map((v) => v.z));
  const y0 = Math.min(...vs.map((v) => v.y));
  console.log(`  nodo "${name}": cima y=${f(top.y)} (x=${f(top.x)}, z=${f(top.z)})  z ${f(z0)}..${f(z1)}  y mín ${f(y0)}`);
};
if (rearName) nodeTop(rearName);
if (frontName) nodeTop(frontName);

console.log('Perfil superior (franja |x| < --band, 10 mm por defecto):  z_centro  y_máx');
const bins = new Map();
for (const v of verts) {
  if (Math.abs(v.x) > band) continue;
  const k = Math.round(v.z / step);
  if (!bins.has(k) || v.y > bins.get(k)) bins.set(k, v.y);
}
for (const k of [...bins.keys()].sort((a, b) => a - b)) console.log(`  ${f(k * step)}  ${f(bins.get(k))}`);
