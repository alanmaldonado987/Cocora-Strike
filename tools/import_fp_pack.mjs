// tools/import_fp_pack.mjs
// Pack de primera persona (brazos + arma animados, Sketchfab CC-BY 4.0) -> GLB ligero por ranura en
// client/assets/models/fp/<ranura>.glb más sus metadatos medidos en client/assets/models/fp/packs.json.
// La configuración de cada pack está en tools/fp_packs.json (fuente, escala, cámara, recortes de clip, piezas, miras).
//
// Qué hace, por pack:
//   1. Lee el pack: un GLB (Sketchfab) o un FBX ("source" .fbx: se convierte con FBX2glTF, ver "Fuentes" abajo; el
//      GLB de Sketchfab del AKM trae la piel de los brazos rota en three.js y el FBX original no). Créditos: los
//      asset.extras del propio GLB o de "metaFrom" (el GLB de Sketchfab). Nombres de nodo seguros para three.js y
//      únicos; "rename" los aclara. Si trae KHR_materials_pbrSpecularGlossiness lo pasa a metal/rugosidad
//      (metalRough()); "textures" asigna texturas sueltas del pack (en "textureDir") por material, y "materials"
//      corrige factores (el M4 trae especular 0: sin esto quedaría de plástico mate) y el lado de su color ("tex").
//   2. Clips de juego (draw, fire, reload, reload_empty, holster, inspect): cada uno sale de UN clip con nombre del
//      pack ("from"), recortado a la UNIÓN de los tramos activos de sus pistas (por pista, del primer al último
//      fotograma en que cambia; el M4 trae sus clips con nombre pero con tiempos de una línea de tiempo común de
//      10 s y three.js los alargaría desde 0) o a "start"/"end" (s) si se dan, con el tiempo desplazado a 0. Un pack
//      con todas las animaciones en un solo clip (los de DJMaesen) necesita "start"/"end" explícitos por clip: la
//      unión de tramos activos de ese clip único sería la línea de tiempo entera. Todos los clips animan las mismas
//      pistas (las que no traía su clip, quietas en la pose de reposo del pack): al cambiar de clip no quedan huesos
//      a medias. "segments": [[inicio, fin], ...] (s) en lugar de start/end junta varios tramos del mismo clip uno
//      tras otro (p. ej. la recarga en vacío del francotirador = cambio de cargador + el cerrojo del clip de disparo:
//      elegir costuras en la misma pose, la pose quieta). "mute": [nodos] deja esos nodos quietos en la pose quieta
//      durante el clip (p. ej. la corredera de la pistola en la recarga táctica: el pack solo trae recargas en vacío).
//      "idle" es la pose de un instante de un clip ("at": segundos, "start" o "end") quieta durante "duration" s
//      (el balanceo lo pone el cliente). Esa pose queda además como pose de reposo del GLB.
//   3. Espacio del rig: un solo nodo raíz "fp_rig" (el nodo "root" de la configuración, con todo lo que cuelga) cuya
//      transformación deja la cámara del animador ("camera.node", o el nodo con cámara de glTF; "forward": eje local
//      hacia el que mira, -Z como en three.js o +X como las cámaras FBX) en el ORIGEN mirando a -Z con +Y arriba, en
//      metros ("metresPerUnit" = metros por unidad del mundo del pack). Un pack sin cámara (los de DJMaesen: brazos
//      para Unity, colgados de la cámara del juego) la da con "camera.position" (unidades del mundo del pack) y
//      "forward" (eje del mundo hacia el que mira, +Z en esos packs): es el encuadre en cadera que se elige.
//      Con "sightRadius" (m, el del arma de verdad)
//      el rig entero se escala además desde la cámara hasta que alza y punto de mira estén a esa distancia: el
//      encuadre no cambia y el arma queda a tamaño real (las ópticas del juego se modelan en metros). Lo que no
//      cuelga de "root" (envoltorios de Sketchfab, cámara, vacíos) se descarta, y también los nodos de "drop".
//      "joinStatic": las mallas rígidas que no se mueven respecto a su antecesor animado más cercano (balas dentro del
//      cargador, la recámara junto al armazón, la mira de fábrica) se juntan por material en una sola malla colgada de
//      ese antecesor, después de medir: menos llamadas de dibujo (pistola 13 -> 8, francotirador 9 -> 7, subfusil 7 -> 6).
//   4. Texturas a JPEG (proceso aparte: dos versiones de sharp no conviven en el mismo proceso): color a 1024 px,
//      relieve y metal/rugosidad a 512 px (4:4:4); sin oclusión ni emisión. Malla simplificada solo si pasa de 30 000
//      triángulos; pistas de animación sin fotogramas redundantes (resample) y todo comprimido con meshopt.
//   5. Mide en la pose quieta, en el espacio del rig, sobre la malla del arma ("weapon.meshes", o los vértices de una
//      malla con piel cuyo hueso principal está en "weapon.joints"): ejes del arma (componentes principales ajustados
//      al eje del modelado más cercano), la boca (centro del último 4 mm del cañón) y la línea de mira, mirando a lo
//      largo del cañón por su plano central dentro de "window" = [desde, hasta] m por detrás de la boca (en metros
//      antes del ajuste de "sightRadius"): "top" = lo más alto (punto de mira, fondo de la ranura del alza del AKM;
//      con "skip": n, el tramo n+1 desde arriba: el poste bajo el túnel del subfusil),
//      "aperture" = centro del agujero del alza (M4; con "skip": n, el hueco n+1: el aro de la escopeta, cuyo hueco de
//      arriba es el grosor del aro), "tube" = centro del primer hueco de más de 1 cm bajo la pared de
//      arriba (el eje del tubo de una mira telescópica). "rail" (opcional, misma ventana) da la línea superior del riel
//      para montar ópticas. Todo también en el espacio del nodo del arma ("weapon.node"), para seguirla al animarse.
//   6. Armas blancas ("melee": el pack de cuchillo de la ranura fists): sin boca ni miras. Se mide la hoja en el espacio
//      del nodo del arma (measureBlade: pomo, centro del mango, guarda y punta sobre el eje "melee.blade.axis", con el
//      filo hacia "melee.blade.edge") y, con "melee.dropMesh", la malla del cuchillo del pack se quita después de medir:
//      en el juego se cuelga de ese nodo el modelo del arma blanca elegida (fpMelee.js), con su guarda en la guarda medida.
//      "impact" de cada clip de ataque = instante (s del clip) en que la hoja golpea (la punta a su máxima velocidad):
//      el cliente acelera el clip para que caiga en el golpe del juego (fpMelee.attackSpeed).
//
// Fuentes: tools/fp_packs.json → "packs".<ranura>.source/metaFrom/textureDir son relativas a la carpeta de los packs
// (srcRoot, por defecto ~/Downloads; --src <dir> o FP_PACKS_SRC la cambian). "download" de cada pack dice de dónde
// bajarlo (Sketchfab, CC BY 4.0) y cómo dejarlo en esa carpeta. FBX2glTF (solo packs FBX): --fbx2gltf <exe> o
// FBX2GLTF; si no, el paquete npm "fbx2gltf" (npm i --no-save fbx2gltf en el repo, o en fbx2gltfPackage, relativo a srcRoot).
//
// Uso: node tools/import_fp_pack.mjs [ranura ... | arms] [--info] [--profile] [--src <dir>] [--fbx2gltf <exe>]
//   arms       los brazos sin arma de las armas sin pack propio ("arms" de fp_packs.json, ver importArms); sin ranuras
//              se importan todos los packs y los brazos
//   --info     solo analiza: clips del pack con su tramo activo y nodos (no escribe nada)
//   --spans [expr]  con --info: tramos en que se mueve cada pista (nodos cuyo nombre case con la expresión regular),
//              para cortar los packs de una sola línea de tiempo (piezas del arma, muñecas: ver "tramos" en fp_packs.json)
//   --profile  imprime además el perfil del arma por su plano central (tramos tapados por cm desde la boca) para
//              elegir las ventanas de alza, punto de mira y riel
// Capturas de verificación: visor fp_pack_view.html (carpeta _tools del análisis de armas, fuera del repo).

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, meshopt, metalRough, resample, joinPrimitives, transformPrimitive, cloneDocument } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as M from './lib/fpPackMath.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_FILE = JSON.parse(fs.readFileSync(path.join(REPO, 'tools/fp_packs.json'), 'utf8'));
const CONFIG = CONFIG_FILE.packs;
const OUT_DIR = path.join(REPO, 'client/assets/models/fp');
const PACKS_JSON = path.join(OUT_DIR, 'packs.json');
const TEX = 1024; // textura de color
const DATA_TEX = 512; // relieve y metal/rugosidad
const MAX_TRIS = 30000;
/**
 * Clips de juego. Además de los de siempre, las recargas por fases (escopeta y revólver, ver fpPackState.js):
 * reload_start (preparar: girar el arma y abrir), reload_insert (un cartucho, en bucle), reload_end (volver sin
 * bombear), reload_pump (volver bombeando: escopeta vacía), reload_open (revólver: abrir el tambor y expulsar) y
 * reload_close (cerrar el tambor y volver). Armas blancas (fpMelee.js): slash (revés: prepara a la izquierda y corta
 * hacia la derecha), slash2 (tajo en diagonal de arriba a la derecha hacia abajo a la izquierda), stab (puñalada con la
 * hoja invertida) y jab (golpe al frente con la hoja invertida en el puño).
 */
