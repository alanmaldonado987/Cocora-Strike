// tools/build_fp_outfits.mjs
// Ropa de cada personaje en los brazos de primera persona (client/js/player/fpArmsOutfit.js). Dos partes:
//
// 1. masks: máscara de zonas de cada material de brazos de los packs (client/assets/models/fp/<pack>.glb), una vez:
//    PNG RGB de 256 px en el espacio UV del atlas del pack, en client/assets/models/fp/outfit/:
//      R = manga (texels de brazo, codo y antebrazo),
//      G = guante (texels de muñeca, palma y dedos que NO son de color piel),
//      piel = 1 - R - G (texels de la mano de color piel: dedos al aire de los guantes sin dedos, la mano del M4),
//      B = raíz de la luz media local (lineal) del color original en su zona de color (piel / no piel), para que el
//          shader saque el detalle (arrugas, costuras, nudillos) como luz del texel / luz media y lo aplique al color
//          nuevo.
//    Cómo se hace: cada triángulo de la malla con piel se rasteriza en el espacio UV con el peso de sus vértices en huesos
//    de mano (fpOutfitMask.boneClass: muñeca, palma y dedos; el resto del brazo es manga) interpolado; la piel se
//    separa por color (fpOutfitMask.skinScore) solo dentro de la mano: en el antebrazo todo es manga (los packs con el
//    antebrazo al aire o la manga remangada quedan con la manga del personaje; si el personaje va en camiseta, el
//    shader pone ahí su piel). Los texels sin malla se rellenan con los vecinos (relleno de 8 px). Las máscaras
//    iguales (mismo atlas y misma malla: subfusil, revólver y arms.glb) se escriben una vez.
//    Además manifest.json: por material, la máscara, la densidad de UV por metro de la manga (para que el patrón de la
//    tela tenga el mismo tamaño en todos los packs) y si el material es un guante entero (Glove_D del M4).
//
// 2. characters: por personaje (client/assets/models/characters/*.glb), los texels de su antebrazo, brazo y mano
//    (mismo rasterizado con los huesos LeftForeArm, LeftArm, LeftHand...), con su color mediano, cuánto es piel y la
//    muestra de tela (el mayor cuadrado de manga sin piel en el atlas, client/assets/models/fp/outfit/<id>.jpg de
//    128 px, se repite en espejo) con los metros de tela que cubre. Imprime la tabla; los valores elegidos (con las
//    correcciones a ojo anotadas) están en OUTFITS de fpArmsOutfit.js. CROP fuerza el recorte de un personaje.
//
// Uso: node tools/build_fp_outfits.mjs [masks] [characters] [--debug <carpeta>]
//   sin partes = las dos; --debug escribe las máscaras a color y las zonas de cada personaje sobre su atlas.

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { boneClass, wristDistance, WRIST_RANGE_M, skinScore, rasterizeUV, dilate, localMean, largestSquare, srgbToLinear, luminance, medianColor, toHex } from './lib/fpOutfitMask.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const FP_DIR = path.join(REPO, 'client/assets/models/fp');
const CHAR_DIR = path.join(REPO, 'client/assets/models/characters');
const OUT_DIR = path.join(FP_DIR, 'outfit');

/** Materiales de brazos de cada pack (los de PACK_VIEW.arms en fpPackRig.js y el de arms.glb). glove = guante entero; skinOnly = textura solo de piel (la mano del M4, con su guante aparte). */
const PACK_MATERIALS = [
  { pack: 'arms', material: 'arms' },
  { pack: 'assault_rifle', material: 'Hand_D', skinOnly: true },
  { pack: 'assault_rifle', material: 'Glove_D', glove: true },
  { pack: 'fists', material: 'arms' },
  { pack: 'fists_combate', material: 'arms' },
  { pack: 'pistol', material: 'arms' },
  { pack: 'revolver', material: 'arms' },
  { pack: 'rifle', material: 'Arms' },
  { pack: 'shotgun', material: 'arms' },
  { pack: 'smg', material: 'arms' },
  { pack: 'sniper', material: 'arms' }
];

