// tools/import_cc0_weapon.mjs
// Arma de un pack CC0 (GLB, o FBX ya pasado a GLB con FBX2glTF) -> GLB ligero para client/assets/models/weapons:
//   - solo la textura de color, a --tex px en JPEG (el juego es cel-shaded: sin normales, metal ni rugosidad);
//     --base-color <png> la asigna a todos los materiales (los FBX del pack 3dmodelscc0 traen las texturas sueltas);
//   - las piezas con nombre (cargador, cerrojo, corredera, gatillo…) se CONSERVAN como nodos separados, en minúsculas,
//     para que la recarga pueda moverlas; nada se fusiona;
//   - --move <nodo>=x,y,z desplaza una pieza (m, espacio del modelo): algunos FBX traen el cargador "despiezado";
//   - --split <nuevo>=<origen>:x0,y0,z0,x1,y1,z1 (repetible) saca de la malla del nodo <origen> (el nodo con la malla, p. ej. ak_47)
//     los triángulos cuyo centro cae en esa caja (espacio del GLB, antes del giro y la escala del catálogo) a un nodo
//     nuevo <nuevo> con el mismo material; el resto de <origen> queda intacto. Sirve para separar miras de hierro
//     fundidas en la malla (alza, punto de mira) y poder ocultarlas al montar una óptica (IRON_LINES.hideWithOptic);
//   - --grey-tex media,contraste pasa las texturas de color a GRIS NEUTRO con esa media (0-255, sRGB) y el contraste
//     multiplicado por ese factor: el material del cliente pone el color (p. ej. las miras CC0 de fc-weapons traen un
//     camuflaje gris muy marcado que el juego tiñe de aluminio negro anodizado y deja como una variación sutil);
//   - malla simplificada solo si pasa de --max-tris triángulos (meshoptimizer), y comprimida con meshopt.
// La escala, el giro y el agarre se fijan en el catálogo del cliente (COCORA_MODELS en client/js/world/cocoraAssets.js).
//
// Uso: node tools/import_cc0_weapon.mjs <entrada.glb> <salida.glb> [--base-color img.png] [--tex 1024]
//        [--max-tris 9000] [--move magazine=0,0.05,0] [--drop nodo1,nodo2] [--material-tex Material=img.png]
//        [--split punto_de_mira=barrel:-1,0.05,-0.37,1,1,-0.31] [--grey-tex 200,0.35]

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

/**
 * Imagen -> JPEG de lado máximo `size` (proceso aparte: dos versiones de sharp no conviven en el mismo proceso).
 * Con `grey` = [media, contraste] la pasa a gris neutro (ver --grey-tex).
 */
