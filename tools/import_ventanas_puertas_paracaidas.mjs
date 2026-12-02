// tools/import_ventanas_puertas_paracaidas.mjs
// Escanea, simplifica, normaliza y empaqueta los 20 modelos de "Modelos 3D/Elementos 3D/{Ventanas,Puertas,Paracaidas}/"
// hacia client/assets/models/{windows,doors,parachutes}/ para carga 100 % local en LAN manteniendo 30+ FPS:
// - 11 ventanas: caja unitaria exacta [-0.5..0.5]^3 + atlas compartido 1024x1024 (1 draw call por celda en WindowBatcher).
// - 6 puertas: pivote exacto en bisagra lateral X=[0..1], base Y=[0..1], grosor Z=[-0.5..0.5] + atlas compartido 1024x1024.
// - 3 paracaídas: punto inferior de arnés/bandas en (0, 0, 0) (minY = 0, XZ centrado), envergadura real 3.40 m.
// Uso: node tools/import_ventanas_puertas_paracaidas.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, normals, meshopt, flatten, join } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_ROOT = path.join(ROOT, 'Modelos 3D', 'Elementos 3D');
const OUT_ROOT = path.join(ROOT, 'client', 'assets', 'models');

const WINDOWS_CATALOG = [
  { id: 'win_arched_stone', match: 'Arched_Stone_Window', tris: 420 },
  { id: 'win_arched_mirror', match: 'Arched_Window_Mirror', tris: 460 },
  { id: 'win_blue_shutter', match: 'Blue_Shuttered_Cottage_Window', tris: 460 },
  { id: 'win_double_casement', match: 'Double_door_cabinet', tris: 380, proceduralTile: 'cedar_wood' },
  { id: 'win_open_shutter', match: 'Open_Shutter_Window', tris: 440 },
  { id: 'win_timber_shutter', match: 'Twin_Timber_Shutters', tris: 440 },
  { id: 'win_white_frame', match: 'White_Window_Frame', tris: 380, proceduralTile: 'colonial_cream' },
  { id: 'win_colonial_grid', match: 'Window_Design_Blueprint', tris: 420 },
  { id: 'win_curtains', match: 'Window_with_Curtains', tris: 480 },
  { id: 'win_warehouse', match: 'warehouse_window_mv', tris: 420 },
  { id: 'win_classic', match: 'window_20260112', tris: 320 }
];

const DOORS_CATALOG = [
  { id: 'door_arched_brick', match: 'Arched_Brick_Entryway', tris: 520 },
  { id: 'door_wrought_iron', match: 'Double_Arched_Wrought_Iron_Gate', tris: 520, rotateX90Pos: true, proceduralTile: 'wrought_iron' },
  { id: 'door_floral_balcony', match: 'Floral_Balcony_Door', tris: 560 },
  { id: 'door_wood_panel', match: 'Modern_Wood_Door', tris: 480 },
  { id: 'door_ornate_colonial', match: 'Ornate_Wooden_Doorway', tris: 560 },
  { id: 'door_rustic_iron', match: 'Rustbound_Threshold', tris: 440 }
];

const PARACHUTES_CATALOG = [
  { id: 'parachute_military', match: 'Paraquedas_Estilo_Militar', tris: 1650, span: 3.4 },
  { id: 'parachute_tactical', match: '20260612_texture.glb', tris: 1650, span: 3.45 },
  { id: 'parachute_airdrop', match: 'rust_airdrop_parachute', tris: 1650, span: 3.45 }
];

function countTris(doc) {
  let tris = 0;
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const idx = p.getIndices();
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      tris += (idx ? idx.getCount() : pos.getCount()) / 3;
    }
  }
  return Math.round(tris);
}

async function findMatchingGlb(subDir, subStr) {
  const dir = path.join(SRC_ROOT, subDir);
  const files = await fs.readdir(dir);
  const found = files.find((f) => f.endsWith('.glb') && f.includes(subStr));
  if (!found) throw new Error(`No se halló GLB con "${subStr}" en ${dir}`);
  return path.join(dir, found);
}