/** Personaje de shared/loadout.js -> modelo (como soldierAvatar.js: SOLDIER_VARIANT_FILES / CHARACTER_VARIANT_INDEX). */
const CHARACTER_FILES = {
  base: 'soldier.glb',
  selva: 'soldier_selva.glb',
  oficial: 'soldier_oficial.glb',
  montana: 'soldier_montana.glb',
  paisa: 'character_paisa.glb',
  guerrillero: 'character_guerrillero.glb',
  Abelardo: 'character_alan.glb',
  Petro: 'character_daniel.glb',
  Uribe: 'character_luis.glb',
  garra: 'character_garra.glb',
  bollo: 'character_bollo.glb'
};
/**
 * Recorte de la muestra forzado (px del atlas de 1024: x, y, lado) cuando el automático cae en una mala isla:
 *  - base: el cuadrado automático (73 px) alcanza una costura en diagonal; 58 px de la misma esquina, sin ella.
 *  - paisa: la ruana crema le cae por el brazo y el cuadrado automático cae en ella; la manga es la camisa verde
 *    petróleo de debajo (isla del antebrazo).
 */
const CROP = { base: { x: 448, y: 415, size: 58 }, paisa: { x: 918, y: 356, size: 38 } };

const MASK_SIZE = 256;
const SWATCH_SIZE = 128;
/** Radio (px del atlas) de la luz media local: más grande que una arruga, más chico que una isla. */
const MEAN_RADIUS = 12;
const PAD = 8;

