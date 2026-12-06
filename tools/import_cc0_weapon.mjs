// tools/import_cc0_weapon.mjs
// Arma de un pack CC0 (GLB, o FBX ya pasado a GLB con FBX2glTF) -> GLB ligero para client/assets/models/weapons:
//   - la textura de color a --tex px en JPEG (el juego es cel-shaded: por defecto sin normales, metal ni rugosidad;
//     con --pbr se conservan, ver más abajo);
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
//   - --pbr <px>[,<pxMetal>] conserva además el relieve (normal, a <px>) y el metal/rugosidad (a <pxMetal>, por defecto
//     <px>; con la oclusión si va en la misma imagen, como en fc-weapons) en JPEG 4:4:4 de calidad --pbr-quality (85),
//     y los factores de metal/rugosidad de cada material: el arma en primera persona usa material PBR con brillo
//     (client/js/player/fpWeaponMaterial.js); la tercera persona y el suelo siguen con solo el color (toon). Sin --pbr,
//     como antes: solo color, metal 0 y rugosidad 1. El color y la malla salen idénticos con o sin --pbr;
//     con texturas sueltas (pack 3dmodelscc0) --normal img.png (verde DirectX si el nombre dice "DirectX" o con
//     --normal-dx: se invierte a la convención de glTF) y --metal-rough metal.png,rough.png (se empaquetan en una
//     imagen: G = rugosidad, B = metal), asignadas a los materiales de --base-color; con --normal-only solo el relieve
//     (fuera metal/rugosidad y oclusión: el cliente pone los suyos);
//   - --part-material <nombre>=<trozo1>,<trozo2> (repetible): las piezas cuyo nombre de nodo contiene alguno de esos
//     trozos pasan a una copia de su material llamada <nombre> (mismas texturas). Sirve para que el cliente dé otro
//     acabado a piezas sueltas (tornillos y tapas de acero, goma del ocular) aunque luego se fundan con --join;
//   - --join funde las piezas por material (aplanadas: sin jerarquía ni nombres de nodo): muchas menos mallas y
//     accesores, y bastante menos peso en modelos de decenas de piezas pequeñas (miras, silenciador);
//   - --meshopt medium|high: nivel de compresión meshopt (por defecto medium; high cuantiza más, con filtros);
//   - malla simplificada solo si pasa de --max-tris triángulos (meshoptimizer), y comprimida con meshopt.
// La escala, el giro y el agarre se fijan en el catálogo del cliente (COCORA_MODELS en client/js/world/cocoraAssets.js).
//
// Uso: node tools/import_cc0_weapon.mjs <entrada.glb> <salida.glb> [--base-color img.png] [--tex 1024]
//        [--max-tris 9000] [--move magazine=0,0.05,0] [--drop nodo1,nodo2] [--material-tex Material=img.png]
//        [--split punto_de_mira=barrel:-1,0.05,-0.37,1,1,-0.31] [--grey-tex 200,0.35]
//        [--pbr 512,256] [--pbr-quality 85] [--normal img.png] [--normal-dx] [--metal-rough metal.png,rough.png]
//        [--normal-only] [--part-material steel=screw,bolt] [--join] [--meshopt high]
//
// Arsenal actual (2026-12-05; P = carpeta del pack 3dmodelscc0 "Guns&Explosives", G = sus FBX pasados a GLB,
// F = fc-weapons/models; M4A1_Normal.png es DirectX aunque el nombre no lo diga: medido contra su mapa de altura):
//   ak47     G/AK-47.glb --base-color P/AK-47/AK47_Base_Color.png --split rear_sight=ak_47:-1,0.021,0.025,1,1,0.115
//            --split front_post=ak_47:-1,0.005,-0.296,1,1,-0.264 --pbr 1024,512 --normal P/AK-47/AK47_Normal_DirectX.png
//            --metal-rough P/AK-47/AK47_Metallic.png,P/AK-47/AK47_Roughness.png
//   m4a1     G/M4A1.glb --base-color P/M4A1/M4A1_Base_Color.png --split front_post=barrel:-1,0.056,-0.37,1,1,-0.315
//            --pbr 1024,512 --normal P/M4A1/M4A1_Normal.png --normal-dx --metal-rough (M4A1_Metallic, M4A1_Roughness)
//   makarov  G/Pistol_MK.glb --base-color P/Pistol_MK/Makarov_Base_Color.png --move magazine=0,0,-0.082
//            --pbr 1024,512 --normal P/Pistol_MK/Makarov_Normal.png --metal-rough (Makarov_Metallic, Makarov_Roughness)
//   shotgun_870  G/Shotgun.glb --base-color P/Shotgun/Shotgun_Base_Color.png --pbr 1024,512
//            --normal P/Shotgun/Shotgun_Normal_DirectX.png --metal-rough (Shotgun_Metallic, Shotgun_Roughness)
//   mp5 F/smg.glb --max-tris 8000 --pbr 256 · revolver_357 F/revolver.glb --max-tris 6000 --pbr 512,256
//   awm F/marksman.glb --max-tris 9000 --drop aw_part_marksman_v2_part_{scope,glass,rubber,steel,black} --pbr 512,256
//   m249 F/lmg.glb --max-tris 8000 --pbr 512,256 · rpg7 F/rocket_launcher_alt.glb --max-tris 6000 --pbr 512,256
// Accesorios (A = fc-weapons/attachments, a client/assets/models/attachments; común a todos: --tex 512 --grey-tex 200,0.35
// --pbr 512 --pbr-quality 80 --normal-only --join --meshopt high; el metal/rugosidad y la oclusión de este pack van a
// manchas por isla del UV: el acabado lo pone el cliente, GLB_FINISH en client/js/player/opticModels.js):
//   red_dot  A/red_dot.glb --drop reticle --part-material steel=screw,_cap
//   holo     A/holo.glb --drop reticle,reticle_ring --part-material steel=screw,bolt
//   prism_3x A/prism_3x.glb --drop reticle --part-material steel=screw,_cap
//   scope_6x A/scope_6x.glb --part-material steel=screw,_cap --part-material rubber=eye_rubber
//   suppressor A/suppressor.glb --part-material steel=collar --part-material bore=bore

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, meshopt, flatten, join } from '@gltf-transform/functions';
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

