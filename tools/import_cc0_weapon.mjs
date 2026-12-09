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
//   - --split-parts <nuevo>=<origen>:x0,y0,z0,x1,y1,z1 (repetible): como --split, pero saca PIEZAS ENTERAS (componentes
//     conexas: triángulos unidos por vértices en la misma posición) que caben del todo en la caja; nunca parte una pieza
//     por la mitad (la caja de cinta de la M249, que se quita en la recarga, o su tapa de alimentación);
//   - --rename <nodo>=<nuevo> (repetible): cambia el nombre de un nodo (piezas con nombres del pack poco claros);
//   - --add-box <nombre>=<material>:x0,y0,z0,x1,y1,z1 (repetible): añade una placa (caja de 12 triángulos, espacio del
//     GLB) con un material del modelo sin textura: tapa huecos del modelo (la M249 de fc-weapons tiene el cajón hueco y
//     abierto por los dos lados sobre la caja de cinta: se veía el suelo a través del arma). Si <nombre> es un nodo con
//     malla del modelo, la placa se suma a su primitiva del mismo material (sin draw call nueva);
//   - --fix-winding: las piezas cerradas (componentes conexas sin bordes abiertos) con el orden de los vértices hacia
//     dentro (volumen con signo negativo) se dan la vuelta: se invierte el orden de sus triángulos y se conservan sus
//     normales (las que no coincidan con el orden nuevo se invierten). Algunos packs (fc-weapons: piezas aw_part_* de la
//     M249 y del RPG-7) traen piezas del revés: con material de una cara se ven las caras de dentro (la tapa de la M249
//     parecía un hueco; la campana del RPG-7, hueca y plateada). Las piezas abiertas no se tocan;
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
//   - --open-muzzle <nodo>:zIni,zBoca,cx,cy,rTubo,rAnima,rCorte,zBorrar,zFondo abre la boca de un tubo lanzador (espacio del
//     GLB, eje del tubo a lo largo de Z, la boca hacia zBoca): los vértices más allá de zIni pasan al radio del tubo
//     (rTubo; los de dentro, r < rCorte, al del ánima rAnima), se quitan las caras interiores (r < rCorte) más allá de
//     zBorrar que tocan la boca, y se añade el ánima oscura abierta (nodo 'bore': pared interior hasta zFondo y un
//     fondo). Para el RPG-7: el tubo traía en la boca un bulbo cerrado del tamaño de la cabeza del cohete, que se veía
//     igual con el tubo vacío;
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
//   m249 F/lmg.glb --max-tris 8000 --pbr 512,256 --fix-winding --split-parts box=geometry_0:-0.2,-0.13,-0.3,0.2,0.1,-0.15
//            --split-parts cover=aw_part_lmg_part_steel:-0.05,0.235,-0.29,0.05,0.25,-0.14
//            --rename aw_part_lmg_part_brass=belt --rename aw_part_lmg_part_steel=belt_links
//            --add-box aw_part_lmg_part_blued=part_blued:0.039,0.095,-0.288,0.043,0.172,-0.152
//            --add-box aw_part_lmg_part_blued=part_blued:-0.018,0.126,-0.37,0.018,0.17,-0.287
//            (caja de cinta, tapa de alimentación y cinta como piezas sueltas: la recarga las mueve, viewmodel.js; pared
//            interior del cajón sobre la caja y bloque delante de ella: por las ventanas de los dos lados se veía a
//            través del arma, test/weaponParts.test.js)
//   rpg7 F/rocket_launcher_alt.glb --max-tris 6000 --pbr 512,256 --fix-winding
//            --open-muzzle rocketlaunchervariant:-0.345,-0.427,0,-0.017,0.036,0.031,0.05,-0.30,-0.32
//            (campana trasera del revés y boca abierta sin el bulbo cerrado: el tubo vacío se ve vacío)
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

