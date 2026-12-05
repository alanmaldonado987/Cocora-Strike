// tools/import_cc0_weapon.mjs
// Arma de un pack CC0 (GLB, o FBX ya pasado a GLB con FBX2glTF) -> GLB ligero para client/assets/models/weapons:
//   - solo la textura de color, a --tex px en JPEG (el juego es cel-shaded: sin normales, metal ni rugosidad);
//     --base-color <png> la asigna a todos los materiales (los FBX del pack 3dmodelscc0 traen las texturas sueltas);
//   - las piezas con nombre (cargador, cerrojo, corredera, gatillo…) se CONSERVAN como nodos separados, en minúsculas,
//     para que la recarga pueda moverlas; nada se fusiona;
//   - --move <nodo>=x,y,z desplaza una pieza (m, espacio del modelo): algunos FBX traen el cargador "despiezado";
//   - malla simplificada solo si pasa de --max-tris triángulos (meshoptimizer), y comprimida con meshopt.
// La escala, el giro y el agarre se fijan en el catálogo del cliente (COCORA_MODELS en client/js/world/cocoraAssets.js).
//
// Uso: node tools/import_cc0_weapon.mjs <entrada.glb> <salida.glb> [--base-color img.png] [--tex 1024]
//        [--max-tris 9000] [--move magazine=0,0.05,0] [--drop nodo1,nodo2] [--material-tex Material=img.png]

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

/** Imagen -> JPEG de lado máximo `size` (proceso aparte: dos versiones de sharp no conviven en el mismo proceso). */
function toJpeg(image, size) {
  const code = `const sharp=require('sharp');const c=[];process.stdin.on('data',d=>c.push(d)).on('end',async()=>{` +
    `process.stdout.write(await sharp(Buffer.concat(c)).resize(${size},${size},{fit:'inside'}).jpeg({quality:84}).toBuffer())})`;
  return new Uint8Array(execFileSync(process.execPath, ['-e', code], { input: Buffer.from(image), maxBuffer: 128 << 20 }));
}

const args = process.argv.slice(2);
const [input, output] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const optAll = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
if (!input || !output) {
  console.error('Uso: node tools/import_cc0_weapon.mjs <entrada.glb> <salida.glb> [--base-color img] [--tex 1024] [--max-tris 9000] [--move nodo=x,y,z] [--drop a,b]');
  process.exit(1);
}
const TEX = Number(opt('tex', 1024));
const MAX_TRIS = Number(opt('max-tris', 9000));

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

// Piezas que sobran (p. ej. una bala suelta del modelo) y piezas a recolocar
const drop = new Set((opt('drop', '') || '').split(',').filter(Boolean).map((s) => s.toLowerCase()));
for (const n of root.listNodes()) {
  const name = (n.getName() || '').toLowerCase();
  n.setName(name);
  if (drop.has(name)) n.dispose();
}
for (const spec of optAll('move')) {
  const [name, xyz] = spec.split('=');
  const d = xyz.split(',').map(Number);
  const n = root.listNodes().find((x) => x.getName() === name.toLowerCase());
  if (!n) throw new Error(`--move: no existe el nodo "${name}"`);
  const t = n.getTranslation();
  n.setTranslation([t[0] + d[0], t[1] + d[1], t[2] + d[2]]);
}

// Textura de color única (JPEG, TEX px); fuera normales, metal/rugosidad, oclusión y emisión
const baseColorPath = opt('base-color', null);
let shared = null;
if (baseColorPath) {
  const jpg = toJpeg(fs.readFileSync(baseColorPath), TEX);
  shared = doc.createTexture('base_color').setImage(jpg).setMimeType('image/jpeg');
}
// --material-tex Material=img.png: textura propia de un material (modelos con varias, como el molotov)
const perMaterial = new Map();
for (const spec of optAll('material-tex')) {
  const [name, file] = spec.split('=');
  const jpg = toJpeg(fs.readFileSync(file), TEX);
  perMaterial.set(name.toLowerCase(), doc.createTexture(name).setImage(jpg).setMimeType('image/jpeg'));
}
for (const m of root.listMaterials()) {
  const own = perMaterial.get((m.getName() || '').toLowerCase());
  if (own) m.setBaseColorTexture(own).setBaseColorFactor([1, 1, 1, 1]);
  else if (shared) m.setBaseColorTexture(shared).setBaseColorFactor([1, 1, 1, 1]);
  m.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
  m.setMetallicFactor(0).setRoughnessFactor(1).setEmissiveFactor([0, 0, 0]);
}
for (const t of root.listTextures()) {
  if (t === shared || [...perMaterial.values()].includes(t)) continue;
  const img = t.getImage();
  if (!img) continue;
  const jpg = toJpeg(img, TEX);
  t.setImage(jpg).setMimeType('image/jpeg').setURI('');
}

const countTris = () =>
  root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
const before = countTris();
await doc.transform(prune(), dedup(), weld());
if (before > MAX_TRIS) {
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: MAX_TRIS / before, error: 0.002 }));
}
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(output, doc);
const parts = root.listNodes().filter((n) => n.getMesh()).map((n) => n.getName());
console.log(`${output}: ${Math.round(before)} -> ${Math.round(countTris())} tri, ${(fs.statSync(output).size / 1024).toFixed(0)} KB, piezas: ${parts.join(', ')}`);