function toJpeg(image, size, grey = null) {
  // Luminancia de cada píxel (1 canal si la imagen ya es gris, 3 si es color; sin alfa) -> gris de 3 canales
  const toGrey = grey
    ? `const r=await sharp(b).removeAlpha().raw().toBuffer({resolveWithObject:true});const p=r.data;const ch=r.info.channels;` +
      `const n=p.length/ch;const L=new Float32Array(n);let m=0;` +
      `for(let k=0;k<n;k++){const i=k*ch;L[k]=ch>=3?0.2126*p[i]+0.7152*p[i+1]+0.0722*p[i+2]:p[i];m+=L[k]}m/=n;` +
      `const o=Buffer.alloc(n*3);for(let k=0;k<n;k++)o[k*3]=o[k*3+1]=o[k*3+2]=Math.max(0,Math.min(255,Math.round(${grey[0]}+(L[k]-m)*${grey[1]})));` +
      `b=await sharp(o,{raw:{width:r.info.width,height:r.info.height,channels:3}}).png().toBuffer();`
    : '';
  const code = `const sharp=require('sharp');const c=[];process.stdin.on('data',d=>c.push(d)).on('end',async()=>{let b=Buffer.concat(c);${toGrey}` +
    `process.stdout.write(await sharp(b).resize(${size},${size},{fit:'inside'}).jpeg({quality:84}).toBuffer())})`;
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
const GREY = opt('grey-tex', null)?.split(',').map(Number) ?? null;
if (GREY && (GREY.length !== 2 || GREY.some(Number.isNaN))) throw new Error('--grey-tex: formato media,contraste (p. ej. 200,0.35)');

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

// --split: piezas sacadas de una malla por caja (ver la cabecera)
for (const spec of optAll('split')) {
  const m = /^([^=:]+)=([^:]*):(.+)$/.exec(spec);
  const box = m ? m[3].split(',').map(Number) : [];
  if (!m || box.length !== 6 || box.some(Number.isNaN)) throw new Error(`--split: formato nuevo=origen:x0,y0,z0,x1,y1,z1 (${spec})`);
  const [, newName, srcName] = m;
  const src = root.listNodes().find((x) => x.getMesh() && x.getName() === srcName.toLowerCase());
  if (!src) throw new Error(`--split: no existe el nodo con malla "${srcName}"`);
  const w = src.getWorldMatrix();
  const lo = [0, 1, 2].map((i) => Math.min(box[i], box[i + 3]));
  const hi = [0, 1, 2].map((i) => Math.max(box[i], box[i + 3]));
  const newMesh = doc.createMesh(newName.toLowerCase());
  const v = [0, 0, 0];
  for (const prim of src.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const idx = prim.getIndices();
    const triCount = (idx ? idx.getCount() : pos.getCount()) / 3;
    const vi = (t, k) => (idx ? idx.getScalar(t * 3 + k) : t * 3 + k);
    const moved = [];
    const kept = [];
    for (let t = 0; t < triCount; t++) {
      const c = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        pos.getElement(vi(t, k), v);
        c[0] += (w[0] * v[0] + w[4] * v[1] + w[8] * v[2] + w[12]) / 3;
        c[1] += (w[1] * v[0] + w[5] * v[1] + w[9] * v[2] + w[13]) / 3;
        c[2] += (w[2] * v[0] + w[6] * v[1] + w[10] * v[2] + w[14]) / 3;
      }
      const inside = c.every((x, i) => x >= lo[i] && x <= hi[i]);
      (inside ? moved : kept).push(vi(t, 0), vi(t, 1), vi(t, 2));
    }
    if (!moved.length) continue;
    // Pieza nueva: vértices copiados (sin índice; weld los vuelve a unir) con el mismo material
    const np = doc.createPrimitive().setMaterial(prim.getMaterial()).setMode(prim.getMode());
    for (const sem of prim.listSemantics()) {
      const a = prim.getAttribute(sem);
      const out = new (a.getArray().constructor)(moved.length * a.getElementSize());
      const e = new Array(a.getElementSize());
      moved.forEach((vertex, n) => { a.getElement(vertex, e); out.set(e, n * a.getElementSize()); });
      np.setAttribute(sem, doc.createAccessor().setType(a.getType()).setArray(out).setNormalized(a.getNormalized()));
    }
    newMesh.addPrimitive(np);
    // El origen conserva el resto (con índice propio)
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)));
  }
  if (!newMesh.listPrimitives().length) throw new Error(`--split: la caja de "${newName}" no contiene triángulos de "${srcName}"`);
  const node = doc.createNode(newName.toLowerCase()).setMesh(newMesh)
    .setTranslation(src.getTranslation()).setRotation(src.getRotation()).setScale(src.getScale());
  (src.getParentNode() ?? doc.getRoot().listScenes()[0]).addChild(node);
}

// Textura de color única (JPEG, TEX px); fuera normales, metal/rugosidad, oclusión y emisión
const baseColorPath = opt('base-color', null);
let shared = null;
if (baseColorPath) {
  const jpg = toJpeg(fs.readFileSync(baseColorPath), TEX, GREY);
  shared = doc.createTexture('base_color').setImage(jpg).setMimeType('image/jpeg');
}
// --material-tex Material=img.png: textura propia de un material (modelos con varias, como el molotov)
const perMaterial = new Map();
for (const spec of optAll('material-tex')) {
  const [name, file] = spec.split('=');
  const jpg = toJpeg(fs.readFileSync(file), TEX, GREY);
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
  const jpg = toJpeg(img, TEX, GREY);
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