/** Inversa de una matriz 4x4 afín por columnas (glTF). */
function mat4Invert(m) {
  const [a, b, c, , d, e, f, , g, h, i, , tx, ty, tz] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const r = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((x) => x / det);
  return [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0,
    -(r[0] * tx + r[3] * ty + r[6] * tz), -(r[1] * tx + r[4] * ty + r[7] * tz), -(r[2] * tx + r[5] * ty + r[8] * tz), 1];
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

// --open-muzzle: boca abierta de un tubo lanzador (ver la cabecera)
for (const spec of optAll('open-muzzle')) {
  const m = /^([^:]+):(.+)$/.exec(spec);
  const prm = m ? m[2].split(',').map(Number) : [];
  if (!m || prm.length !== 9 || prm.some(Number.isNaN)) throw new Error(`--open-muzzle: formato nodo:zIni,zBoca,cx,cy,rTubo,rAnima,rCorte,zBorrar,zFondo (${spec})`);
  const [zStart, zLip, cx, cy, rOut, rIn, rCut, zDel, zBack] = prm;
  const src = root.listNodes().find((x) => x.getMesh() && x.getName() === m[1].toLowerCase());
  if (!src) throw new Error(`--open-muzzle: no existe el nodo con malla "${m[1]}"`);
  const dirZ = Math.sign(zLip - zStart); // hacia la boca
  const beyond = (z, z0) => (z - z0) * dirZ > 0;
  const w = src.getWorldMatrix();
  const sc = Math.hypot(w[0], w[1], w[2]);
  // Inversa de la matriz del nodo (giro, escala uniforme y traslación)
  const toLocal = (p) => {
    const d = [p[0] - w[12], p[1] - w[13], p[2] - w[14]];
    return [0, 1, 2].map((i) => (w[i * 4] * d[0] + w[i * 4 + 1] * d[1] + w[i * 4 + 2] * d[2]) / (sc * sc));
  };
  const toWorld = (v) => [0, 1, 2].map((i) => w[i] * v[0] + w[4 + i] * v[1] + w[8 + i] * v[2] + w[12 + i]);
  const dirLocal = (n) => {
    const l = [0, 1, 2].map((i) => w[i * 4] * n[0] + w[i * 4 + 1] * n[1] + w[i * 4 + 2] * n[2]);
    const k = Math.hypot(...l) || 1;
    return l.map((x) => x / k);
  };
  let moved = 0;
  let removed = 0;
  for (const prim of src.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const nor = prim.getAttribute('NORMAL');
    if (pos.getNormalized()) throw new Error('--open-muzzle: posiciones cuantizadas (se espera el GLB de origen)');
    const n = pos.getCount();
    const r0 = new Float64Array(n);
    const z0 = new Float64Array(n);
    const v = [0, 0, 0];
    const nv = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      pos.getElement(i, v);
      const p = toWorld(v);
      r0[i] = Math.hypot(p[0] - cx, p[1] - cy);
      z0[i] = p[2];
      if (!beyond(p[2], zStart)) continue;
      // Al radio del tubo (o del ánima, los de dentro): la boca queda recta
      const inner = r0[i] < rCut;
      const r = inner ? rIn : rOut;
      const k = r0[i] > 1e-6 ? r / r0[i] : 0;
      const q = [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k, p[2]];
      pos.setElement(i, toLocal(q));
      if (nor) {
        nor.getElement(i, nv);
        const wn = toWorld([nv[0], nv[1], nv[2]]).map((x, j) => x - w[12 + j]);
        const wl = Math.hypot(...wn) || 1;
        if (Math.abs(wn[2] / wl) < 0.7) {
          // Paredes: normal radial (hacia fuera en el tubo, hacia dentro en el ánima)
          const s = inner ? -1 : 1;
          const rx = (q[0] - cx) / r;
          const ry = (q[1] - cy) / r;
          nor.setElement(i, dirLocal([s * rx, s * ry, 0]));
        }
      }
      moved++;
    }
    // Fuera las caras interiores de la boca (el cono que la cerraba)
    const idx = prim.getIndices();
    const tris = (idx ? idx.getCount() : n) / 3;
    const vi = (t, k) => (idx ? idx.getScalar(t * 3 + k) : t * 3 + k);
    const kept = [];
    for (let t = 0; t < tris; t++) {
      const a = vi(t, 0), b = vi(t, 1), c = vi(t, 2);
      const tri = [a, b, c];
      const inside = tri.every((j) => r0[j] < rCut && beyond(z0[j], zDel)) && tri.some((j) => beyond(z0[j], zStart));
      if (inside) removed++;
      else kept.push(a, b, c);
    }
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)));
  }
  // Ánima: pared interior (normales hacia dentro) de la boca a zFondo y un fondo, oscuras, en el espacio del GLB
  const SEG = 20;
  const rb = rIn - 0.0008;
  const P = [];
  const N = [];
  const I = [];
  for (let s = 0; s <= SEG; s++) {
    const a = (s / SEG) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    for (const z of [zLip, zBack]) {
      P.push(cx + ca * rb, cy + sa * rb, z);
      N.push(-ca, -sa, 0);
    }
  }
  for (let s = 0; s < SEG; s++) {
    const i0 = s * 2, i1 = s * 2 + 1, i2 = s * 2 + 2, i3 = s * 2 + 3;
    I.push(i0, i2, i1, i1, i2, i3);
  }
  const c0 = P.length / 3;
  P.push(cx, cy, zBack);
  N.push(0, 0, dirZ);
  for (let s = 0; s <= SEG; s++) {
    const a = (s / SEG) * Math.PI * 2;
    P.push(cx + Math.cos(a) * rb, cy + Math.sin(a) * rb, zBack);
    N.push(0, 0, dirZ);
  }
  for (let s = 0; s < SEG; s++) I.push(c0, c0 + 1 + s, c0 + 2 + s);
  // Orden de los vértices de acuerdo con las normales (hacia dentro del ánima, el fondo hacia la boca), según el eje
  if (dirZ < 0) for (let t = 0; t < I.length; t += 3) [I[t + 1], I[t + 2]] = [I[t + 2], I[t + 1]];
  const boreMat = doc.createMaterial('bore').setBaseColorFactor([0.025, 0.025, 0.025, 1]).setMetallicFactor(0).setRoughnessFactor(1)
    .setDoubleSided(true); // se ve desde dentro y desde la boca, sea cual sea el giro del catálogo
  const bp = doc.createPrimitive().setMaterial(boreMat)
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(P)))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(N)))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(I)));
  doc.getRoot().listScenes()[0].addChild(doc.createNode('bore').setMesh(doc.createMesh('bore').addPrimitive(bp)));
  console.log(`--open-muzzle ${m[1]}: ${moved} vértices al radio del tubo, ${removed} caras interiores fuera, ánima añadida`);
}