const args = process.argv.slice(2);
const debugAt = args.indexOf('--debug');
const DEBUG = debugAt >= 0 ? args[debugAt + 1] : null;
const parts = args.filter((a, i) => !a.startsWith('--') && (debugAt < 0 || i !== debugAt + 1));
const doMasks = !parts.length || parts.includes('masks');
const doChars = !parts.length || parts.includes('characters');
if (DEBUG) fs.mkdirSync(DEBUG, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

/** Imagen RGB cruda de una textura de gltf-transform. */
async function decode(texture) {
  const { data, info } = await sharp(Buffer.from(texture.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, W: info.width, H: info.height };
}

/** Lado de un hueso ('L' / 'R') por su nombre o el de un antecesor; null si no tiene (raíz, cámara). */
function sideOf(joint) {
  for (let n = joint; n; n = n.getParentNode()) {
    const m = /^(L|Left)(_|[A-Z])|^(R|Right)(_|[A-Z])/.exec(n.getName());
    if (m) return m[1] ? 'L' : 'R';
  }
  return null;
}

/**
 * Muñeca de cada lado de un esqueleto: el hueso de mano cuyo padre no es de mano, con el eje hacia el codo (su padre) y
 * hacia los nudillos (centro de sus hijos sin el pulgar).
 */
function wristFrames(joints) {
  const frames = {};
  for (const j of joints) {
    const parent = j.getParentNode();
    if (boneClass(j.getName()) !== 'hand' || !parent || boneClass(parent.getName()) === 'hand') continue;
    const side = sideOf(j);
    if (!side || frames[side]) continue;
    const w = new THREE.Vector3().fromArray(j.getWorldTranslation());
    const arm = new THREE.Vector3().fromArray(parent.getWorldTranslation()).sub(w).normalize();
    const kids = j.listChildren().filter((c) => !/thumb/i.test(c.getName()));
    const c = new THREE.Vector3();
    for (const k of kids) c.add(new THREE.Vector3().fromArray(k.getWorldTranslation()));
    const hand = kids.length ? c.divideScalar(kids.length).sub(w).normalize() : arm.clone().negate();
    frames[side] = { wrist: w.toArray(), armDir: arm.toArray(), handDir: hand.toArray() };
  }
  return frames;
}

/**
 * Primitivas con piel de un material: UV, índices, peso por clase de hueso por vértice, posición en la pose de enlace
 * (m, mundo del GLB) y, con la clase 'hand', la distancia a la muñeca de su lado (fpOutfitMask.wristDistance).
 */
function skinnedPrims(doc, materialName, classes) {
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    const skin = node.getSkin();
    if (!mesh || !skin) continue;
    const joints = skin.listJoints();
    const ibm = skin.getInverseBindMatrices()?.getArray();
    const frames = classes.hand ? wristFrames(joints) : {};
    const sides = joints.map(sideOf);
    const jointMats = joints.map((j, k) => {
      const w = new THREE.Matrix4().fromArray(j.getWorldMatrix());
      return ibm ? w.multiply(new THREE.Matrix4().fromArray(ibm, k * 16)) : w;
    });
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== materialName) continue;
      const pos = prim.getAttribute('POSITION');
      const uvA = prim.getAttribute('TEXCOORD_0');
      const J = prim.getAttribute('JOINTS_0');
      const Wt = prim.getAttribute('WEIGHTS_0');
      const n = pos.getCount();
      const uv = new Float32Array(n * 2);
      const weights = Object.fromEntries(Object.keys(classes).map((k) => [k, new Float32Array(n)]));
      const world = new Float32Array(n * 3);
      const dist = new Float32Array(n);
      const p = [0, 0, 0], q = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
      const v = new THREE.Vector3(), acc = new THREE.Vector3(), tmp = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        uvA.getElement(i, q);
        uv[i * 2] = q[0];
        uv[i * 2 + 1] = q[1];
        J.getElement(i, j);
        Wt.getElement(i, w);
        const sum = w[0] + w[1] + w[2] + w[3] || 1;
        pos.getElement(i, p);
        v.fromArray(p);
        acc.set(0, 0, 0);
        let left = 0, right = 0;
        for (let k = 0; k < 4; k++) {
          if (!w[k]) continue;
          const name = joints[j[k]].getName();
          if (sides[j[k]] === 'L') left += w[k];
          else if (sides[j[k]] === 'R') right += w[k];
          for (const [cls, test] of Object.entries(classes)) if (test(name)) weights[cls][i] += w[k] / sum;
          acc.addScaledVector(tmp.copy(v).applyMatrix4(jointMats[j[k]]), w[k] / sum);
        }
        world[i * 3] = acc.x;
        world[i * 3 + 1] = acc.y;
        world[i * 3 + 2] = acc.z;
        const f = frames[left >= right ? 'L' : 'R'] || frames.L || frames.R;
        if (f) dist[i] = wristDistance(acc.toArray(), f.wrist, f.armDir, f.handDir, weights.hand[i]);
      }
      const idx = prim.getIndices() ? Array.from(prim.getIndices().getArray()) : Array.from({ length: n }, (_, i) => i);
      out.push({ uv, idx, weights, world, dist, n });
    }
  }
  return out;
}

/** Área UV y área en metros de los triángulos que cumplen `keep(ia, ib, ic)`: densidad de UV por metro. */
function uvDensity(prims, keep) {
  let uvA = 0, wA = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const pr of prims) {
    for (let t = 0; t + 2 < pr.idx.length; t += 3) {
      const [ia, ib, ic] = [pr.idx[t], pr.idx[t + 1], pr.idx[t + 2]];
      if (!keep(pr, ia, ib, ic)) continue;
      const u = pr.uv;
      uvA += Math.abs((u[ib * 2] - u[ia * 2]) * (u[ic * 2 + 1] - u[ia * 2 + 1]) - (u[ic * 2] - u[ia * 2]) * (u[ib * 2 + 1] - u[ia * 2 + 1])) / 2;
      a.fromArray(pr.world, ia * 3);
      b.fromArray(pr.world, ib * 3);
      c.fromArray(pr.world, ic * 3);
      wA += b.sub(a).cross(c.sub(a)).length() / 2;
    }
  }
  return wA > 0 ? Math.sqrt(uvA / wA) : 0;
}