function resetNodeTransforms(doc) {
  for (const node of doc.getRoot().listNodes()) {
    node.setTranslation([0, 0, 0]);
    node.setRotation([0, 0, 0, 1]);
    node.setScale([1, 1, 1]);
  }
}

function extractFirstImageBytes(doc) {
  for (const tex of doc.getRoot().listTextures()) {
    const raw = tex.getImage();
    if (raw && raw.byteLength > 0) return Buffer.from(raw);
  }
  return null;
}

function clearAllMaterialsToCleanBase(doc) {
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setBaseColorTexture(null);
    mat.setMetallicRoughnessTexture(null);
    mat.setNormalTexture(null);
    mat.setOcclusionTexture(null);
    mat.setEmissiveTexture(null);
    mat.setBaseColorFactor([1, 1, 1, 1]);
    mat.setMetallicFactor(0.05);
    mat.setRoughnessFactor(0.82);
  }
  if (doc.getRoot().listMaterials().length === 0) {
    const baseMat = doc
      .createMaterial('cocora_opening_mat')
      .setBaseColorFactor([1, 1, 1, 1])
      .setMetallicFactor(0.05)
      .setRoughnessFactor(0.82);
    for (const m of doc.getRoot().listMeshes()) {
      for (const p of m.listPrimitives()) {
        if (!p.getMaterial()) p.setMaterial(baseMat);
      }
    }
  }
  for (const tex of doc.getRoot().listTextures()) {
    tex.dispose();
  }
}

async function simplifyDocument(doc, targetTris) {
  // Eliminar normales previas antes de weld() para soldar costuras de caras duras (se recalculan suaves al final)
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const nrm = p.getAttribute('NORMAL');
      if (nrm) {
        p.setAttribute('NORMAL', null);
        nrm.dispose();
      }
      const tan = p.getAttribute('TANGENT');
      if (tan) {
        p.setAttribute('TANGENT', null);
        tan.dispose();
      }
    }
  }
  await doc.transform(flatten(), join(), dedup(), prune(), weld());
  let cur = countTris(doc);
  if (targetTris && cur > targetTris) {
    await doc.transform(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: targetTris / cur,
        error: 1.0,
        lockBorder: false
      })
    );
    cur = countTris(doc);
    // Respaldo sloppy de meshoptimizer para rejas/cuerdas con muchos subcomponentes desconectados
    if (cur > targetTris * 1.35) {
      for (const m of doc.getRoot().listMeshes()) {
        for (const p of m.listPrimitives()) {
          const idxAcc = p.getIndices();
          const posAcc = p.getAttribute('POSITION');
          if (!idxAcc || !posAcc) continue;
          const srcIdx = idxAcc.getArray();
          const srcPos = posAcc.getArray();
          if (!(srcPos instanceof Float32Array) || srcIdx.length / 3 <= targetTris) continue;
          const idx32 = srcIdx instanceof Uint32Array ? srcIdx : new Uint32Array(srcIdx);
          const primShare = Math.min(
            idx32.length,
            Math.max(60, Math.round((targetTris * (idx32.length / 3)) / cur)) * 3
          );
          const [sloppyIdx] = MeshoptSimplifier.simplifySloppy(idx32, srcPos, 3, null, primShare, 1.0);
          if (sloppyIdx && sloppyIdx.length >= 12) {
            idxAcc.setArray(sloppyIdx);
          }
        }
      }
      await doc.transform(prune(), weld());
    }
  }
}

/**
 * Rota vértices +90° en X: (x, y, z) -> (x, -z, y) para enderezar mallas acostadas en XZ donde minZ es el arco superior.
 */
function rotatePositionsX90Pos(doc) {
  const v = [0, 0, 0];
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        pos.setElement(i, [v[0], -v[2], v[1]]);
      }
    }
  }
}

/**
 * Normaliza geometría según modo:
 * - 'unitCenter': X=[-0.5..0.5], Y=[-0.5..0.5], Z=[-0.5..0.5] (ventanas: encaje exacto Box3 al escalar por w, h, d).
 * - 'unitHinge':  X=[0..1], Y=[0..1], Z=[-0.5..0.5] (puertas: bisagra exacta en X=0, base en Y=0).
 * - 'parachute':  XZ centrado, minY=0 (punto de unión con arnés/manos), envergadura horizontal = span.
 */