// --split-parts: piezas enteras (componentes conexas) que caben del todo en la caja, a un nodo nuevo (ver la cabecera)
for (const spec of optAll('split-parts')) {
  const m = /^([^=:]+)=([^:]*):(.+)$/.exec(spec);
  const box = m ? m[3].split(',').map(Number) : [];
  if (!m || box.length !== 6 || box.some(Number.isNaN)) throw new Error(`--split-parts: formato nuevo=origen:x0,y0,z0,x1,y1,z1 (${spec})`);
  const [, newName, srcName] = m;
  const src = root.listNodes().find((x) => x.getMesh() && x.getName() === srcName.toLowerCase());
  if (!src) throw new Error(`--split-parts: no existe el nodo con malla "${srcName}"`);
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
    // Vértices soldados por posición (0.1 mm) en el espacio del GLB y unión de los de cada triángulo
    const n = pos.getCount();
    const keyOf = new Map();
    const id = new Int32Array(n);
    const inBox = [];
    for (let i = 0; i < n; i++) {
      pos.getElement(i, v);
      const x = w[0] * v[0] + w[4] * v[1] + w[8] * v[2] + w[12];
      const y = w[1] * v[0] + w[5] * v[1] + w[9] * v[2] + w[13];
      const z = w[2] * v[0] + w[6] * v[1] + w[10] * v[2] + w[14];
      const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
      if (!keyOf.has(key)) {
        keyOf.set(key, keyOf.size);
        inBox.push(x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1] && z >= lo[2] && z <= hi[2]);
      }
      id[i] = keyOf.get(key);
    }
    const parent = Int32Array.from({ length: keyOf.size }, (_, i) => i);
    const find = (a) => {
      while (parent[a] !== a) a = parent[a] = parent[parent[a]];
      return a;
    };
    for (let t = 0; t < triCount; t++) {
      const a = find(id[vi(t, 0)]);
      parent[find(id[vi(t, 1)])] = a;
      parent[find(id[vi(t, 2)])] = a;
    }
    // Una pieza sale solo si TODOS sus vértices caen en la caja
    const outside = new Set();
    for (let k = 0; k < keyOf.size; k++) if (!inBox[k]) outside.add(find(k));
    const moved = [];
    const kept = [];
    for (let t = 0; t < triCount; t++) (outside.has(find(id[vi(t, 0)])) ? kept : moved).push(vi(t, 0), vi(t, 1), vi(t, 2));
    if (!moved.length) continue;
    const np = doc.createPrimitive().setMaterial(prim.getMaterial()).setMode(prim.getMode());
    for (const sem of prim.listSemantics()) {
      const a = prim.getAttribute(sem);
      const out = new (a.getArray().constructor)(moved.length * a.getElementSize());
      const e = new Array(a.getElementSize());
      moved.forEach((vertex, j) => { a.getElement(vertex, e); out.set(e, j * a.getElementSize()); });
      np.setAttribute(sem, doc.createAccessor().setType(a.getType()).setArray(out).setNormalized(a.getNormalized()));
    }
    newMesh.addPrimitive(np);
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)));
  }
  if (!newMesh.listPrimitives().length) throw new Error(`--split-parts: ninguna pieza de "${srcName}" cabe entera en la caja de "${newName}"`);
  const node = doc.createNode(newName.toLowerCase()).setMesh(newMesh)
    .setTranslation(src.getTranslation()).setRotation(src.getRotation()).setScale(src.getScale());
  (src.getParentNode() ?? doc.getRoot().listScenes()[0]).addChild(node);
}