/**
 * Mapa de datos (relieve o metal/rugosidad) -> JPEG 4:4:4 de lado máximo `size` (sin submuestreo de color: cada canal
 * es un dato distinto). `flipGreen` invierte el verde (relieve DirectX -> convención de glTF). Proceso aparte, como toJpeg.
 */
function toDataJpeg(image, size, flipGreen = false) {
  const flip = flipGreen
    ? `const r=await sharp(b).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});const p=r.data;` +
      `for(let i=1;i<p.length;i+=r.info.channels)p[i]=255-p[i];` +
      `b=await sharp(p,{raw:{width:r.info.width,height:r.info.height,channels:r.info.channels}}).png().toBuffer();`
    : '';
  const code = `const sharp=require('sharp');const c=[];process.stdin.on('data',d=>c.push(d)).on('end',async()=>{let b=Buffer.concat(c);${flip}` +
    `process.stdout.write(await sharp(b).removeAlpha().resize(${size},${size},{fit:'inside'}).jpeg({quality:${PBR_Q},chromaSubsampling:'4:4:4'}).toBuffer())})`;
  return new Uint8Array(execFileSync(process.execPath, ['-e', code], { input: Buffer.from(image), maxBuffer: 128 << 20 }));
}

/**
 * Metal y rugosidad sueltos (grises) -> una imagen de glTF (R = 255 sin oclusión, G = rugosidad, B = metal), en JPEG.
 * El metal se EROSIONA 2 px (mínimo en una ventana de 5x5): el relleno entre islas del UV de este pack es "metal" y, a
 * menos resolución que el color, se colaba en los bordes de la madera (vetas rosadas de metal teñido de madera).
 */
function packMetalRough(metalPath, roughPath, size) {
  const code = `const sharp=require('sharp');(async()=>{const g=(f)=>sharp(f).resize(${size},${size},{fit:'inside'}).toColourspace('b-w').raw().toBuffer({resolveWithObject:true});` +
    `const [m,r]=await Promise.all([g(${JSON.stringify(metalPath)}),g(${JSON.stringify(roughPath)})]);const w=m.info.width,h=m.info.height,n=w*h;` +
    `if(r.info.width!==w||r.info.height!==h)throw new Error('metal y rugosidad de distinto tamaño');` +
    `const M=new Uint8Array(n),T=new Uint8Array(n);for(let k=0;k<n;k++)M[k]=m.data[k*m.info.channels];` +
    `const E=2;for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=255;for(let d=-E;d<=E;d++){const xx=Math.min(w-1,Math.max(0,x+d));v=Math.min(v,M[y*w+xx])}T[y*w+x]=v}` +
    `for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=255;for(let d=-E;d<=E;d++){const yy=Math.min(h-1,Math.max(0,y+d));v=Math.min(v,T[yy*w+x])}M[y*w+x]=v}` +
    `const o=Buffer.alloc(n*3);for(let k=0;k<n;k++){o[k*3]=255;o[k*3+1]=r.data[k*r.info.channels];o[k*3+2]=M[k]}` +
    `process.stdout.write(await sharp(o,{raw:{width:m.info.width,height:m.info.height,channels:3}}).jpeg({quality:${PBR_Q},chromaSubsampling:'4:4:4'}).toBuffer())})()`;
  return new Uint8Array(execFileSync(process.execPath, ['-e', code], { maxBuffer: 128 << 20 }));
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
const [PBR = 0, PBR_MR = PBR] = (opt('pbr', '') || '').split(',').filter(Boolean).map(Number);
const PBR_Q = Number(opt('pbr-quality', 85)); // calidad JPEG de los mapas de datos
const NORMAL = opt('normal', null);
const METAL_ROUGH = opt('metal-rough', null)?.split(',') ?? null;
if ((NORMAL || METAL_ROUGH) && !PBR) throw new Error('--normal y --metal-rough necesitan --pbr <px>');
if (METAL_ROUGH && METAL_ROUGH.length !== 2) throw new Error('--metal-rough: formato metal.png,rugosidad.png');
const PART_MATERIALS = optAll('part-material').map((spec) => {
  const [name, list = ''] = spec.split('=');
  const parts = list.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!name || !parts.length) throw new Error(`--part-material: formato nombre=trozo1,trozo2 (${spec})`);
  return { name, parts };
});
const JOIN = args.includes('--join');
const NORMAL_ONLY = args.includes('--normal-only');
if (NORMAL_ONLY && !PBR) throw new Error('--normal-only necesita --pbr <px>');
const MESHOPT_LEVEL = opt('meshopt', 'medium');
if (!['medium', 'high'].includes(MESHOPT_LEVEL)) throw new Error('--meshopt: medium o high');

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