function normalizeGeometryMode(doc, mode, span = 1) {
  resetNodeTransforms(doc);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const v = [0, 0, 0];

  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        for (let c = 0; c < 3; c++) {
          if (v[c] < min[c]) min[c] = v[c];
          if (v[c] > max[c]) max[c] = v[c];
        }
      }
    }
  }

  const dx = Math.max(1e-5, max[0] - min[0]);
  const dy = Math.max(1e-5, max[1] - min[1]);
  const dz = Math.max(1e-5, max[2] - min[2]);

  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        if (mode === 'unitCenter') {
          pos.setElement(i, [
            (v[0] - min[0]) / dx - 0.5,
            (v[1] - min[1]) / dy - 0.5,
            (v[2] - min[2]) / dz - 0.5
          ]);
        } else if (mode === 'unitHinge') {
          pos.setElement(i, [
            (v[0] - min[0]) / dx,
            (v[1] - min[1]) / dy,
            (v[2] - min[2]) / dz - 0.5
          ]);
        } else if (mode === 'parachute') {
          const horiz = Math.max(dx, dz, 1e-5);
          const s = span / horiz;
          const cx = (min[0] + max[0]) * 0.5;
          const cz = (min[2] + max[2]) * 0.5;
          pos.setElement(i, [(v[0] - cx) * s, (v[1] - min[1]) * s, (v[2] - cz) * s]);
        }
      }
    }
  }

  if (mode === 'parachute') {
    const s = span / Math.max(dx, dz, 1e-5);
    return [Number((dx * s).toFixed(3)), Number((dy * s).toFixed(3)), Number((dz * s).toFixed(3))];
  }
  return mode === 'unitHinge' ? [1, 1, 1] : [1, 1, 1];
}

/**
 * Remapea TEXCOORD_0 al sub-rectángulo correspondiente del atlas compartido (con margen interior anti-sangrado de mipmap).
 */
function remapUvsToAtlasTile(doc, col, row, cols, rows, atlasW, atlasH, padPx) {
  const tileW = Math.floor(atlasW / cols);
  const tileH = Math.floor(atlasH / rows);
  const u0 = (col * tileW + padPx) / atlasW;
  const v0 = (row * tileH + padPx) / atlasH;
  const uSpan = (tileW - padPx * 2) / atlasW;
  const vSpan = (tileH - padPx * 2) / atlasH;
  const uv2 = [0, 0];
  const p3 = [0, 0, 0];

  for (const m of doc.getRoot().listMeshes()) {
    for (const pr of m.listPrimitives()) {
      const pos = pr.getAttribute('POSITION');
      if (!pos) continue;
      let uv = pr.getAttribute('TEXCOORD_0');
      if (!uv) {
        const arr = new Float32Array(pos.getCount() * 2);
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, p3);
          const uRaw = Math.min(1, Math.max(0, p3[0] + 0.5));
          const vRaw = Math.min(1, Math.max(0, 0.5 - p3[1]));
          arr[i * 2] = u0 + uRaw * uSpan;
          arr[i * 2 + 1] = v0 + vRaw * vSpan;
        }
        uv = doc.createAccessor('TEXCOORD_0').setType('VEC2').setArray(arr);
        pr.setAttribute('TEXCOORD_0', uv);
      } else {
        for (let i = 0; i < uv.getCount(); i++) {
          uv.getElement(i, uv2);
          const uClamped = Math.min(1, Math.max(0, uv2[0]));
          const vClamped = Math.min(1, Math.max(0, uv2[1]));
          uv.setElement(i, [u0 + uClamped * uSpan, v0 + vClamped * vSpan]);
        }
      }
    }
  }
}

/**
 * Construye un atlas JPEG con Pillow a partir de celdas crudas o procedurales, replicando bordes (`padPx`) contra sangrado mipmap.
 */