// --fix-winding: piezas cerradas del revés (volumen con signo negativo respecto a su centroide, en el espacio del GLB y
// teniendo en cuenta si el nodo refleja) dadas la vuelta: orden de los vértices invertido y normales conservadas (las que
// no coincidan con el orden nuevo, invertidas). Los triángulos se desindexan; weld los vuelve a unir
if (args.includes('--fix-winding')) {
  let fixedParts = 0;
  let fixedTris = 0;
  for (const n of root.listNodes()) {
    const mesh = n.getMesh();
    if (!mesh) continue;
    const W = n.getWorldMatrix();
    const tw = (v) => [0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k]);
    const det = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]);
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos || prim.getMode() !== 4) continue;
      const nor = prim.getAttribute('NORMAL');
      const idx = prim.getIndices();
      const triCount = (idx ? idx.getCount() : pos.getCount()) / 3;
      const vi = (t, k) => (idx ? idx.getScalar(t * 3 + k) : t * 3 + k);
      // Vértices en el espacio del GLB, soldados por posición (0.1 mm), y componentes conexas
      const v = [0, 0, 0];
      const world = [];
      const keyOf = new Map();
      const id = new Int32Array(pos.getCount());
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        const w = tw(v);
        world.push(w);
        const key = w.map((x) => Math.round(x * 1e4)).join(',');
        if (!keyOf.has(key)) keyOf.set(key, keyOf.size);
        id[i] = keyOf.get(key);
      }
      const parent = Int32Array.from({ length: keyOf.size }, (_, i) => i);
      const find = (x) => {
        while (parent[x] !== x) x = parent[x] = parent[parent[x]];
        return x;
      };
      for (let t = 0; t < triCount; t++) {
        const r = find(id[vi(t, 0)]);
        parent[find(id[vi(t, 1)])] = r;
        parent[find(id[vi(t, 2)])] = r;
      }
      const comps = new Map();
      for (let t = 0; t < triCount; t++) {
        const r = find(id[vi(t, 0)]);
        if (!comps.has(r)) comps.set(r, []);
        comps.get(r).push(t);
      }
      const reverse = new Uint8Array(triCount);
      let any = 0;
      for (const tris of comps.values()) {
        // Cerrada: cada arista en dos triángulos
        const edges = new Map();
        const c = [0, 0, 0];
        for (const t of tris) {
          for (let k = 0; k < 3; k++) {
            const e = [id[vi(t, k)], id[vi(t, (k + 1) % 3)]].sort((x, y) => x - y).join('_');
            edges.set(e, (edges.get(e) || 0) + 1);
            for (let j = 0; j < 3; j++) c[j] += world[vi(t, k)][j] / (tris.length * 3);
          }
        }
        if (![...edges.values()].every((x) => x === 2)) continue;
        let vol = 0;
        for (const t of tris) {
          const [p, q, r] = [0, 1, 2].map((k) => world[vi(t, k)].map((x, j) => x - c[j]));
          vol += p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]);
        }
        if (vol >= 0) continue;
        for (const t of tris) reverse[t] = 1;
        any += tris.length;
        fixedParts++;
      }
      if (!any) continue;
      fixedTris += any;
      // Normal de cada triángulo dado la vuelta frente a su orden nuevo (en el espacio de la malla; si el nodo refleja,
      // determinante negativo, la cara visible es la contraria)
      const flipN = new Uint8Array(triCount);
      if (nor) {
        const a3 = [0, 0, 0], b3 = [0, 0, 0], c3 = [0, 0, 0], na = [0, 0, 0], nb = [0, 0, 0], nc = [0, 0, 0];
        for (let t = 0; t < triCount; t++) {
          if (!reverse[t]) continue;
          // Orden nuevo: 0, 2, 1
          pos.getElement(vi(t, 0), a3); pos.getElement(vi(t, 2), b3); pos.getElement(vi(t, 1), c3);
          nor.getElement(vi(t, 0), na); nor.getElement(vi(t, 1), nb); nor.getElement(vi(t, 2), nc);
          const u = [b3[0] - a3[0], b3[1] - a3[1], b3[2] - a3[2]];
          const q = [c3[0] - a3[0], c3[1] - a3[1], c3[2] - a3[2]];
          const g = [u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]];
          if ((g[0] * (na[0] + nb[0] + nc[0]) + g[1] * (na[1] + nb[1] + nc[1]) + g[2] * (na[2] + nb[2] + nc[2])) * det < 0) flipN[t] = 1;
        }
      }
      for (const sem of prim.listSemantics()) {
        const acc = prim.getAttribute(sem);
        const size = acc.getElementSize();
        const out = new (acc.getArray().constructor)(triCount * 3 * size);
        const e = new Array(size);
        for (let t = 0; t < triCount; t++) {
          const order = reverse[t] ? [0, 2, 1] : [0, 1, 2];
          for (let k = 0; k < 3; k++) {
            acc.getElement(vi(t, order[k]), e);
            if (sem === 'NORMAL' && flipN[t]) for (let j = 0; j < 3; j++) e[j] = -e[j];
            out.set(e, (t * 3 + k) * size);
          }
        }
        prim.setAttribute(sem, doc.createAccessor().setType(acc.getType()).setArray(out).setNormalized(acc.getNormalized()));
      }
      prim.setIndices(null);
    }
  }
  console.log(`--fix-winding: ${fixedParts} piezas cerradas del revés dadas la vuelta (${fixedTris} triángulos)`);
}