// --part-material: piezas con nombre a una copia de su material (una copia por material de origen y nombre)
const partCopies = new Map();
for (const n of root.listNodes()) {
  const rule = n.getMesh() && PART_MATERIALS.find((r) => r.parts.some((p) => n.getName().includes(p)));
  if (!rule) continue;
  for (const prim of n.getMesh().listPrimitives()) {
    const src = prim.getMaterial();
    if (!src) continue;
    const key = `${rule.name}|${src.getName()}`;
    if (!partCopies.has(key)) partCopies.set(key, src.clone().setName(rule.name));
    prim.setMaterial(partCopies.get(key));
  }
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
// --pbr con texturas sueltas: relieve y metal/rugosidad de los materiales de --base-color
const sharedNormal = NORMAL
  ? doc.createTexture('normal').setImage(toDataJpeg(fs.readFileSync(NORMAL), PBR, args.includes('--normal-dx') || /directx/i.test(NORMAL))).setMimeType('image/jpeg')
  : null;
const sharedMR = METAL_ROUGH
  ? doc.createTexture('metal_rough').setImage(packMetalRough(METAL_ROUGH[0], METAL_ROUGH[1], PBR_MR)).setMimeType('image/jpeg')
  : null;
for (const m of root.listMaterials()) {
  const own = perMaterial.get((m.getName() || '').toLowerCase());
  if (own) m.setBaseColorTexture(own).setBaseColorFactor([1, 1, 1, 1]);
  else if (shared) {
    m.setBaseColorTexture(shared).setBaseColorFactor([1, 1, 1, 1]);
    if (sharedNormal) m.setNormalTexture(sharedNormal);
    if (sharedMR) m.setMetallicRoughnessTexture(sharedMR).setOcclusionTexture(null).setMetallicFactor(1).setRoughnessFactor(1);
  }
  m.setEmissiveTexture(null).setEmissiveFactor([0, 0, 0]);
  if (!PBR) {
    m.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null);
    m.setMetallicFactor(0).setRoughnessFactor(1);
  } else if (NORMAL_ONLY) {
    m.setMetallicRoughnessTexture(null).setOcclusionTexture(null);
  } else if (m.getOcclusionTexture() !== m.getMetallicRoughnessTexture()) {
    m.setOcclusionTexture(null); // oclusión solo si viene gratis en la imagen de metal/rugosidad (canal R)
  }
}
// Papel de cada textura que queda en uso: color (a TEX, opcionalmente gris), relieve o metal/rugosidad (a PBR)
const normalTex = new Set(root.listMaterials().map((m) => m.getNormalTexture()).filter(Boolean));
const dataTex = new Set(root.listMaterials().flatMap((m) => [m.getMetallicRoughnessTexture(), m.getOcclusionTexture()]).filter(Boolean));
for (const t of root.listTextures()) {
  if (t === shared || t === sharedNormal || t === sharedMR || [...perMaterial.values()].includes(t)) continue;
  const img = t.getImage();
  if (!img) continue;
  const data = !PBR ? null : normalTex.has(t) ? PBR : dataTex.has(t) ? PBR_MR : null;
  t.setImage(data ? toDataJpeg(img, data) : toJpeg(img, TEX, GREY)).setMimeType('image/jpeg').setURI('');
}

const countTris = () =>
  root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
const before = countTris();
// Con --part-material, dedup no debe volver a juntar las copias (idénticas salvo el nombre)
await doc.transform(prune(), dedup(PART_MATERIALS.length ? { keepUniqueNames: true } : {}), weld());
if (before > MAX_TRIS) {
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: MAX_TRIS / before, error: 0.002 }));
}
if (JOIN) await doc.transform(flatten(), join({ keepNamed: false }), prune());
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: MESHOPT_LEVEL }));
await io.write(output, doc);
const parts = root.listNodes().filter((n) => n.getMesh()).map((n) => n.getName());
console.log(`${output}: ${Math.round(before)} -> ${Math.round(countTris())} tri, ${(fs.statSync(output).size / 1024).toFixed(0)} KB, piezas: ${parts.join(', ')}`);