function buildAtlasJpeg(tiles, cols, rows, atlasW, atlasH, padPx, outFile) {
  const payload = tiles.map((t) => ({
    col: t.col,
    row: t.row,
    procedural: t.procedural || null,
    b64: t.imageBytes ? t.imageBytes.toString('base64') : null
  }));

  const py = `
import base64, io, json, sys
from PIL import Image, ImageDraw
Image.init()

cfg = json.loads(sys.stdin.read())
cols, rows = cfg["cols"], cfg["rows"]
W, H, pad = cfg["W"], cfg["H"], cfg["pad"]
tw, th = W // cols, H // rows
iw, ih = tw - 2 * pad, th - 2 * pad

atlas = Image.new("RGB", (W, H), (122, 92, 64))

def make_procedural(kind, w, h):
    im = Image.new("RGB", (w, h), (140, 90, 50))
    dr = ImageDraw.Draw(im)
    if kind == "cedar_wood":
        for y in range(h):
            v = int(118 + 18 * ((y * 7) % 13) / 13)
            dr.line([(0, y), (w, y)], fill=(v, int(v * 0.58), int(v * 0.31)))
        dr.rectangle([4, 4, w - 5, h - 5], outline=(82, 46, 22), width=6)
    elif kind == "colonial_cream":
        im.paste((242, 236, 222), [0, 0, w, h])
        dr.rectangle([6, 6, w - 7, h - 7], outline=(42, 108, 130), width=10)
        dr.line([(w // 2, 6), (w // 2, h - 7)], fill=(42, 108, 130), width=6)
        dr.line([(6, h // 2), (w - 7, h // 2)], fill=(42, 108, 130), width=6)
    elif kind == "wrought_iron":
        im.paste((44, 49, 56), [0, 0, w, h])
        for x in range(12, w, 24):
            dr.line([(x, 0), (x, h)], fill=(28, 32, 38), width=5)
        for y in (h // 4, h // 2, (3 * h) // 4):
            dr.line([(0, y), (w, y)], fill=(62, 68, 76), width=6)
    return im

for item in cfg["tiles"]:
    if item["b64"]:
        raw = base64.b64decode(item["b64"])
        tile = Image.open(io.BytesIO(raw)).convert("RGB").resize((iw, ih), Image.LANCZOS)
    else:
        tile = make_procedural(item["procedural"], iw, ih)

    # Expandir bordes pad px alrededor para evitar sangrado entre casillas en mipmaps
    padded = Image.new("RGB", (tw, th))
    padded.paste(tile, (pad, pad))
    top_strip = tile.crop((0, 0, iw, 1)).resize((iw, pad), Image.NEAREST)
    bot_strip = tile.crop((0, ih - 1, iw, ih)).resize((iw, pad), Image.NEAREST)
    padded.paste(top_strip, (pad, 0))
    padded.paste(bot_strip, (pad, pad + ih))
    left_strip = padded.crop((pad, 0, pad + 1, th)).resize((pad, th), Image.NEAREST)
    right_strip = padded.crop((pad + iw - 1, 0, pad + iw, th)).resize((pad, th), Image.NEAREST)
    padded.paste(left_strip, (0, 0))
    padded.paste(right_strip, (pad + iw, 0))

    atlas.paste(padded, (item["col"] * tw, item["row"] * th))

atlas.save(cfg["out"], "JPEG", quality=85, optimize=True, progressive=False)
`;

  execFileSync('python', ['-I', '-c', py], {
    input: JSON.stringify({ cols, rows, W: atlasW, H: atlasH, pad: padPx, out: outFile, tiles: payload }),
    maxBuffer: 64 * 1024 * 1024
  });
}

function resizeSingleTextureJpeg(rawBytes, maxSide) {
  const py = [
    'import io, sys',
    'from PIL import Image',
    'Image.init()',
    `max_side = ${maxSide}`,
    'img = Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB")',
    's = min(1.0, max_side / max(img.size))',
    'if s < 1.0: img = img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)',
    'out = io.BytesIO()',
    'img.save(out, "JPEG", quality=83, optimize=True, progressive=False)',
    'sys.stdout.buffer.write(out.getvalue())'
  ].join('\n');
  return execFileSync('python', ['-I', '-c', py], {
    input: rawBytes,
    maxBuffer: 32 * 1024 * 1024
  });
}

await MeshoptSimplifier.ready;
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder
});

let sumBefore = 0;
let sumAfter = 0;
const onlyParachutes = process.argv.includes('--only-parachutes');