// --add-box: placa con un material del modelo (ver la cabecera)
for (const spec of optAll('add-box')) {
  const m = /^([^=:]+)=([^:]+):(.+)$/.exec(spec);
  const b = m ? m[3].split(',').map(Number) : [];
  if (!m || b.length !== 6 || b.some(Number.isNaN)) throw new Error(`--add-box: formato nombre=material:x0,y0,z0,x1,y1,z1 (${spec})`);
  const mat = root.listMaterials().find((x) => (x.getName() || '').toLowerCase() === m[2].toLowerCase());
  if (!mat) throw new Error(`--add-box: no existe el material "${m[2]}"`);
  const [x0, x1] = [Math.min(b[0], b[3]), Math.max(b[0], b[3])];
  const [y0, y1] = [Math.min(b[1], b[4]), Math.max(b[1], b[4])];
  const [z0, z1] = [Math.min(b[2], b[5]), Math.max(b[2], b[5])];
  // 6 caras con sus 4 esquinas en sentido antihorario visto desde fuera (normal hacia fuera)
  const faces = [
    [[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]],
    [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
    [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]],
    [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
    [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]]
  ];
  const P = [], N = [], I = [];
  for (const [n, q] of faces) {
    const k = P.length / 3;
    for (const p of q) { P.push(...p); N.push(...n); }
    I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const prim = doc.createPrimitive().setMaterial(mat)
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(P)))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(N)))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(I)));
  const name = m[1].trim().toLowerCase();
  // ¿Nodo existente con una primitiva de ese material y solo posición y normal? La placa se le suma (en su espacio)
  const host = root.listNodes().find((x) => x.getName() === name && x.getMesh());
  const hp = host?.getMesh().listPrimitives().find((q) => q.getMaterial() === mat && q.listSemantics().sort().join() === 'NORMAL,POSITION');
  if (hp) {
    const inv = mat4Invert(host.getWorldMatrix());
    const hpos = hp.getAttribute('POSITION'), hnor = hp.getAttribute('NORMAL');
    const n0 = hpos.getCount();
    const oldIdx = hp.getIndices() ? Array.from(hp.getIndices().getArray()) : Array.from({ length: n0 }, (_, i) => i);
    const pos = Array.from(hpos.getArray()), nor = Array.from(hnor.getArray());
    for (let i = 0; i < P.length; i += 3) {
      const [x, y, z] = [P[i], P[i + 1], P[i + 2]];
      pos.push(inv[0] * x + inv[4] * y + inv[8] * z + inv[12], inv[1] * x + inv[5] * y + inv[9] * z + inv[13], inv[2] * x + inv[6] * y + inv[10] * z + inv[14]);
      const [a, b, c] = [N[i], N[i + 1], N[i + 2]];
      const nn = [inv[0] * a + inv[4] * b + inv[8] * c, inv[1] * a + inv[5] * b + inv[9] * c, inv[2] * a + inv[6] * b + inv[10] * c];
      const l = Math.hypot(...nn) || 1;
      nor.push(nn[0] / l, nn[1] / l, nn[2] / l);
    }
    hp.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)));
    hp.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)));
    hp.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array([...oldIdx, ...I.map((i) => i + n0)])));
  } else {
    doc.getRoot().listScenes()[0].addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  }
}

// --rename nodo=nuevo
for (const spec of optAll('rename')) {
  const [from, to] = spec.split('=').map((s) => (s || '').trim().toLowerCase());
  const n = root.listNodes().find((x) => x.getName() === from);
  if (!n || !to) throw new Error(`--rename: formato nodo=nuevo y el nodo debe existir (${spec})`);
  n.setName(to);
  n.getMesh()?.setName(to);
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