const GAME_CLIPS = ['draw', 'idle', 'fire', 'reload', 'reload_empty', 'holster', 'inspect',
  'reload_start', 'reload_insert', 'reload_end', 'reload_pump', 'reload_open', 'reload_close',
  'slash', 'slash2', 'stab', 'jab'];

const args = process.argv.slice(2);
const INFO = args.includes('--info');
const PROFILE = args.includes('--profile');
const optValue = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const SPANS = args.includes('--spans') ? new RegExp(args[args.indexOf('--spans') + 1]?.startsWith('--') ? '.' : args[args.indexOf('--spans') + 1] ?? '.') : null;
const slots = args.filter((a, i) => !a.startsWith('--') && !['--src', '--fbx2gltf', '--spans'].includes(args[i - 1]));
/** Carpeta de los packs descargados: --src, FP_PACKS_SRC o srcRoot de la configuración ("~" = carpeta del usuario). */
const SRC_ROOT = (optValue('--src') ?? process.env.FP_PACKS_SRC ?? CONFIG_FILE.srcRoot ?? '~/Downloads').replace(/^~(?=$|[/\\])/, os.homedir());
const src = (p) => (p == null ? p : path.isAbsolute(p) ? p : path.join(SRC_ROOT, p));

/**
 * Ejecutable de FBX2glTF: --fbx2gltf o FBX2GLTF; si no, el del paquete npm "fbx2gltf" (instalado en el repo o en
 * fbx2gltfPackage, relativo a la carpeta de los packs), en bin/<sistema>/FBX2glTF[.exe].
 */