if (!onlyParachutes) {
  // 1. VENTANAS (11 GLBs + windows_atlas.jpg 1024x1024 en cuadrícula 4x3)
const winDir = path.join(OUT_ROOT, 'windows');
await fs.mkdir(winDir, { recursive: true });
const winAtlasTiles = [];
const WIN_COLS = 4;
const WIN_ROWS = 3;
const WIN_ATLAS_W = 1024;
const WIN_ATLAS_H = 1024;
const PAD = 8;

for (let idx = 0; idx < WINDOWS_CATALOG.length; idx++) {
  const entry = WINDOWS_CATALOG[idx];
  const srcPath = await findMatchingGlb('Ventanas', entry.match);
  const outPath = path.join(winDir, `${entry.id}.glb`);
  const beforeBytes = (await fs.stat(srcPath)).size;
  const doc = await io.read(srcPath);
  const tris0 = countTris(doc);
  const imgBytes = extractFirstImageBytes(doc);

  const col = idx % WIN_COLS;
  const row = Math.floor(idx / WIN_COLS);
  winAtlasTiles.push({ col, row, imageBytes: imgBytes, procedural: entry.proceduralTile });

  clearAllMaterialsToCleanBase(doc);
  await simplifyDocument(doc, entry.tris);
  normalizeGeometryMode(doc, 'unitCenter');
  remapUvsToAtlasTile(doc, col, row, WIN_COLS, WIN_ROWS, WIN_ATLAS_W, WIN_ATLAS_H, PAD);

  await doc.transform(
    normals({ overwrite: true }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    prune()
  );

  await io.write(outPath, doc);
  const afterBytes = (await fs.stat(outPath)).size;
  const tris1 = countTris(doc);
  sumBefore += beforeBytes;
  sumAfter += afterBytes;
  console.log(
    `[ventana]  ${entry.id.padEnd(24)} ${String(tris0).padStart(9)} -> ${String(tris1).padStart(4)} tris | ` +
      `${(beforeBytes / 1048576).toFixed(2).padStart(6)} MB -> ${(afterBytes / 1024).toFixed(1).padStart(5)} KB | tile=(${col},${row})`
  );
}

const winAtlasPath = path.join(winDir, 'windows_atlas.jpg');
buildAtlasJpeg(winAtlasTiles, WIN_COLS, WIN_ROWS, WIN_ATLAS_W, WIN_ATLAS_H, PAD, winAtlasPath);
const winAtlasBytes = (await fs.stat(winAtlasPath)).size;
sumAfter += winAtlasBytes;
console.log(`[atlas]    windows/windows_atlas.jpg -> ${(winAtlasBytes / 1024).toFixed(1)} KB (1024x1024 compartido por las 11 ventanas)`);

// 2. PUERTAS (6 GLBs con pivote en bisagra X=0 + doors_atlas.jpg 1024x1024 en cuadrícula 3x2)
const doorDir = path.join(OUT_ROOT, 'doors');
await fs.mkdir(doorDir, { recursive: true });
const doorAtlasTiles = [];
const DOOR_COLS = 3;
const DOOR_ROWS = 2;
const DOOR_ATLAS_W = 1024;
const DOOR_ATLAS_H = 1024;

for (let idx = 0; idx < DOORS_CATALOG.length; idx++) {
  const entry = DOORS_CATALOG[idx];
  const srcPath = await findMatchingGlb('Puertas', entry.match);
  const outPath = path.join(doorDir, `${entry.id}.glb`);
  const beforeBytes = (await fs.stat(srcPath)).size;
  const doc = await io.read(srcPath);
  const tris0 = countTris(doc);
  const imgBytes = extractFirstImageBytes(doc);

  const col = idx % DOOR_COLS;
  const row = Math.floor(idx / DOOR_COLS);
  doorAtlasTiles.push({ col, row, imageBytes: imgBytes, procedural: entry.proceduralTile });

  clearAllMaterialsToCleanBase(doc);
  await simplifyDocument(doc, entry.tris);
  if (entry.rotateX90Pos) rotatePositionsX90Pos(doc);
  normalizeGeometryMode(doc, 'unitHinge');
  remapUvsToAtlasTile(doc, col, row, DOOR_COLS, DOOR_ROWS, DOOR_ATLAS_W, DOOR_ATLAS_H, PAD);

  await doc.transform(
    normals({ overwrite: true }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    prune()
  );

  await io.write(outPath, doc);
  const afterBytes = (await fs.stat(outPath)).size;
  const tris1 = countTris(doc);
  sumBefore += beforeBytes;
  sumAfter += afterBytes;
  console.log(
    `[puerta]   ${entry.id.padEnd(24)} ${String(tris0).padStart(9)} -> ${String(tris1).padStart(4)} tris | ` +
      `${(beforeBytes / 1048576).toFixed(2).padStart(6)} MB -> ${(afterBytes / 1024).toFixed(1).padStart(5)} KB | bisagra X=0 tile=(${col},${row})`
  );
}

const doorAtlasPath = path.join(doorDir, 'doors_atlas.jpg');
buildAtlasJpeg(doorAtlasTiles, DOOR_COLS, DOOR_ROWS, DOOR_ATLAS_W, DOOR_ATLAS_H, PAD, doorAtlasPath);
const doorAtlasBytes = (await fs.stat(doorAtlasPath)).size;
sumAfter += doorAtlasBytes;
console.log(`[atlas]    doors/doors_atlas.jpg   -> ${(doorAtlasBytes / 1024).toFixed(1)} KB (1024x1024 compartido por las 6 puertas)`);
}

// 3. PARACAÍDAS (3 GLBs con punto de arnés en (0, 0, 0) y textura JPEG 512x512 embebida)
const chuteDir = path.join(OUT_ROOT, 'parachutes');
await fs.mkdir(chuteDir, { recursive: true });

for (const entry of PARACHUTES_CATALOG) {
  const srcPath = await findMatchingGlb('Paracaidas', entry.match);
  const outPath = path.join(chuteDir, `${entry.id}.glb`);
  const beforeBytes = (await fs.stat(srcPath)).size;
  const doc = await io.read(srcPath);
  const tris0 = countTris(doc);
  const imgBytes = extractFirstImageBytes(doc);

  for (const mat of doc.getRoot().listMaterials()) {
    mat.setMetallicRoughnessTexture(null);
    mat.setNormalTexture(null);
    mat.setOcclusionTexture(null);
    mat.setEmissiveTexture(null);
    mat.setMetallicFactor(0.02);
    mat.setRoughnessFactor(0.78);
    mat.setDoubleSided(true);
  }

  await simplifyDocument(doc, entry.tris);
  const dims = normalizeGeometryMode(doc, 'parachute', entry.span);

  // Dejar solo una textura baseColor comprimida 512x512 JPEG
  const compressed = imgBytes ? resizeSingleTextureJpeg(imgBytes, 512) : null;
  for (const tex of doc.getRoot().listTextures()) tex.dispose();
  if (compressed) {
    const tex = doc.createTexture(entry.id).setImage(new Uint8Array(compressed)).setMimeType('image/jpeg');
    for (const mat of doc.getRoot().listMaterials()) {
      mat.setBaseColorTexture(tex);
      mat.setBaseColorFactor([1, 1, 1, 1]);
    }
  }

  await doc.transform(
    normals({ overwrite: true }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    prune()
  );

  await io.write(outPath, doc);
  const afterBytes = (await fs.stat(outPath)).size;
  const tris1 = countTris(doc);
  sumBefore += beforeBytes;
  sumAfter += afterBytes;
  console.log(
    `[paracaid] ${entry.id.padEnd(24)} ${String(tris0).padStart(9)} -> ${String(tris1).padStart(4)} tris | ` +
      `${(beforeBytes / 1048576).toFixed(2).padStart(6)} MB -> ${(afterBytes / 1024).toFixed(1).padStart(5)} KB | dims=[${dims.join(', ')}] Y0=0`
  );
}

console.log(
  `\nRESUMEN TOTAL: ${(sumBefore / 1048576).toFixed(2)} MB crudos -> ${(sumAfter / 1048576).toFixed(2)} MB optimizados (20 modelos + 2 atlas)`
);