const smooth = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------------------------------------------
// 1. Máscaras de los packs
// ---------------------------------------------------------------------------------------------------------------
async function buildMasks() {
  const manifest = {
    notas: 'tools/build_fp_outfits.mjs masks. R = 0.5 + distancia a la muñeca (m) / 0.4 (positiva hacia el codo), G = el color original no es piel (guante o tela), B = raíz de la luz media local lineal del color original. density = UV por metro en el antebrazo.',
    materials: {}
  };
  const written = new Map(); // hash -> archivo
  const isHand = (name) => boneClass(name) === 'hand';
  for (const spec of PACK_MATERIALS) {
    const doc = await io.read(path.join(FP_DIR, `${spec.pack}.glb`));
    const mat = doc.getRoot().listMaterials().find((m) => m.getName() === spec.material);
    if (!mat) throw new Error(`${spec.pack}.glb sin material ${spec.material}`);
    const tex = await decode(mat.getBaseColorTexture());
    const { W, H, data } = tex;
    const factor = mat.getBaseColorFactor();
    const prims = skinnedPrims(doc, spec.material, { hand: isHand });
    if (!prims.length) throw new Error(`${spec.pack}/${spec.material}: sin malla con piel`);
    const dist = new Float32Array(W * H);
    const cover = new Uint8Array(W * H);
    for (const pr of prims) rasterizeUV(W, H, pr.uv, pr.idx, pr.dist, dist, cover);
    // Piel por color (con el factor de color del material: el M4 trae 0.49) y luz lineal de cada texel
    const skin = new Float32Array(W * H);
    const lum = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const r = data[i * 3] * factor[0], g = data[i * 3 + 1] * factor[1], b = data[i * 3 + 2] * factor[2];
      // La piel de los packs es clara: el cuero café de los guantes del francotirador (72, 54, 34 a 92, 70, 46) tiene
      // tono de piel pero es oscuro
      skin[i] = skinScore(r, g, b) * smooth(100, 130, Math.max(r, g, b));
      lum[i] = luminance(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
    }
    // Piel suavizada (3x3) para que el ruido del JPEG no deje motas
    const skinS = localMean(W, H, skin, new Float32Array(W * H).fill(1), 1);
    const cloth = new Float32Array(W * H);
    const isSkin = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      if (!cover[i]) continue;
      // skinOnly: la textura es solo piel (la mano del M4: su guante es otro material; las uñas no son guante)
      const s = spec.glove ? 0 : spec.skinOnly ? 1 : smooth(0.35, 0.65, skinS[i]);
      cloth[i] = 1 - s;
      isSkin[i] = s;
    }
    // Luz media local por zona de color original (piel / no piel)
    const meanSkin = localMean(W, H, lum, isSkin, MEAN_RADIUS);
    const meanCloth = localMean(W, H, lum, cloth, MEAN_RADIUS);
    const mean = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) mean[i] = cover[i] ? Math.sqrt(isSkin[i] > 0.5 ? meanSkin[i] : meanCloth[i]) : 0;
    const covered = cover.slice();
    dilate(W, H, [dist, cloth, mean], cover, PAD);
    const rgb = Buffer.alloc(W * H * 3);
    for (let i = 0; i < W * H; i++) {
      rgb[i * 3] = Math.round(255 * Math.max(0, Math.min(1, 0.5 + dist[i] / WRIST_RANGE_M)));
      rgb[i * 3 + 1] = Math.round(255 * cloth[i]);
      rgb[i * 3 + 2] = Math.round(255 * Math.min(1, mean[i]));
    }
    const png = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).resize(MASK_SIZE, MASK_SIZE, { kernel: 'linear' }).png({ compressionLevel: 9 }).toBuffer();
    const hash = crypto.createHash('sha1').update(png).digest('hex').slice(0, 10);
    let file = written.get(hash);
    if (!file) {
      file = `${spec.pack}_${spec.material}.png`.toLowerCase();
      fs.writeFileSync(path.join(OUT_DIR, file), png);
      written.set(hash, file);
    }
    // Sin antebrazo (el guante del M4), la de toda la malla
    const density = uvDensity(prims, (pr, a, b, c) => Math.min(pr.dist[a], pr.dist[b], pr.dist[c]) > 0.02) || uvDensity(prims, () => true);
    // Para el informe: cuánto de lo cubierto es mano (d < 0), cuánto antebrazo hasta 25 cm y cuánto piel en la mano
    let nC = 0, nHand = 0, nFore = 0, nHandSkin = 0, dMax = -1;
    for (let i = 0; i < W * H; i++) {
      if (!covered[i]) continue;
      nC++;
      if (dist[i] < 0) { nHand++; nHandSkin += isSkin[i]; } else if (dist[i] < 0.25) nFore++;
      dMax = Math.max(dMax, dist[i]);
    }
    manifest.materials[`${spec.pack}/${spec.material}`] = { mask: file, density: Number(density.toFixed(3)), ...(spec.glove ? { glove: true } : {}) };
    console.log(`${spec.pack}/${spec.material}: ${file} mano ${(100 * nHand / nC).toFixed(0)}% (piel ${(100 * nHandSkin / Math.max(1, nHand)).toFixed(0)}%) antebrazo ${(100 * nFore / nC).toFixed(0)}% d máx ${dMax.toFixed(2)} m densidad ${density.toFixed(2)} UV/m`);
    if (DEBUG) {
      // Mano (d < 0) roja si es tela/guante, amarilla si es piel; antebrazo en franjas de 2 cm (azul / cian); sobre la luz original
      const dbg = Buffer.alloc(W * H * 3);
      for (let i = 0; i < W * H; i++) {
        const l = 0.35 + 0.65 * Math.min(1, Math.sqrt(lum[i]) * 1.6);
        let c;
        if (!covered[i]) c = [0, 0, 0];
        else if (dist[i] < 0) c = cloth[i] > 0.5 ? [1, 0.15, 0.1] : [1, 0.9, 0.2];
        else c = Math.floor(dist[i] / 0.02) % 2 ? [0.1, 0.3, 1] : [0.1, 0.9, 1];
        for (let k = 0; k < 3; k++) dbg[i * 3 + k] = Math.round(255 * l * c[k]);
      }
      await sharp(dbg, { raw: { width: W, height: H, channels: 3 } }).resize(512, 512).png().toFile(path.join(DEBUG, `mask_${spec.pack}_${spec.material}.png`));
    }
  }
  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Personajes