function findFbx2gltf() {
  const direct = optValue('--fbx2gltf') ?? process.env.FBX2GLTF;
  if (direct) return direct;
  const dirs = [];
  try { dirs.push(path.dirname(createRequire(path.join(REPO, 'package.json')).resolve('fbx2gltf/package.json'))); } catch { /* no instalado en el repo */ }
  if (CONFIG_FILE.fbx2gltfPackage) dirs.push(src(CONFIG_FILE.fbx2gltfPackage));
  for (const d of dirs) {
    const exe = path.join(d, 'bin', os.type(), `FBX2glTF${os.type() === 'Windows_NT' ? '.exe' : ''}`);
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error('FBX2glTF no encontrado: instálalo sin tocar package.json con "npm i --no-save fbx2gltf" (no va en las dependencias: los jugadores hacen npm install), o pasa --fbx2gltf <exe> / FBX2GLTF');
}
for (const s of slots) if (!CONFIG[s] && s !== 'arms') throw new Error(`ranura desconocida: ${s} (ver tools/fp_packs.json)`);

/** Imagen -> JPEG de lado máximo `size` en un proceso aparte; `data`: mapa de datos (4:4:4, sin submuestreo). */
function toJpeg(image, size, data) {
  const enc = data ? `{quality:85,chromaSubsampling:'4:4:4'}` : `{quality:84}`;
  const code = `const sharp=require('sharp');const c=[];process.stdin.on('data',d=>c.push(d)).on('end',async()=>{` +
    `process.stdout.write(await sharp(Buffer.concat(c)).removeAlpha().resize(${size},${size},{fit:'inside',withoutEnlargement:true}).jpeg(${enc}).toBuffer())})`;
  return new Uint8Array(execFileSync(process.execPath, ['-e', code], { input: Buffer.from(image), maxBuffer: 256 << 20, cwd: REPO }));
}

/** JSON legible: objetos con sangría de 2 y listas de valores sueltos en una línea ([x, y, z]). */
function pretty(v, ind = '') {
  if (Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object') && JSON.stringify(v).length <= 100) return `[${v.map((x) => JSON.stringify(x)).join(', ')}]`;
  if (v && typeof v === 'object') {
    const arr = Array.isArray(v);
    const items = arr ? v.map((x) => pretty(x, `${ind}  `)) : Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${pretty(x, `${ind}  `)}`);
    if (!items.length) return arr ? '[]' : '{}';
    return `${arr ? '[' : '{'}\n${items.map((e) => `${ind}  ${e}`).join(',\n')}\n${ind}${arr ? ']' : '}'}`;
  }
  return JSON.stringify(v);
}

/** JSON de un GLB (solo el primer bloque: sin cargar mallas ni texturas). */
function glbJson(file) {
  const b = fs.readFileSync(file);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
}

/** FBX del pack -> GLB temporal con FBX2glTF (ver findFbx2gltf); devuelve su ruta. */
function fbxToGlb(cfg, slot) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `fp_pack_${slot}_`));
  const out = path.join(dir, 'pack');
  execFileSync(findFbx2gltf(), ['-b', '--pbr-metallic-roughness', '--anim-framerate', 'bake30', '-i', src(cfg.source), '-o', out], { stdio: 'pipe' });
  return `${out}.glb`;
}

/**
 * Metal y rugosidad sueltos (grises) -> una imagen PNG de glTF de lado máximo `size` (R = 255, G = rugosidad,
 * B = metal; sin archivo de metal, 0). Proceso aparte, como toJpeg.
 */
function packMetalRough(metalPath, roughPath, size) {
  const code = `const sharp=require('sharp');(async()=>{const g=(f)=>sharp(f).resize(${size},${size},{fit:'inside'}).toColourspace('b-w').raw().toBuffer({resolveWithObject:true});` +
    `const r=await g(${JSON.stringify(roughPath)});const m=${metalPath ? `await g(${JSON.stringify(metalPath)})` : 'null'};const w=r.info.width,h=r.info.height,n=w*h;` +
    `if(m&&(m.info.width!==w||m.info.height!==h))throw new Error('metal y rugosidad de distinto tamaño');` +
    `const o=Buffer.alloc(n*3);for(let k=0;k<n;k++){o[k*3]=255;o[k*3+1]=r.data[k*r.info.channels];o[k*3+2]=m?m.data[k*m.info.channels]:0}` +
    `process.stdout.write(await sharp(o,{raw:{width:w,height:h,channels:3}}).png().toBuffer())})()`;
  return new Uint8Array(execFileSync(process.execPath, ['-e', code], { maxBuffer: 256 << 20, cwd: REPO }));
}

const round = (v, d = 4) => (Array.isArray(v) ? v.map((x) => round(x, d)) : Number(v.toFixed(d)) + 0);
const countTris = (root) => root.listMeshes().reduce((s, m) => s + m.listPrimitives()
  .reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);

/** Nombres de nodo seguros para three.js (PropertyBinding quita espacios y "[].:/") y únicos. */
function sanitizeNames(root) {
  const seen = new Set();
  for (const n of root.listNodes()) {
    const base = (n.getName() || 'nodo').replace(/[\s[\].:/|]/g, '_');
    let name = base;
    for (let k = 2; seen.has(name); k++) name = `${base}_${k}`;
    seen.add(name);
    n.setName(name);
  }
}

function disposeTree(node) {
  for (const c of node.listChildren()) disposeTree(c);
  node.dispose();
}

/** Pistas de un clip: [{ node, path, times, values, size }]. */
function tracksOf(anim) {
  return anim.listChannels().map((ch) => {
    const s = ch.getSampler();
    if (s.getInterpolation() === 'CUBICSPLINE') throw new Error(`${anim.getName()}: interpolación CUBICSPLINE no soportada`);
    if (ch.getTargetPath() === 'weights') throw new Error(`${anim.getName()}: pistas de morph no soportadas`);
    return { node: ch.getTargetNode(), path: ch.getTargetPath(), times: s.getInput().getArray(), values: s.getOutput().getArray(),
      size: s.getOutput().getElementSize() };
  });
}

/** Tramo activo de un clip (unión de los tramos de sus pistas) y su rango de tiempos. */
function clipSpan(tracks) {
  let lo = Infinity, hi = -Infinity, t0 = Infinity, t1 = -Infinity;
  for (const tr of tracks) {
    t0 = Math.min(t0, tr.times[0]);
    t1 = Math.max(t1, tr.times[tr.times.length - 1]);
    const span = M.activeSpan(tr.times, tr.values, tr.size);
    if (span) { lo = Math.min(lo, span[0]); hi = Math.max(hi, span[1]); }
  }
  return { range: [t0, t1], span: lo <= hi ? [lo, hi] : [t0, t1] };
}

/**
 * Tramos en que una pista se mueve: fotogramas seguidos con cambio (> eps por componente); dos tramos separados por
 * menos de `gap` s se unen. Para cortar las líneas de tiempo únicas (--info --spans).
 */
function movingSpans(times, values, size, eps = 1e-4, gap = 0.05) {
  const spans = [];
  let cur = null;
  for (let i = 1; i < times.length; i++) {
    let d = 0;
    for (let c = 0; c < size; c++) d = Math.max(d, Math.abs(values[i * size + c] - values[(i - 1) * size + c]));
    if (d > eps) {
      if (cur && times[i - 1] - cur[1] <= gap) cur[1] = times[i];
      else { if (cur) spans.push(cur); cur = [times[i - 1], times[i]]; }
    }
  }
  if (cur) spans.push(cur);
  return spans;
}

const restOf = (node, p) => (p === 'translation' ? node.getTranslation() : p === 'rotation' ? node.getRotation() : node.getScale());

/**
 * Junta por material las mallas rígidas que no se mueven respecto a su antecesor animado más cercano (o la raíz del rig)
 * en una malla nueva colgada de él; los nodos se quedan (las piezas se buscan por nombre), sin malla. Devuelve cuántas
 * llamadas de dibujo se ahorran.
 */
function joinStaticMeshes(doc, rigRoot) {
  const animated = new Set();
  for (const a of doc.getRoot().listAnimations()) for (const ch of a.listChannels()) animated.add(ch.getTargetNode());
  const groups = new Map(); // antecesor -> clave (material + atributos) -> [{ node, mesh, prim }]
  const visit = (node, anchor) => {
    const a = animated.has(node) ? node : anchor;
    const mesh = node.getMesh();
    if (mesh && !node.getSkin()) {
      for (const prim of mesh.listPrimitives()) {
        const key = [prim.getMaterial()?.getName() ?? '', prim.getMode(), !!prim.getIndices(), ...prim.listSemantics().sort()].join('|');
        if (!groups.has(a)) groups.set(a, new Map());
        const g = groups.get(a);
        if (!g.has(key)) g.set(key, { material: prim.getMaterial(), items: [] });
        g.get(key).items.push({ node, mesh, prim });
      }
    }
    for (const c of node.listChildren()) visit(c, a);
  };
  visit(rigRoot, rigRoot);
  let saved = 0;
  for (const [anchor, byKey] of groups) {
    const inv = M.invert(anchor.getWorldMatrix());
    for (const { material, items } of byKey.values()) {
      if (items.length < 2) continue;
      const prims = items.map(({ node, prim }) => {
        // Copia con sus propios accesores (dedup pudo compartirlos con mallas que no se juntan)
        const p = prim.clone();
        for (const sem of p.listSemantics()) p.setAttribute(sem, p.getAttribute(sem).clone());
        if (p.getIndices()) p.setIndices(p.getIndices().clone());
        transformPrimitive(p, M.mul(inv, node.getWorldMatrix()));
        return p;
      });
      const joined = joinPrimitives(prims);
      for (const p of prims) p.dispose();
      const name = `${anchor.getName()}_${material?.getName() ?? 'mat'}_fijas`;
      anchor.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(joined)));
      for (const { node, mesh, prim } of items) {
        mesh.removePrimitive(prim);
        if (!mesh.listPrimitives().length && node.getMesh() === mesh) node.setMesh(null);
      }
      saved += items.length - 1;
    }
  }
  return saved;
}

/** Rotación de corrección para que el eje "forward" local de la cámara quede como -Z. */
const FORWARD_FIX = {
  '-Z': [0, 0, 0, 1],
  '+X': [0, -Math.SQRT1_2, 0, Math.SQRT1_2], // giro de -90° en Y: -Z -> +X
  '-X': [0, Math.SQRT1_2, 0, Math.SQRT1_2],
  '+Z': [0, 1, 0, 0],
};

/**
 * Malla del arma en el espacio del rig: vértices (malla rígida por nombre, o con piel: los vértices cuyo hueso
 * principal está en "joints") y sus triángulos (índices a los vértices; solo los que tienen los 3 vértices dentro).
 * `axes`: los ejes X, Y, Z del espacio en que se modeló el arma, vistos en el rig (el modelador la alinea con ellos).
 */
function weaponGeometry(root, wcfg) {
  const pts = [], tris = [];
  let axes = null;
  const axesOf = (m) => [0, 1, 2].map((c) => M.norm([m[c * 4], m[c * 4 + 1], m[c * 4 + 2]]));
  const meshes = new Set(wcfg.meshes ?? []);
  const joints = new Set(wcfg.joints ?? []);
  const v = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const skin = node.getSkin();
    const rigid = meshes.has(node.getName()) || meshes.has(mesh.getName());
    let mats = null, want = null;
    if (!rigid) {
      if (!skin || !joints.size) continue;
      const list = skin.listJoints();
      const ibm = skin.getInverseBindMatrices();
      mats = list.map((jn, k) => M.mul(jn.getWorldMatrix(), ibm ? Array.from(ibm.getElement(k, new Array(16))) : M.compose([0, 0, 0], [0, 0, 0, 1], 1)));
      want = new Set(list.map((jn, k) => (joints.has(jn.getName()) ? k : -1)).filter((k) => k >= 0));
      if (!want.size) continue;
    }
    const m = node.getWorldMatrix();
    axes ??= rigid ? axesOf(m) : axesOf(mats[[...want][0]]);
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
      const map = new Int32Array(pos.getCount()).fill(-1);
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        if (rigid) { map[i] = pts.push(M.apply(m, v)) - 1; continue; }
        J.getElement(i, j); W.getElement(i, w);
        let best = 0;
        for (let k = 1; k < 4; k++) if (w[k] > w[best]) best = k;
        if (!want.has(j[best])) continue;
        const p = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          if (!w[k]) continue;
          const q = M.apply(mats[j[k]], v);
          p[0] += w[k] * q[0]; p[1] += w[k] * q[1]; p[2] += w[k] * q[2];
        }
        map[i] = pts.push(p) - 1;
      }
      const idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      for (let t = 0; t < n; t += 3) {
        const a = map[idx ? idx.getScalar(t) : t], b = map[idx ? idx.getScalar(t + 1) : t + 1], c = map[idx ? idx.getScalar(t + 2) : t + 2];
        if (a >= 0 && b >= 0 && c >= 0) tris.push(a, b, c);
      }
    }
  }
  if (pts.length < 100) throw new Error(`malla del arma no encontrada o muy pequeña (${pts.length} vértices)`);
  return { pts, tris, axes };
}

/**
 * Tramos de alto (u) que tapa el arma mirando a lo largo del cañón por la línea lateral r = r0, entre d0 y d1 m por
 * detrás de la boca: cada triángulo corta el plano r = r0 en un segmento (en f y u), que se recorta a ese tramo de f.
 * Devuelve los tramos de u unidos (de arriba abajo) y el f medio de lo tocado.
 */
function coverAt(loc, tris, fmax, d0, d1, r0) {
  const fa = fmax - d1, fb = fmax - d0;
  const segs = [];
  let fsum = 0, fn = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const P = [loc[tris[t]], loc[tris[t + 1]], loc[tris[t + 2]]];
    if (Math.max(P[0][0], P[1][0], P[2][0]) < fa || Math.min(P[0][0], P[1][0], P[2][0]) > fb) continue;
    const hits = [];
    for (let e = 0; e < 3; e++) {
      const A = P[e], B = P[(e + 1) % 3];
      if ((A[2] - r0) * (B[2] - r0) > 0 || A[2] === B[2]) continue;
      const k = (r0 - A[2]) / (B[2] - A[2]);
      hits.push([A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k]);
    }
    if (hits.length < 2) continue;
    // Segmento de corte (f, u) recortado a [fa, fb]
    let [p, q] = [hits[0], hits[1]];
    if (p[0] > q[0]) [p, q] = [q, p];
    if (q[0] < fa || p[0] > fb) continue;
    const at = (f) => (q[0] === p[0] ? p[1] : p[1] + ((q[1] - p[1]) * (f - p[0])) / (q[0] - p[0]));
    const f0 = Math.max(p[0], fa), f1 = Math.min(q[0], fb);
    const u0 = q[0] === p[0] ? Math.min(p[1], q[1]) : at(f0), u1 = q[0] === p[0] ? Math.max(p[1], q[1]) : at(f1);
    segs.push([Math.min(u0, u1), Math.max(u0, u1)]);
    fsum += (f0 + f1) / 2; fn++;
  }
  segs.sort((x, y) => y[1] - x[1]);
  const merged = [];
  for (const sg of segs) {
    const last = merged[merged.length - 1];
    if (last && sg[1] >= last[0] - 0.0002) last[0] = Math.min(last[0], sg[0]);
    else merged.push([...sg]);
  }
  return { merged, f: fn ? fsum / fn : null };
}

/**
 * Ejes del arma, boca, alza, punto de mira y riel (espacio del rig). Coordenadas del arma: f hacia la boca,
 * u hacia arriba, r a la derecha, medidas desde el centro de la nube de vértices.
 *   mira "top": lo más alto de la pieza en la línea central (punto de mira, o el fondo de la ranura de un alza);
 *   mira "aperture": el centro del agujero del alza (el primer hueco de 1-10 mm bajo su borde superior).
 */
function measureWeapon({ pts, tris, axes }, cfg, name) {
  const pca = M.principalAxes(pts);
  // Los ejes principales se ajustan al eje del modelado más cercano: los salientes de un lado (palanca, manija)
  // los ladean un par de grados, y un plano central ladeado pasa al lado de un punto de mira de 2 mm
  const snap = (a) => {
    const best = axes.map((e) => M.dot(e, a)).reduce((bi, d, i, all) => (Math.abs(d) > Math.abs(all[bi]) ? i : bi), 0);
    const d = M.dot(axes[best], a);
    if (Math.abs(d) < 0.95) { console.warn(`  ${name}: eje principal a ${((Math.acos(Math.abs(d)) * 180) / Math.PI).toFixed(1)}° del modelado; se usa el principal`); return a; }
    return axes[best].map((x) => x * Math.sign(d));
  };
  pca.axes = [snap(pca.axes[0]), snap(pca.axes[1])];
  let F = M.norm(pca.axes[0]);
  if (F[2] > 0) F = F.map((x) => -x); // la boca, lejos de la cámara (-Z)
  let U = M.norm(pca.axes[1].map((x, k) => x - F[k] * M.dot(F, pca.axes[1])));
  if (U[1] < 0) U = U.map((x) => -x);
  const R = M.cross(F, U);
  const c = pca.center;
  const loc = pts.map((p) => { const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; return [M.dot(d, F), M.dot(d, U), M.dot(d, R)]; });
  const toRig = (f, u, r) => [0, 1, 2].map((k) => c[k] + f * F[k] + u * U[k] + r * R[k]);
  let fmax = -Infinity, fmin = Infinity;
  for (const p of loc) { fmax = Math.max(fmax, p[0]); fmin = Math.min(fmin, p[0]); }
  // Boca: centro (alto y ancho) de los vértices del último 4 mm
  const tip = loc.filter((p) => p[0] > fmax - 0.004);
  const mid = (arr, k) => (Math.min(...arr.map((p) => p[k])) + Math.max(...arr.map((p) => p[k]))) / 2;
  const mu = mid(tip, 1), mr = mid(tip, 2);
  if (PROFILE) {
    console.log(`  perfil de ${name} por la línea central (d = m desde la boca; u = alto sobre la boca; tramos tapados de arriba abajo):`);
    for (let d = 0; d < fmax - fmin; d += 0.01) {
      const { merged } = coverAt(loc, tris, fmax, d, d + 0.01, mr);
      if (merged.length) console.log(`    d ${d.toFixed(2)}  ${merged.slice(0, 4).map(([a, b]) => `${(b - mu).toFixed(4)}..${(a - mu).toFixed(4)}`).join('  ')}`);
    }
  }
  const sight = (spec, label) => {
    const [d0, d1] = spec.window;
    const { merged, f } = coverAt(loc, tris, fmax, d0, d1, mr);
    if (!merged.length) throw new Error(`${name}: ${label} sin geometría en la línea central (${spec.window})`);
    const mode = spec.mode ?? 'top';
    if (mode === 'top') {
      // "skip": tramos de arriba que no son la mira (p. ej. el túnel que protege el poste del subfusil)
      const k = spec.skip ?? 0;
      if (k >= merged.length) throw new Error(`${name}: ${label}: skip ${k} con ${merged.length} tramos`);
      return toRig(f, merged[k][1], mr);
    }
    if (mode === 'tube') {
      // Tubo hueco (mira telescópica): el centro del primer hueco de más de 1 cm bajo la pared de arriba
      for (let i = 0; i + 1 < merged.length; i++) {
        if (merged[i][0] - merged[i + 1][1] >= 0.01) return toRig(f, (merged[i][0] + merged[i + 1][1]) / 2, mr);
      }
      throw new Error(`${name}: ${label} sin tubo hueco (${JSON.stringify(merged.slice(0, 4))})`);
    }
    if (mode === 'aperture') {
      // "skip": huecos de 1-10 mm de arriba que no son el agujero (el grosor del aro entre sus dos caras)
      let skip = spec.skip ?? 0;
      for (let i = 0; i + 1 < merged.length; i++) {
        const gap = merged[i][0] - merged[i + 1][1];
        if (gap >= 0.001 && gap <= 0.01 && skip-- <= 0) return toRig(f, (merged[i][0] + merged[i + 1][1]) / 2, mr);
      }
      throw new Error(`${name}: ${label} sin agujero de 1-10 mm (${JSON.stringify(merged.slice(0, 4))})`);
    }
    throw new Error(`${name}: modo de mira desconocido ${mode}`);
  };
  const out = {
    forward: F, up: U, length: fmax - fmin,
    muzzle: toRig(fmax, mu, mr),
    rear: sight(cfg.sight.rear, 'alza'),
    front: sight(cfg.sight.front, 'punto de mira'),
    rail: null,
  };
  if (cfg.rail) {
    const tops = [];
    for (let d = cfg.rail.window[0]; d < cfg.rail.window[1]; d += 0.005) {
      const { merged } = coverAt(loc, tris, fmax, d, d + 0.005, mr);
      if (merged.length) tops.push(merged[0][1]);
    }
    tops.sort((a, b) => a - b);
    const u = tops[tops.length >> 1];
    out.rail = { from: toRig(fmax - cfg.rail.window[1], u, mr), to: toRig(fmax - cfg.rail.window[0], u, mr) };
  }
  return out;
}

/** Ejes locales con nombre ("+Y", "-Z", ...) de la configuración. */
const AXIS = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };

/**
 * Hoja de un arma blanca del pack en el espacio del nodo del arma: con el eje de la hoja (hacia la punta) y el lado del
 * filo de "melee.blade" (ejes locales), el pomo (lo más atrás), la punta (lo más adelante), la guarda (el tramo más ancho
 * hacia el filo y el lomo: la cruz) y el centro del mango (entre pomo y guarda, en el centro de su sección).
 * @returns {{ axis: number[], edge: number[], pommel: number[], grip: number[], guard: number[], tip: number[] }}
 */
function measureBlade(root, cfg, weaponNode, name) {
  const { pts } = weaponGeometry(root, cfg.weapon);
  const toLocal = M.invert(weaponNode.getWorldMatrix());
  const axis = AXIS[cfg.melee.blade.axis];
  const edge = AXIS[cfg.melee.blade.edge];
  if (!axis || !edge || M.dot(axis, edge) !== 0) throw new Error(`${name}: melee.blade.axis/edge deben ser ejes distintos (${Object.keys(AXIS)})`);
  const side = M.cross(axis, edge);
  const loc = pts.map((p) => { const l = M.apply(toLocal, p); return [M.dot(l, axis), M.dot(l, edge), M.dot(l, side)]; });
  let a0 = Infinity, a1 = -Infinity;
  for (const p of loc) { a0 = Math.min(a0, p[0]); a1 = Math.max(a1, p[0]); }
  // Secciones de 1/40 del largo: la más ancha (filo + lomo) es la guarda
  const N = 40, step = (a1 - a0) / N;
  const bins = Array.from({ length: N }, () => ({ e0: Infinity, e1: -Infinity, s0: Infinity, s1: -Infinity }));
  for (const p of loc) {
    const b = bins[Math.min(N - 1, Math.floor((p[0] - a0) / step))];
    b.e0 = Math.min(b.e0, p[1]); b.e1 = Math.max(b.e1, p[1]); b.s0 = Math.min(b.s0, p[2]); b.s1 = Math.max(b.s1, p[2]);
  }
  let g = 0;
  for (let i = 1; i < N; i++) if (bins[i].e1 - bins[i].e0 > bins[g].e1 - bins[g].e0) g = i;
  if (g < 2 || g > N - 4) throw new Error(`${name}: guarda no encontrada (tramo ${g} de ${N})`);
  // Centro de la sección del mango (los tramos entre el pomo y la guarda)
  let ce = 0, cs = 0, n = 0;
  for (let i = 0; i < g; i++) { if (bins[i].e1 < bins[i].e0) continue; ce += (bins[i].e0 + bins[i].e1) / 2; cs += (bins[i].s0 + bins[i].s1) / 2; n++; }
  ce /= n; cs /= n;
  const at = (a) => [0, 1, 2].map((k) => a * axis[k] + ce * edge[k] + cs * side[k]);
  const guardA = a0 + (g + 0.5) * step;
  return { axis, edge, pommel: at(a0), grip: at((a0 + guardA) / 2), guard: at(guardA), tip: at(a1) };
}

/**
 * Modelo suelto del arma blanca del pack ("melee.export": tercera persona, botín y armería, catálogo de
 * client/js/world/cocoraAssets.js): solo su malla, sin brazos ni animaciones, en metros, con la hoja hacia +Z, el filo
 * hacia -Y (como el machete cafetero) y el origen en el centro del mango; texturas a "tex" px. Devuelve el largo y la
 * fracción del largo (desde el pomo) donde va la mano, para su entrada del catálogo (size, grip).
 */
async function exportMeleeModel(doc, cfg, blade, weaponNode, name) {
  const ex = cfg.melee.export;
  const out = cloneDocument(doc);
  const oroot = out.getRoot();
  const W = weaponNode.getWorldMatrix();
  const s = M.decomposeUniform(W).s; // metros del rig por unidad local del nodo del arma
  const A = blade.axis, E = blade.edge, X = M.cross(A, E);
  // Local del nodo del arma -> modelo: filas [A×E; -E; A] sobre (p - mango), en metros
  const R = [X[0], X[1], X[2], -E[0], -E[1], -E[2], A[0], A[1], A[2]];
  const g = blade.grip;
  const F = [
    s * R[0], s * R[3], s * R[6], 0,
    s * R[1], s * R[4], s * R[7], 0,
    s * R[2], s * R[5], s * R[8], 0,
    -s * (R[0] * g[0] + R[1] * g[1] + R[2] * g[2]), -s * (R[3] * g[0] + R[4] * g[1] + R[5] * g[2]), -s * (R[6] * g[0] + R[7] * g[1] + R[8] * g[2]), 1,
  ];
  const toLocal = M.invert(W);
  const scene = oroot.listScenes()[0];
  const keep = [];
  for (const n of cfg.weapon.meshes ?? []) {
    const src = doc.getRoot().listNodes().find((x) => x.getName() === n);
    const node = oroot.listNodes().find((x) => x.getName() === n);
    const m = M.mul(F, M.mul(toLocal, src.getWorldMatrix()));
    const d = M.decomposeUniform(m);
    const copy = out.createNode(`${ex.name ?? name}_${n}`).setMesh(node.getMesh()).setTranslation(d.t).setRotation(d.q).setScale([d.s, d.s, d.s]);
    keep.push(copy);
  }
  for (const n of scene.listChildren()) disposeTree(n);
  for (const sc of oroot.listScenes().slice(1)) sc.dispose();
  for (const a of oroot.listAnimations()) a.dispose();
  for (const sk of oroot.listSkins()) sk.dispose();
  for (const k of keep) scene.addChild(k);
  await out.transform(prune());
  for (const t of oroot.listTextures()) {
    const isColor = oroot.listMaterials().some((m) => m.getBaseColorTexture() === t);
    t.setImage(toJpeg(t.getImage(), isColor ? ex.tex ?? 512 : Math.min(256, ex.tex ?? 512), !isColor)).setMimeType('image/jpeg').setURI('');
  }
  oroot.getAsset().generator = 'Cocora-Strike tools/import_fp_pack.mjs';
  await out.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const file = path.join(REPO, 'client/assets/models', ex.file);
  await io.write(file, out);
  const along = (p) => M.dot(p, A);
  const length = (along(blade.tip) - along(blade.pommel)) * s;
  const grip = (along(blade.grip) - along(blade.pommel)) / (along(blade.tip) - along(blade.pommel));
  console.log(`  ${ex.file}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB, largo ${length.toFixed(3)} m, mano a ${grip.toFixed(3)} del largo (cocoraAssets: size, grip)`);
  return { file: ex.file, length: round(length, 3), grip: round(grip, 3) };
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const packs = fs.existsSync(PACKS_JSON) ? JSON.parse(fs.readFileSync(PACKS_JSON, 'utf8')) : {};
packs.space = 'rig: metros, +Y arriba; la cámara del animador en el origen mirando a -Z; pose de reposo del GLB = idle';
packs.notes = {
  pose: 'muzzle, sight, rail y weapon.forward/up se midieron en la pose idle (= reposo del GLB, antes de reproducir clips); para seguir el arma mientras se anima, usar weapon.local (espacio del nodo weapon.node) con su matriz de mundo',
  scale: 'scale = escala uniforme del nodo raíz fp_rig = metros del rig por unidad interna del pack (la de sus huesos y mallas: metresPerUnit x envoltorios de Sketchfab quitados x ajuste a tamaño real por sightRadius); ya aplicada en el GLB, informativa',
  camera: 'camera.position/quaternion = pose de la cámara del animador en el rig (identidad por construcción); fovDeg = vertical a 16:9 desde hFovDeg',
};
packs.slots ??= {};

/**
 * Brazos sin arma ("arms" de tools/fp_packs.json -> client/assets/models/fp/arms.glb y packs.json "arms"): la pose
 * quieta de su pack como reposo, el mismo espacio del rig (cámara en el origen mirando a -Z, metros), el arma y los
 * polos fuera, huesos sin el sufijo numérico de Sketchfab y sin animaciones (las mueve el código: IK de fpArms.js y poses
 * de dedos de fpGripPoses.js). Se anota el marco del arma quitada en reposo (origen y giro en el rig, +Z hacia la boca,
 * +Y arriba): con él se mide cómo la sostiene cada mano.
 */
async function importArms(cfg) {
  console.log(`\n== arms <- ${src(cfg.source)}`);
  const doc = await io.read(src(cfg.source));
  const root = doc.getRoot();
  const meta = root.getAsset().extras ?? {};
  sanitizeNames(root);
  const byName = (n) => {
    const node = root.listNodes().find((x) => x.getName() === n);
    if (!node) throw new Error(`arms: no existe el nodo "${n}"`);
    return node;
  };
  // Pose quieta = reposo
  const anim = root.listAnimations().find((a) => a.getName() === cfg.idle.from);
  if (!anim) throw new Error(`arms: el pack no trae el clip "${cfg.idle.from}"`);
  const tracks = tracksOf(anim);
  const range = clipSpan(tracks).range;
  const at = cfg.idle.at === 'start' ? range[0] : cfg.idle.at === 'end' ? range[1] : Number(cfg.idle.at);
  for (const tr of tracks) {
    const v = M.sampleTrack(tr.times, tr.values, tr.size, at, tr.path === 'rotation');
    if (tr.path === 'translation') tr.node.setTranslation(v);
    else if (tr.path === 'rotation') tr.node.setRotation(M.norm(v));
    else tr.node.setScale(v);
  }
  for (const a of root.listAnimations()) a.dispose();
  // Espacio del rig (como en los packs sin cámara): la cámara elegida en el origen mirando a -Z, en metros
  const fix = FORWARD_FIX[cfg.camera.forward ?? '-Z'];
  const qInv = [-fix[0], -fix[1], -fix[2], fix[3]];
  const S = cfg.metresPerUnit;
  const rp = M.apply(M.quatToMat(qInv), cfg.camera.position);
  const N = M.compose([-S * rp[0], -S * rp[1], -S * rp[2]], qInv, S);
  const rigRoot = byName(cfg.root);
  const local = M.decomposeUniform(M.mul(N, rigRoot.getWorldMatrix()));
  rigRoot.getParentNode()?.removeChild(rigRoot);
  const scene = root.listScenes()[0];
  for (const n of scene.listChildren()) if (n !== rigRoot) disposeTree(n);
  for (const s of root.listScenes().slice(1)) s.dispose();
  scene.addChild(rigRoot);
  rigRoot.setName('fp_rig').setTranslation(local.t).setRotation(local.q).setScale([local.s, local.s, local.s]);
  // Marco del arma en reposo (antes de quitarla)
  const w = M.decomposeUniform(byName(cfg.weapon).getWorldMatrix());
  for (const n of cfg.drop ?? []) disposeTree(byName(n));
  // Huesos sin sufijo numérico (R_wrist_026 -> R_wrist), únicos
  const seen = new Set();
  for (const n of root.listNodes()) {
    const base = n.getName().replace(/_\d+$/, '');
    if (base !== n.getName() && !seen.has(base) && !root.listNodes().some((x) => x !== n && x.getName() === base)) n.setName(base);
    seen.add(n.getName());
  }
  // Texturas (color 1024, datos 512) y geometría
  if (root.listExtensionsUsed().some((e) => e.extensionName === 'KHR_materials_pbrSpecularGlossiness')) await doc.transform(metalRough());
  const texSize = new Map();
  for (const m of root.listMaterials()) {
    m.setEmissiveTexture(null).setEmissiveFactor([0, 0, 0]);
    if (m.getOcclusionTexture() !== m.getMetallicRoughnessTexture()) m.setOcclusionTexture(null);
    if (m.getBaseColorTexture()) texSize.set(m.getBaseColorTexture(), [TEX, false]);
    for (const t of [m.getNormalTexture(), m.getMetallicRoughnessTexture()]) if (t) texSize.set(t, [DATA_TEX, true]);
  }
  await doc.transform(prune());
  for (const t of root.listTextures()) {
    const [size, data] = texSize.get(t) ?? [TEX, false];
    t.setImage(toJpeg(t.getImage(), size, data)).setMimeType('image/jpeg').setURI('');
  }
  await doc.transform(prune(), dedup(), weld());
  root.getAsset().generator = 'Cocora-Strike tools/import_fp_pack.mjs';
  root.getAsset().extras = { title: meta.title, author: meta.author, license: meta.license, source: meta.source };
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const file = 'arms.glb';
  await io.write(path.join(OUT_DIR, file), doc);
  const bytes = fs.statSync(path.join(OUT_DIR, file)).size;
  const bones = root.listSkins().flatMap((s) => s.listJoints().map((j) => j.getName()));
  packs.arms = {
    file,
    title: meta.title,
    author: (meta.author ?? '').replace(/\s*\(.*\)\s*$/, ''),
    authorUrl: /\((https?:[^)]+)\)/.exec(meta.author ?? '')?.[1] ?? null,
    license: (meta.license ?? '').replace(/\s*\(.*\)\s*$/, ''),
    licenseUrl: /\((https?:[^)]+)\)/.exec(meta.license ?? '')?.[1] ?? null,
    url: meta.source,
    bytes,
    triangles: Math.round(countTris(root)),
    scale: Number(local.s.toPrecision(7)),
    pose: `${cfg.idle.from} en ${at.toFixed(3)} s (quieto del subfusil)`,
    weapon: { node: cfg.weapon, position: round(w.t), quaternion: round(w.q, 6) },
    bones,
  };
  console.log(`  ${file}: ${(bytes / 1048576).toFixed(2)} MB, ${packs.arms.triangles} tri, ${bones.length} huesos; arma en ${round(w.t)}`);
}

if ((slots.includes('arms') || !slots.length) && !INFO) await importArms(CONFIG_FILE.arms);

for (const slot of slots.length ? slots.filter((s) => s !== 'arms') : Object.keys(CONFIG)) {
  const cfg = CONFIG[slot];
  console.log(`\n== ${slot} <- ${src(cfg.source)}`);
  const fbx = cfg.source.toLowerCase().endsWith('.fbx');
  const sourceGlb = fbx ? fbxToGlb(cfg, slot) : src(cfg.source);
  const doc = await io.read(sourceGlb);
  if (fbx) fs.rmSync(path.dirname(sourceGlb), { recursive: true, force: true });
  const root = doc.getRoot();
  // Créditos: los del GLB de Sketchfab ("metaFrom", su asset.extras) o los del propio pack
  const meta = (cfg.metaFrom ? glbJson(src(cfg.metaFrom)).asset?.extras : root.getAsset().extras) ?? {};
  const sourceBytes = fs.statSync(src(cfg.metaFrom ?? cfg.source)).size;
  sanitizeNames(root);
  const byName = (n) => {
    const node = root.listNodes().find((x) => x.getName() === n);
    if (!node) throw new Error(`${slot}: no existe el nodo "${n}"`);
    return node;
  };
  // "rename": nombres más claros (p. ej. el AKM tiene armadura y hueso del cargador ambos "mag1"), en orden
  for (const [from, to] of Object.entries(cfg.rename ?? {})) {
    if (root.listNodes().some((x) => x.getName() === to)) throw new Error(`${slot}: rename: ya existe "${to}"`);
    byName(from).setName(to);
  }

  // --- Clips del pack y su tramo activo ---
  const sourceAnims = new Map(root.listAnimations().map((a) => [a.getName(), a]));
  const sourceTracks = new Map([...sourceAnims].map(([n, a]) => [n, tracksOf(a)]));
  for (const [n, tracks] of sourceTracks) {
    const { range, span } = clipSpan(tracks);
    console.log(`  clip "${n}": ${tracks.length} pistas, tiempos ${range[0].toFixed(3)}-${range[1].toFixed(3)} s, se mueve ${span[0].toFixed(3)}-${span[1].toFixed(3)} s (${(span[1] - span[0]).toFixed(3)} s)`);
  }
  if (INFO) {
    console.log('  nodos:', root.listNodes().map((n) => n.getName() + (n.getCamera() ? ' (cámara)' : '')).join(', '));
    console.log('  nodos con malla:', root.listNodes().filter((n) => n.getMesh()).map((n) => `${n.getName()}${n.getSkin() ? ' (piel)' : ''}`).join(', '));
    if (SPANS) {
      for (const [n, tracks] of sourceTracks) {
        console.log(`  tramos en movimiento de "${n}" (s):`);
        for (const tr of tracks) {
          if (!SPANS.test(tr.node.getName())) continue;
          const spans = movingSpans(tr.times, tr.values, tr.size);
          console.log(`    ${tr.node.getName().padEnd(18)} ${tr.path.padEnd(11)} ${spans.map(([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`).join(' ')}`);
        }
      }
    }
    continue;
  }

  // --- Plan de clips de juego ---
  const plan = [];
  for (const [game, spec] of Object.entries(cfg.clips)) {
    if (!GAME_CLIPS.includes(game)) throw new Error(`${slot}: "${game}" no es un clip de juego`);
    const tracks = sourceTracks.get(spec.from);
    if (!tracks) throw new Error(`${slot}: el pack no trae el clip "${spec.from}"`);
    const { span } = clipSpan(tracks);
    const segs = spec.segments ?? [[spec.start ?? span[0], spec.end ?? span[1]]];
    if (!segs.length || segs.some(([a, b]) => !(b > a))) throw new Error(`${slot}/${game}: tramos inválidos ${JSON.stringify(segs)}`);
    const len = segs.reduce((s, [a, b]) => s + b - a, 0);
    if (spec.impact !== undefined && !(spec.impact > 0 && spec.impact < len)) throw new Error(`${slot}/${game}: impact ${spec.impact} fuera del clip (${len.toFixed(3)} s)`);
    plan.push({ game, tracks, segs, mute: new Set(spec.mute ?? []) });
  }
  const idleTracks = sourceTracks.get(cfg.idle.from);
  if (!idleTracks) throw new Error(`${slot}: el pack no trae el clip "${cfg.idle.from}" (idle)`);
  const idleRange = clipSpan(idleTracks).range;
  const idleAt = cfg.idle.at === 'start' ? idleRange[0] : cfg.idle.at === 'end' ? idleRange[1] : Number(cfg.idle.at);

  // Pistas que anima cualquier clip de juego; valor de reposo del pack y de la pose quieta
  const keyOf = (tr) => `${tr.node.getName()}|${tr.path}`;
  const targets = new Map();
  for (const p of plan) for (const tr of p.tracks) targets.set(keyOf(tr), { node: tr.node, path: tr.path, size: tr.size, rest: restOf(tr.node, tr.path) });
  for (const tr of idleTracks) if (!targets.has(keyOf(tr))) targets.set(keyOf(tr), { node: tr.node, path: tr.path, size: tr.size, rest: restOf(tr.node, tr.path) });
  const idleByKey = new Map(idleTracks.map((tr) => [keyOf(tr), M.sampleTrack(tr.times, tr.values, tr.size, idleAt, tr.path === 'rotation')]));
  const idleValue = (key) => idleByKey.get(key) ?? targets.get(key).rest;

  // Datos de cada clip de juego (antes de tocar la jerarquía)
  const clipData = new Map();
  for (const p of plan) {
    for (const n of p.mute) byName(n);
    const byKey = new Map(p.tracks.map((tr) => [keyOf(tr), tr]));
    const duration = p.segs.reduce((s, [a, b]) => s + b - a, 0);
    const data = new Map();
    for (const [key, t] of targets) {
      const tr = byKey.get(key);
      if (p.mute.has(t.node.getName())) {
        const v = idleValue(key);
        data.set(key, { times: Float32Array.from([0, duration]), values: Float32Array.from([...v, ...v]) });
      } else if (!tr) {
        data.set(key, { times: Float32Array.from([0, duration]), values: Float32Array.from([...t.rest, ...t.rest]) });
      } else {
        // Tramos uno tras otro; el primer fotograma de cada tramo siguiente se omite (cae en el mismo instante que el
        // último del anterior: la costura se elige en la misma pose)
        const T = [], V = [];
        let off = 0;
        for (const [k, [a, b]] of p.segs.entries()) {
          const s = M.sliceTrack(tr.times, tr.values, tr.size, a, b, t.path === 'rotation');
          for (let i = k ? 1 : 0; i < s.times.length; i++) {
            T.push(s.times[i] + off);
            for (let c = 0; c < tr.size; c++) V.push(s.values[i * tr.size + c]);
          }
          off += b - a;
        }
        data.set(key, { times: Float32Array.from(T), values: Float32Array.from(V) });
      }
    }
    const segText = p.segs.map(([a, b]) => `${a.toFixed(3)}-${b.toFixed(3)}`).join(' + ');
    clipData.set(p.game, { data, duration, from: `${cfg.clips[p.game].from} ${segText} s${p.mute.size ? ` (quietos: ${[...p.mute].join(', ')})` : ''}` });
  }
  {
    const data = new Map();
    const dur = cfg.idle.duration ?? 1;
    for (const key of targets.keys()) {
      const v = idleValue(key);
      data.set(key, { times: Float32Array.from([0, dur]), values: Float32Array.from([...v, ...v]) });
    }
    clipData.set('idle', { data, duration: dur, from: `${cfg.idle.from} quieto en ${idleAt.toFixed(3)} s` });
  }

  // La pose quieta pasa a ser la de reposo del GLB
  for (const [key, t] of targets) {
    const v = idleValue(key);
    if (t.path === 'translation') t.node.setTranslation(v);
    else if (t.path === 'rotation') t.node.setRotation(M.norm(v));
    else t.node.setScale(v);
  }

  // --- Espacio del rig: cámara en el origen mirando a -Z, en metros ---
  const camPos = cfg.camera.position ?? null;
  const camNode = cfg.camera.node ? byName(cfg.camera.node) : camPos ? null : root.listNodes().find((n) => n.getCamera());
  if (!camNode && !camPos) throw new Error(`${slot}: el pack no trae cámara (camera.node o camera.position)`);
  const camObj = camNode?.getCamera() ?? null;
  const hFov = cfg.camera.hFovDeg ?? (camObj?.getType() === 'perspective'
    ? (2 * Math.atan(Math.tan(camObj.getYFov() / 2) * (camObj.getAspectRatio() ?? 16 / 9)) * 180) / Math.PI : null);
  // Sin nodo: la cámara elegida en el mundo del pack, sin giro (el eje "forward" del mundo pasa a -Z)
  const cam = camNode ? M.decomposeUniform(camNode.getWorldMatrix()) : { t: camPos, q: [0, 0, 0, 1], s: 1 };
  const fix = FORWARD_FIX[cfg.camera.forward ?? '-Z'];
  if (!fix) throw new Error(`${slot}: camera.forward debe ser uno de ${Object.keys(FORWARD_FIX)}`);
  const qF = M.quatMul(cam.q, fix);
  const qInv = [-qF[0], -qF[1], -qF[2], qF[3]];
  const S = cfg.metresPerUnit;
  const rp = M.apply(M.quatToMat(qInv), cam.t);
  const N = M.compose([-S * rp[0], -S * rp[1], -S * rp[2]], qInv, S);
  const rigRoot = byName(cfg.root);
  const local = M.decomposeUniform(M.mul(N, rigRoot.getWorldMatrix()));
  rigRoot.getParentNode()?.removeChild(rigRoot);
  const scene = root.listScenes()[0];
  for (const n of scene.listChildren()) if (n !== rigRoot) disposeTree(n);
  for (const s of root.listScenes().slice(1)) s.dispose();
  scene.addChild(rigRoot);
  rigRoot.setName('fp_rig').setTranslation(local.t).setRotation(local.q).setScale([local.s, local.s, local.s]);
  for (const n of cfg.drop ?? []) disposeTree(byName(n));
  if (camObj) disposeTree(camNode); // la cámara de glTF del pack no se usa: su pose queda en packs.json
  // La cámara solo se conserva si colgaba del rig (p. ej. el hueso FPS_Camera_j_01); si no, se fue con lo demás
  let cameraNodeKept = null;
  for (let p = camNode; camNode && !camNode.isDisposed() && p; p = p.getParentNode()) if (p === rigRoot) cameraNodeKept = camNode.getName();
  console.log(`  rig: escala ${local.s.toFixed(5)}, cámara del pack en ${round(cam.t.map((x) => x * S), 4)} m (${camNode?.getName() ?? 'elegida'}, mira a ${cfg.camera.forward ?? '-Z'})`);

  // --- Clips nuevos (las pistas quietas en la pose de reposo en todos los clips se omiten) ---
  const buffer = root.listBuffers()[0];
  const sameAsRest = (key) => {
    const t = targets.get(key);
    if (t.node.isDisposed()) return true;
    const rest = restOf(t.node, t.path);
    for (const { data } of clipData.values()) {
      const { values } = data.get(key);
      for (let i = 0; i < values.length; i++) if (Math.abs(values[i] - rest[i % t.size]) > 1e-5) return false;
    }
    return true;
  };
  const live = [...targets.keys()].filter((k) => !sameAsRest(k));
  for (const a of root.listAnimations()) a.dispose();
  for (const [game, { data, duration, from }] of clipData) {
    const anim = doc.createAnimation(game);
    for (const key of live) {
      const t = targets.get(key);
      const { times, values } = data.get(key);
      const input = doc.createAccessor().setType('SCALAR').setArray(times).setBuffer(buffer);
      const output = doc.createAccessor().setType(t.size === 4 ? 'VEC4' : 'VEC3').setArray(values).setBuffer(buffer);
      const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
      anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(t.node).setTargetPath(t.path).setSampler(sampler));
    }
    console.log(`  ${game}: ${duration.toFixed(3)} s <- ${from}`);
  }
  console.log(`  pistas animadas: ${live.length} de ${targets.size}`);

  // --- Materiales y texturas ---
  if (root.listExtensionsUsed().some((e) => e.extensionName === 'KHR_materials_pbrSpecularGlossiness')) await doc.transform(metalRough());
  // Texturas sueltas del pack (FBX): color, relieve y metal/rugosidad empaquetados (G = rugosidad, B = metal)
  for (const [matName, t] of Object.entries(cfg.textures ?? {})) {
    const m = root.listMaterials().find((x) => x.getName() === matName);
    if (!m) throw new Error(`${slot}: no existe el material "${matName}"`);
    const file = (k) => src(path.join(cfg.textureDir ?? '', t[k]));
    const png = (bytes, name) => doc.createTexture(name).setImage(new Uint8Array(bytes)).setMimeType('image/png');
    if (t.baseColor) m.setBaseColorTexture(png(fs.readFileSync(file('baseColor')), `${matName}_color`)).setBaseColorFactor([1, 1, 1, 1]);
    if (t.normal) m.setNormalTexture(png(fs.readFileSync(file('normal')), `${matName}_normal`)).setNormalScale(1);
    if (t.roughness) {
      m.setMetallicRoughnessTexture(png(packMetalRough(t.metallic ? file('metallic') : null, file('roughness'), DATA_TEX), `${matName}_mr`))
        .setMetallicFactor(1).setRoughnessFactor(1);
    }
  }
  const texSize = new Map(); // textura -> [lado, ¿datos?]
  const want = (t, size, data) => { if (t) texSize.set(t, [Math.max(size, texSize.get(t)?.[0] ?? 0), data]); };
  for (const m of root.listMaterials()) {
    const o = cfg.materials?.[m.getName()] ?? {};
    if (o.metallic !== undefined) m.setMetallicFactor(o.metallic);
    if (o.roughness !== undefined) m.setRoughnessFactor(o.roughness);
    m.setEmissiveTexture(null).setEmissiveFactor([0, 0, 0]);
    if (m.getOcclusionTexture() !== m.getMetallicRoughnessTexture()) m.setOcclusionTexture(null);
    want(m.getBaseColorTexture(), o.tex ?? TEX, false);
    want(m.getNormalTexture(), Math.min(DATA_TEX, o.tex ?? DATA_TEX), true);
    want(m.getMetallicRoughnessTexture(), Math.min(DATA_TEX, o.tex ?? DATA_TEX), true);
  }
  await doc.transform(prune());
  for (const t of root.listTextures()) {
    const [size, data] = texSize.get(t) ?? [TEX, false];
    t.setImage(toJpeg(t.getImage(), size, data)).setMimeType('image/jpeg').setURI('');
  }

  // --- Geometría y animación ---
  const before = countTris(root);
  await doc.transform(prune(), dedup(), weld(), resample());
  if (before > MAX_TRIS) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: MAX_TRIS / before, error: 0.002 }));

  // --- Medidas (pose quieta, espacio del rig) ---
  const weaponNode = byName(cfg.weapon.node);
  const authorName = (meta.author ?? '').replace(/\s*\(.*\)\s*$/, '');
  const authorUrl = /\((https?:[^)]+)\)/.exec(meta.author ?? '')?.[1] ?? null;
  const credits = () => ({
    title: meta.title,
    author: authorName,
    authorUrl,
    license: (meta.license ?? '').replace(/\s*\(.*\)\s*$/, ''),
    licenseUrl: /\((https?:[^)]+)\)/.exec(meta.license ?? '')?.[1] ?? null,
    url: meta.source,
  });
  const cameraMeta = () => ({
    node: cameraNodeKept,
    position: [0, 0, 0],
    quaternion: [0, 0, 0, 1],
    hFovDeg: hFov && round(hFov, 1),
    fovDeg: hFov ? round((2 * Math.atan(Math.tan((hFov * Math.PI) / 360) * (9 / 16)) * 180) / Math.PI, 1) : null,
    note: `${cfg.camera.note ?? ''}; fovDeg = vertical a 16:9`.replace(/^; /, ''),
  });
  if (cfg.melee) {
    // Arma blanca: la hoja en el espacio del nodo del arma (y en el rig, en reposo); sin boca, miras ni escala a tamaño real
    const blade = measureBlade(root, cfg, weaponNode, slot);
    const W = weaponNode.getWorldMatrix();
    const rigOf = (p) => round(M.apply(W, p));
    const lenRig = Math.hypot(...[0, 1, 2].map((c) => M.apply(W, blade.tip)[c] - M.apply(W, blade.pommel)[c]));
    const exported = cfg.melee.export ? await exportMeleeModel(doc, cfg, blade, weaponNode, slot) : null;
    if (cfg.melee.dropMesh) for (const n of cfg.weapon.meshes ?? []) disposeTree(byName(n));
    root.getAsset().generator = 'Cocora-Strike tools/import_fp_pack.mjs';
    root.getAsset().extras = { title: meta.title, author: meta.author, license: meta.license, source: meta.source };
    await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const outFile = `${slot}.glb`;
    await io.write(path.join(OUT_DIR, outFile), doc);
    const bytes = fs.statSync(path.join(OUT_DIR, outFile)).size;
    const loc7 = (p) => round(p, 5);
    packs.slots[slot] = {
      file: outFile,
      ...credits(),
      bytes,
      triangles: Math.round(countTris(root)),
      scale: Number(local.s.toPrecision(7)),
      clips: Object.fromEntries(GAME_CLIPS.filter((g) => clipData.has(g)).map((g) => [g, round(clipData.get(g).duration, 3)])),
      camera: cameraMeta(),
      melee: {
        model: exported,
        meshes: cfg.melee.dropMesh ? [] : cfg.weapon.meshes ?? [],
        impacts: Object.fromEntries(Object.entries(cfg.clips).filter(([, s]) => s.impact !== undefined).map(([g, s]) => [g, s.impact])),
        blade: {
          node: cfg.weapon.node,
          length: round(lenRig, 3),
          local: { axis: blade.axis, edge: blade.edge, pommel: loc7(blade.pommel), grip: loc7(blade.grip), guard: loc7(blade.guard), tip: loc7(blade.tip) },
          rig: { grip: rigOf(blade.grip), guard: rigOf(blade.guard), tip: rigOf(blade.tip) },
        },
      },
      weapon: { node: cfg.weapon.node },
      parts: cfg.parts ?? {},
    };
    console.log(`  ${outFile}: ${(sourceBytes / 1048576).toFixed(1)} MB -> ${(bytes / 1048576).toFixed(2)} MB, ${Math.round(before)} -> ${Math.round(countTris(root))} tri`);
    console.log(`  hoja del pack ${lenRig.toFixed(3)} m · guarda ${rigOf(blade.guard)} · punta ${rigOf(blade.tip)}${cfg.melee.dropMesh ? ' (malla quitada)' : ''}`);
    continue;
  }
  const meas = measureWeapon(weaponGeometry(root, cfg.weapon), cfg, slot);
  const toLocal = M.invert(weaponNode.getWorldMatrix());
  // 7 cifras significativas: el espacio del hueso puede tener escala ~80 (AKM) y 4 decimales serían 8 mm
  const loc = (p) => M.apply(toLocal, p).map((x) => Number(x.toPrecision(7)));
  const weaponLocal = { muzzle: loc(meas.muzzle), rear: loc(meas.rear), front: loc(meas.front) };
  if (meas.rail) weaponLocal.rail = { from: loc(meas.rail.from), to: loc(meas.rail.to) };
  // Tamaño real: el rig entero se escala desde la cámara (el encuadre no cambia) hasta que la distancia del alza al
  // punto de mira sea la del arma de verdad ("sightRadius", m). Lo medido en el espacio del arma no cambia.
  const radius = Math.hypot(...[0, 1, 2].map((k) => meas.front[k] - meas.rear[k]));
  const k = cfg.sightRadius ? cfg.sightRadius / radius : 1;
  rigRoot.setTranslation(rigRoot.getTranslation().map((x) => x * k)).setScale(rigRoot.getScale().map((x) => x * k));
  const scaled = (p) => p.map((x) => x * k);
  for (const key of ['muzzle', 'rear', 'front']) meas[key] = scaled(meas[key]);
  if (meas.rail) meas.rail = { from: scaled(meas.rail.from), to: scaled(meas.rail.to) };
  meas.length *= k;
  console.log(`  alza a punto de mira ${radius.toFixed(4)} m${cfg.sightRadius ? ` -> ${cfg.sightRadius} m (escala x${k.toFixed(4)})` : ''}`);

  // --- Menos llamadas de dibujo (después de medir: las mallas por nombre ya no hacen falta) ---
  if (cfg.joinStatic) console.log(`  mallas fijas juntadas: ${joinStaticMeshes(doc, rigRoot)} llamadas de dibujo menos`);

  // --- Escritura ---
  root.getAsset().generator = 'Cocora-Strike tools/import_fp_pack.mjs';
  root.getAsset().extras = { title: meta.title, author: meta.author, license: meta.license, source: meta.source };
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outFile = `${slot}.glb`;
  await io.write(path.join(OUT_DIR, outFile), doc);
  const bytes = fs.statSync(path.join(OUT_DIR, outFile)).size;

  for (const p of Object.values(cfg.parts)) if (p) byName(p);
  packs.slots[slot] = {
    file: outFile,
    ...credits(),
    bytes,
    triangles: Math.round(countTris(root)),
    scale: Number((local.s * k).toPrecision(7)),
    clips: Object.fromEntries(GAME_CLIPS.filter((g) => clipData.has(g)).map((g) => [g, round(clipData.get(g).duration, 3)])),
    camera: cameraMeta(),
    muzzle: round(meas.muzzle),
    sight: { rear: round(meas.rear), front: round(meas.front) },
    rail: meas.rail && { from: round(meas.rail.from), to: round(meas.rail.to) },
    weapon: {
      node: cfg.weapon.node,
      forward: round(meas.forward),
      up: round(meas.up),
      length: round(meas.length, 3),
      local: weaponLocal,
    },
    parts: cfg.parts,
  };
  console.log(`  ${outFile}: ${(sourceBytes / 1048576).toFixed(1)} MB -> ${(bytes / 1048576).toFixed(2)} MB, ${Math.round(before)} -> ${Math.round(countTris(root))} tri`);
  console.log(`  arma ${meas.length.toFixed(3)} m · boca ${round(meas.muzzle)} · alza ${round(meas.rear)} · punto de mira ${round(meas.front)}`);
}

if (!INFO) {
  const ordered = { space: packs.space, notes: packs.notes, arms: packs.arms, slots: Object.fromEntries(Object.keys(packs.slots).sort().map((k) => [k, packs.slots[k]])) };
  fs.writeFileSync(PACKS_JSON, `${pretty(ordered)}\n`);
  console.log(`\n${path.relative(REPO, PACKS_JSON)} escrito`);
}