// ---------------------------------------------------------------------------------------------------------------
async function buildCharacters() {
  const classes = {
    forearm: (n) => /ForeArm/.test(n),
    upper: (n) => /^(Left|Right)Arm$/.test(n),
    hand: (n) => /^(Left|Right)Hand/.test(n),
    head: (n) => /^(Head|neck|head)/.test(n)
  };
  const rows = [];
  for (const [id, file] of Object.entries(CHARACTER_FILES)) {
    const doc = await io.read(path.join(CHAR_DIR, file));
    const mat = doc.getRoot().listMaterials().find((m) => m.getBaseColorTexture());
    const tex = await decode(mat.getBaseColorTexture());
    const { W, H, data } = tex;
    const prims = skinnedPrims(doc, mat.getName(), classes);
    // Altura del cuerpo en la pose de enlace -> metros del juego (1.8 m, SOLDIER_HEIGHT_M)
    let minY = Infinity, maxY = -Infinity;
    for (const pr of prims) for (let i = 0; i < pr.n; i++) { minY = Math.min(minY, pr.world[i * 3 + 1]); maxY = Math.max(maxY, pr.world[i * 3 + 1]); }
    const toM = 1.8 / Math.max(1e-6, maxY - minY);
    const maps = {};
    for (const cls of Object.keys(classes)) {
      const v = new Float32Array(W * H);
      const cov = new Uint8Array(W * H);
      for (const pr of prims) rasterizeUV(W, H, pr.uv, pr.idx, pr.weights[cls], v, cov);
      maps[cls] = v;
    }
    const pix = (i) => [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
    const take = (pred) => {
      const out = [];
      for (let i = 0; i < W * H; i++) if (pred(i)) out.push(pix(i));
      return out;
    };
    const fore = take((i) => maps.forearm[i] > 0.6);
    const handPx = take((i) => maps.hand[i] > 0.6);
    const skinPx = take((i) => (maps.hand[i] > 0.6 || maps.head[i] > 0.6 || maps.forearm[i] > 0.6) && skinScore(...pix(i)) > 0.6);
    const skinFrac = (list) => list.filter((c) => skinScore(...c) > 0.5).length / Math.max(1, list.length);
    const foreCloth = fore.filter((c) => skinScore(...c) < 0.3);
    const handCloth = handPx.filter((c) => skinScore(...c) < 0.3);
    // Muestra: el mayor cuadrado de manga (antebrazo o brazo) sin piel, un poco adentro de la isla
    const ok = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) ok[i] = (maps.forearm[i] > 0.5 || maps.upper[i] > 0.5) && skinScore(...pix(i)) < 0.3 ? 1 : 0;
    const okS = localMean(W, H, Float32Array.from(ok), new Float32Array(W * H).fill(1), 2);
    for (let i = 0; i < W * H; i++) ok[i] = okS[i] > 0.999 ? 1 : 0;
    let sq = largestSquare(W, H, ok);
    if (CROP[id]) sq = CROP[id];
    // Densidad UV por metro de la manga del personaje (en metros del juego)
    const density = uvDensity(prims, (pr, a, b, c) => pr.weights.forearm[a] + pr.weights.forearm[b] + pr.weights.forearm[c] > 1.5) / toM;
    const metres = sq.size ? sq.size / W / density : 0;
    if (sq.size) {
      await sharp(Buffer.from(data), { raw: { width: W, height: H, channels: 3 } })
        .extract({ left: sq.x, top: sq.y, width: sq.size, height: sq.size })
        .resize(SWATCH_SIZE, SWATCH_SIZE, { kernel: 'lanczos3' })
        .jpeg({ quality: 88, chromaSubsampling: '4:4:4' })
        .toFile(path.join(OUT_DIR, `${id}.jpg`));
    }
    const row = {
      id,
      file,
      forearm: toHex(medianColor(foreCloth.length ? foreCloth : fore)),
      forearmSkin: Number(skinFrac(fore).toFixed(2)),
      hand: toHex(medianColor(handCloth.length > handPx.length * 0.3 ? handCloth : handPx)),
      handSkin: Number(skinFrac(handPx).toFixed(2)),
      skin: toHex(medianColor(skinPx)),
      swatch: sq,
      swatchMetres: Number(metres.toFixed(3))
    };
    rows.push(row);
    console.log(JSON.stringify(row));
    if (DEBUG) {
      const dbg = Buffer.from(data);
      for (let i = 0; i < W * H; i++) {
        if (maps.forearm[i] > 0.5) { dbg[i * 3 + 2] = 255; }
        else if (maps.upper[i] > 0.5) { dbg[i * 3 + 1] = 255; }
        else if (maps.hand[i] > 0.5) { dbg[i * 3] = 255; }
      }
      // Recuadro de la muestra
      for (let k = 0; k < sq.size; k++) {
        for (const [x, y] of [[sq.x + k, sq.y], [sq.x + k, sq.y + sq.size - 1], [sq.x, sq.y + k], [sq.x + sq.size - 1, sq.y + k]]) {
          const i = y * W + x;
          dbg[i * 3] = 255; dbg[i * 3 + 1] = 0; dbg[i * 3 + 2] = 255;
        }
      }
      await sharp(dbg, { raw: { width: W, height: H, channels: 3 } }).png().toFile(path.join(DEBUG, `char_${id}.png`));
    }
  }
  return rows;
}

if (doMasks) await buildMasks();
if (doChars) await buildCharacters();
