// tools/import_ventanas_puertas_paracaidas.mjs
// Escanea, simplifica, normaliza y empaqueta los 20 modelos de "Modelos 3D/Elementos 3D/{Ventanas,Puertas,Paracaidas}/"
// hacia client/assets/models/{windows,doors,parachutes}/ para carga 100 % local en LAN manteniendo 30+ FPS:
// - 11 ventanas: caja unitaria exacta [-0.5..0.5]^3 + atlas compartido 3072x2304, 768 px por ventana (1 draw call por celda).
// - 6 puertas: pivote exacto en bisagra lateral X=[0..1], base Y=[0..1], grosor Z=[-0.5..0.5] + atlas compartido 2304x1536.
// - Modelos con `bake`: textura horneada de frente (Modelos 3D/Elementos 3D/_horneado/<id>.png) y proyección frontal.
// - 3 paracaídas: punto inferior de arnés/bandas en (0, 0, 0) (minY = 0, XZ centrado), envergadura real 3.40 m.
// Uso: node tools/import_ventanas_puertas_paracaidas.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, normals, meshopt, flatten, join } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_ROOT = path.join(ROOT, 'Modelos 3D', 'Elementos 3D');
// Texturas "horneadas": vista frontal ortográfica del modelo Meshy original (768 px, sin luz). Para los modelos con
// miles de islas UV diminutas, que no se pueden simplificar sin destrozar la textura: se usa esta imagen con
// proyección frontal (planarUv) sobre la malla simplificada. Se generan renderizando el GLB original de frente
// con la cámara ajustada a su caja (X a lo ancho, Y a lo alto), igual que normalizeGeometryMode.
const BAKE_DIR = path.join(SRC_ROOT, '_horneado');
const OUT_ROOT = path.join(ROOT, 'client', 'assets', 'models');

const WINDOWS_CATALOG = [
  { id: 'win_arched_stone', match: 'Arched_Stone_Window', tris: 1360 },
  { id: 'win_arched_mirror', match: 'Arched_Window_Mirror', tris: 1200, bake: true },
  { id: 'win_blue_shutter', match: 'Blue_Shuttered_Cottage_Window', tris: 1200, bake: true },
  { id: 'win_double_casement', match: 'Double_door_cabinet', tris: 460, proceduralTile: 'cedar_wood', planarUv: true },
  { id: 'win_open_shutter', match: 'Open_Shutter_Window', tris: 1200, bake: true },
  { id: 'win_timber_shutter', match: 'Twin_Timber_Shutters', tris: 2200, bake: true },
  { id: 'win_white_frame', match: 'White_Window_Frame', tris: 460, proceduralTile: 'colonial_cream', planarUv: true },
  { id: 'win_colonial_grid', match: 'Window_Design_Blueprint', tris: 1000, bake: true },
  { id: 'win_curtains', match: 'Window_with_Curtains', tris: 2200, bake: true },
  { id: 'win_warehouse', match: 'warehouse_window_mv', tris: 1280 },
  { id: 'win_classic', match: 'window_20260112', tris: 1120 }
];

const DOORS_CATALOG = [
  { id: 'door_arched_brick', match: 'Arched_Brick_Entryway', tris: 1800, bake: true },
  {
    id: 'door_wrought_iron',
    match: 'Double_Arched_Wrought_Iron_Gate',
    tris: 2600,
    rotateX90Pos: true,
    proceduralTile: 'wrought_iron',
    planarUv: true
  },
  { id: 'door_floral_balcony', match: 'Floral_Balcony_Door', tris: 1800, bake: true },
  { id: 'door_wood_panel', match: 'Modern_Wood_Door', tris: 2040 },
  { id: 'door_ornate_colonial', match: 'Ornate_Wooden_Doorway', tris: 2460 },
  { id: 'door_rustic_iron', match: 'Rustbound_Threshold', tris: 1980 }
];

const PARACHUTES_CATALOG = [
  { id: 'parachute_military', match: 'Paraquedas_Estilo_Militar', tris: 1850, span: 3.4 },
  { id: 'parachute_tactical', match: '20260612_texture.glb', tris: 1850, span: 3.45 },
  { id: 'parachute_airdrop', match: 'rust_airdrop_parachute', tris: 1850, span: 3.45 }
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

function extractBaseColorImageBytes(doc) {
  for (const mat of doc.getRoot().listMaterials()) {
    const baseTex = mat.getBaseColorTexture();
    const raw = baseTex?.getImage();
    if (raw && raw.byteLength > 0) return Buffer.from(raw);
  }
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

async function simplifyDocument(doc, targetTris, allowSloppy = false, dropUv = false) {
  // Con proyección frontal las UV originales sobran: quitarlas deja soldar las costuras y simplificar limpio
  if (dropUv) {
    for (const m of doc.getRoot().listMeshes()) {
      for (const p of m.listPrimitives()) {
        const uv = p.getAttribute('TEXCOORD_0');
        if (uv) {
          p.setAttribute('TEXCOORD_0', null);
          uv.dispose();
        }
      }
    }
  }
  // Eliminar normales/tangentes previas antes de weld() pero CONSERVAR TEXCOORD_0 para no romper costuras de islas UV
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
  await doc.transform(flatten(), join(), dedup(), prune({ keepAttributes: true }), weld());
  const cur = countTris(doc);
  if (!targetTris || cur <= targetTris) return;
  // Simplificación que respeta la textura: penaliza el error en UV (las costuras de las islas no se cruzan) y
  // NUNCA usa simplifySloppy (arrugaba la malla y mezclaba islas: puertas y ventanas con manchones de textura).
  // Si el error tolerado no alcanza el objetivo, se queda con más triángulos en vez de deformar.
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const idxAcc = p.getIndices();
      const posAcc = p.getAttribute('POSITION');
      const uvAcc = p.getAttribute('TEXCOORD_0');
      if (!idxAcc || !posAcc || !(posAcc.getArray() instanceof Float32Array)) continue;
      const idx32 = idxAcc.getArray() instanceof Uint32Array ? idxAcc.getArray() : new Uint32Array(idxAcc.getArray());
      const share = Math.max(60, Math.round((targetTris * (idx32.length / 3)) / cur)) * 3;
      let out = idx32;
      // Error creciente hasta acercarse al objetivo (meshopt conserva por sí solo las costuras de UV)
      for (const err of [0.008, 0.02, 0.04, 0.08, 0.15]) {
        if (uvAcc && uvAcc.getArray() instanceof Float32Array && !allowSloppy) {
          [out] = MeshoptSimplifier.simplifyWithAttributes(
            idx32, posAcc.getArray(), 3, uvAcc.getArray(), 2, [1.5, 1.5], null, share, err
          );
        } else {
          [out] = MeshoptSimplifier.simplify(idx32, posAcc.getArray(), 3, share, err);
        }
        if (out.length <= share * 1.5) break;
      }
      // Modelos con miles de islas UV diminutas (las costuras bloquean el colapso): modo permisivo, que puede
      // cruzar costuras pero pagando el error de UV (peso alto) para no mezclar zonas de la textura
      if (out.length > share * 1.5 && uvAcc && uvAcc.getArray() instanceof Float32Array && !allowSloppy) {
        for (const err of [0.02, 0.05, 0.1]) {
          [out] = MeshoptSimplifier.simplifyWithAttributes(
            idx32, posAcc.getArray(), 3, uvAcc.getArray(), 2, [4, 4], null, share, err, ['Permissive']
          );
          if (out.length <= share * 1.5) break;
        }
      }
      if (out && out.length >= 12) idxAcc.setArray(out);
    }
  }
  await doc.transform(prune({ keepAttributes: true }));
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
  return [1, 1, 1];
}

/**
 * Remapea TEXCOORD_0 al sub-rectángulo correspondiente del atlas compartido (con margen interior anti-sangrado de mipmap).
 * Si `forcePlanar` es true o el modelo carecía de UVs, proyecta coordenadas frontales limpias desde la caja normalizada.
 */
function remapUvsToAtlasTile(doc, col, row, cols, rows, atlasW, atlasH, padPx, mode, forcePlanar = false) {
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
      if (!uv || forcePlanar) {
        if (uv) {
          pr.setAttribute('TEXCOORD_0', null);
          uv.dispose();
        }
        const arr = new Float32Array(pos.getCount() * 2);
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, p3);
          const uNorm = mode === 'unitHinge' ? p3[0] : p3[0] + 0.5;
          const yNorm = mode === 'unitHinge' ? p3[1] : p3[1] + 0.5;
          // Convención glTF: V=0 arriba (yNorm=1), V=1 abajo (yNorm=0)
          const uClamped = Math.min(1, Math.max(0, uNorm));
          const vClamped = Math.min(1, Math.max(0, 1 - yNorm));
          arr[i * 2] = u0 + uClamped * uSpan;
          arr[i * 2 + 1] = v0 + vClamped * vSpan;
        }
        uv = doc.createAccessor('TEXCOORD_0').setType('VEC2').setArray(arr);
        pr.setAttribute('TEXCOORD_0', uv);
      } else {
        for (let i = 0; i < uv.getCount(); i++) {
          uv.getElement(i, uv2);
          // Soportar coordenadas envolventes fuera de [0..1] sin aplastarlas a los bordes
          let uRaw = uv2[0];
          let vRaw = uv2[1];
          if (uRaw < -0.02 || uRaw > 1.02) uRaw = ((uRaw % 1) + 1) % 1;
          if (vRaw < -0.02 || vRaw > 1.02) vRaw = ((vRaw % 1) + 1) % 1;
          const uClamped = Math.min(1, Math.max(0, uRaw));
          const vClamped = Math.min(1, Math.max(0, vRaw));
          uv.setElement(i, [u0 + uClamped * uSpan, v0 + vClamped * vSpan]);
        }
      }
    }
  }
}

function assertValidTexcoord0(doc, label) {
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let total = 0;
  const uv2 = [0, 0];
  for (const m of doc.getRoot().listMeshes()) {
    for (const pr of m.listPrimitives()) {
      const uv = pr.getAttribute('TEXCOORD_0');
      if (!uv) throw new Error(`[UV ERROR] ${label}: falta atributo TEXCOORD_0 tras el empaquetado`);
      for (let i = 0; i < uv.getCount(); i++) {
        uv.getElement(i, uv2);
        total++;
        if (uv2[0] < minU) minU = uv2[0];
        if (uv2[0] > maxU) maxU = uv2[0];
        if (uv2[1] < minV) minV = uv2[1];
        if (uv2[1] > maxV) maxV = uv2[1];
      }
    }
  }
  if (total === 0 || maxU - minU < 0.02 || maxV - minV < 0.02) {
    throw new Error(`[UV ERROR] ${label}: rango UV degenerado (${minU}..${maxU}, ${minV}..${maxV})`);
  }
}

/**
 * Construye un atlas JPEG HD con Pillow a partir de celdas horneadas (realzadas con enfoque/contraste) o procedurales coloniales.
 */
function buildAtlasJpeg(tiles, cols, rows, atlasW, atlasH, padPx, outFile) {
  const payload = tiles.map((t) => ({
    col: t.col,
    row: t.row,
    procedural: t.procedural || null,
    b64: t.imageBytes ? t.imageBytes.toString('base64') : null
  }));

  const py = `
import base64, io, json, math, random, sys
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter
Image.init()

cfg = json.loads(sys.stdin.read())
cols, rows = cfg["cols"], cfg["rows"]
W, H, pad = cfg["W"], cfg["H"], cfg["pad"]
tw, th = W // cols, H // rows
iw, ih = tw - 2 * pad, th - 2 * pad

atlas = Image.new("RGB", (W, H), (112, 82, 54))

def wood_grain_layer(w, h, base_rgb, dark_rgb, light_rgb, seed=17, vertical=True):
    rng = random.Random(seed)
    im = Image.new("RGB", (w, h), base_rgb)
    dr = ImageDraw.Draw(im)
    span = w if vertical else h
    length = h if vertical else w
    for i in range(0, span, 2):
        t = (math.sin(i * 0.17) * 0.5 + 0.5) * 0.6 + rng.random() * 0.4
        col = tuple(int(dark_rgb[c] + (light_rgb[c] - dark_rgb[c]) * t) for c in range(3))
        if vertical:
            dr.line([(i, 0), (i, length)], fill=col, width=2)
        else:
            dr.line([(0, i), (length, i)], fill=col, width=2)
    return im.filter(ImageFilter.GaussianBlur(0.5))

def make_procedural(kind, w, h):
    if kind == "cedar_wood":
        # Ventana doble batiente de cedro tallado con cuarterones y paños de vidrio translúcido
        im = wood_grain_layer(w, h, (132, 78, 40), (88, 48, 22), (166, 104, 56), seed=23, vertical=True)
        dr = ImageDraw.Draw(im)
        m = max(14, w // 14)
        dr.rectangle([2, 2, w - 3, h - 3], outline=(64, 34, 15), width=m // 2)
        dr.rectangle([m, m, w - m - 1, h - m - 1], outline=(182, 118, 66), width=4)
        # Cuatro cuarterones superiores acristalados + dos tableros inferiores de cedro
        mid_x = w // 2
        split_y = int(h * 0.64)
        for gx0, gx1 in [(m + 10, mid_x - 8), (mid_x + 8, w - m - 10)]:
            # Vidrio superior con reflejo diagonal celeste andino
            dr.rectangle([gx0, m + 10, gx1, split_y - 8], fill=(82, 118, 142), outline=(66, 36, 16), width=5)
            dr.polygon([(gx0 + 6, m + 16), (gx0 + (gx1 - gx0) // 2, m + 16), (gx0 + 6, split_y - 24)], fill=(132, 174, 198))
            mid_gy = (m + 10 + split_y - 8) // 2
            dr.line([(gx0, mid_gy), (gx1, mid_gy)], fill=(74, 42, 20), width=5)
            # Tablero inferior rebajado de madera
            dr.rectangle([gx0, split_y + 8, gx1, h - m - 12], fill=(116, 66, 32), outline=(62, 32, 14), width=5)
            dr.rectangle([gx0 + 10, split_y + 18, gx1 - 10, h - m - 22], outline=(168, 108, 60), width=3)
        dr.line([(mid_x, m), (mid_x, h - m)], fill=(58, 30, 12), width=8)
        # Falleba central de bronce envejecido
        dr.rectangle([mid_x - 5, split_y - 28, mid_x + 5, split_y + 14], fill=(198, 158, 72), outline=(92, 68, 24), width=2)
        return im
    elif kind == "colonial_cream":
        # Ventana colonial de Salento: marco azul añil / crema envejecido, montantes finos y cristal reflejante
        im = wood_grain_layer(w, h, (234, 226, 210), (206, 196, 176), (246, 241, 230), seed=41, vertical=False)
        dr = ImageDraw.Draw(im)
        f = max(18, w // 12)
        dr.rectangle([0, 0, w - 1, h - 1], outline=(30, 88, 126), width=f)
        dr.rectangle([f, f, w - f - 1, h - f - 1], fill=(92, 134, 160), outline=(22, 64, 94), width=6)
        # Reflejos suaves en el cristal
        dr.polygon([(f + 8, f + 8), (w // 2, f + 8), (f + 8, h // 2 + 20)], fill=(142, 186, 210))
        dr.polygon([(w // 2 + 12, f + 8), (w - f - 8, f + 8), (w // 2 + 12, h // 2)], fill=(128, 172, 198))
        # Rejilla colonial de madera pintada crema y añil
        for kx in (1, 2):
            x = f + (w - 2 * f) * kx // 3
            dr.line([(x, f), (x, h - f)], fill=(236, 230, 216), width=8)
            dr.line([(x, f), (x, h - f)], fill=(34, 94, 132), width=3)
        for ky in (1, 2):
            y = f + (h - 2 * f) * ky // 3
            dr.line([(f, y), (w - f, y)], fill=(236, 230, 216), width=8)
            dr.line([(f, y), (w - f, y)], fill=(34, 94, 132), width=3)
        # Alféizar inferior de piedra tallada
        dr.rectangle([0, h - f, w - 1, h - 1], fill=(176, 168, 152), outline=(118, 112, 98), width=3)
        return im
    elif kind == "wrought_iron":
        # Portón colonial de hierro forjado negro mate sobre fondo de tablones de cedro oscuro y remaches
        im = wood_grain_layer(w, h, (92, 54, 28), (62, 34, 16), (122, 74, 38), seed=59, vertical=True)
        dr = ImageDraw.Draw(im)
        m = max(16, w // 15)
        dr.rectangle([0, 0, w - 1, h - 1], outline=(36, 40, 46), width=m)
        # Arco superior de forja colonial
        dr.arc([m // 2, m // 2, w - m // 2, int(h * 0.68)], 180, 0, fill=(32, 36, 42), width=10)
        step = max(20, (w - 2 * m) // 8)
        for x in range(m + step // 2, w - m, step):
            dr.line([(x, m), (x, h - m)], fill=(28, 32, 38), width=7)
            dr.line([(x - 2, m), (x - 2, h - m)], fill=(68, 74, 84), width=2)
        for y in (int(h * 0.24), int(h * 0.52), int(h * 0.78)):
            dr.rectangle([m, y - 6, w - m, y + 6], fill=(34, 38, 45), outline=(74, 80, 90), width=2)
            for x in range(m + step // 2, w - m, step):
                dr.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(168, 138, 76))
        # Placa central y aldabón de bronce
        cx, cy = w // 2, int(h * 0.52)
        dr.rectangle([cx - 14, cy - 26, cx + 14, cy + 26], fill=(44, 48, 56), outline=(182, 146, 72), width=3)
        dr.ellipse([cx - 9, cy - 4, cx + 9, cy + 14], outline=(206, 168, 84), width=4)
        return im
    return Image.new("RGB", (w, h), (140, 90, 50))

for item in cfg["tiles"]:
    if item["b64"]:
        raw = base64.b64decode(item["b64"])
        tile = Image.open(io.BytesIO(raw)).convert("RGB").resize((iw, ih), Image.LANCZOS)
        tile = ImageEnhance.Contrast(tile).enhance(1.12)
        tile = ImageEnhance.Color(tile).enhance(1.08)
        tile = tile.filter(ImageFilter.UnsharpMask(radius=1.15, percent=115, threshold=2))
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

atlas.save(cfg["out"], "JPEG", quality=88, optimize=True, progressive=False)
`;

  execFileSync('python', ['-I', '-c', py], {
    input: JSON.stringify({ cols, rows, W: atlasW, H: atlasH, pad: padPx, out: outFile, tiles: payload }),
    maxBuffer: 64 * 1024 * 1024
  });
}

function resizeSingleTextureJpeg(rawBytes, maxSide) {
  const py = [
    'import io, sys',
    'from PIL import Image, ImageEnhance, ImageFilter',
    'Image.init()',
    `max_side = ${maxSide}`,
    'img = Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB")',
    's = min(1.0, max_side / max(img.size))',
    'if s < 1.0: img = img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)',
    'img = ImageEnhance.Contrast(img).enhance(1.10)',
    'img = img.filter(ImageFilter.UnsharpMask(radius=1.0, percent=105, threshold=2))',
    'out = io.BytesIO()',
    'img.save(out, "JPEG", quality=86, optimize=True, progressive=False)',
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
  // 1. VENTANAS (11 GLBs + windows_atlas.jpg 3072x2304 en cuadrícula 4x3 = 768x768 por ventana)
  const winDir = path.join(OUT_ROOT, 'windows');
  await fs.mkdir(winDir, { recursive: true });
  const winAtlasTiles = [];
  const WIN_COLS = 4;
  const WIN_ROWS = 3;
  const WIN_ATLAS_W = 3072;
  const WIN_ATLAS_H = 2304;
  const PAD = 12;

  for (let idx = 0; idx < WINDOWS_CATALOG.length; idx++) {
    const entry = WINDOWS_CATALOG[idx];
    const srcPath = await findMatchingGlb('Ventanas', entry.match);
    const outPath = path.join(winDir, `${entry.id}.glb`);
    const beforeBytes = (await fs.stat(srcPath)).size;
    const doc = await io.read(srcPath);
    const tris0 = countTris(doc);
    const imgBytes = entry.bake ? await fs.readFile(path.join(BAKE_DIR, `${entry.id}.png`)) : extractBaseColorImageBytes(doc);

    const col = idx % WIN_COLS;
    const row = Math.floor(idx / WIN_COLS);
    winAtlasTiles.push({ col, row, imageBytes: imgBytes, procedural: entry.proceduralTile });

    clearAllMaterialsToCleanBase(doc);
    await simplifyDocument(doc, entry.tris, Boolean(entry.planarUv || entry.bake || !imgBytes), Boolean(entry.bake || entry.planarUv));
    normalizeGeometryMode(doc, 'unitCenter');
    remapUvsToAtlasTile(doc, col, row, WIN_COLS, WIN_ROWS, WIN_ATLAS_W, WIN_ATLAS_H, PAD, 'unitCenter', Boolean(entry.planarUv || entry.bake));

    await doc.transform(
      normals({ overwrite: true }),
      weld(),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
      prune({ keepAttributes: true })
    );
    assertValidTexcoord0(doc, entry.id);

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
  console.log(`[atlas]    windows/windows_atlas.jpg -> ${(winAtlasBytes / 1024).toFixed(1)} KB (${WIN_ATLAS_W}x${WIN_ATLAS_H} compartido por las 11 ventanas)`);

  // 2. PUERTAS (6 GLBs con pivote en bisagra X=0 + doors_atlas.jpg 2304x1536 en cuadrícula 3x2 = 768x768 por puerta)
  const doorDir = path.join(OUT_ROOT, 'doors');
  await fs.mkdir(doorDir, { recursive: true });
  const doorAtlasTiles = [];
  const DOOR_COLS = 3;
  const DOOR_ROWS = 2;
  const DOOR_ATLAS_W = 2304;
  const DOOR_ATLAS_H = 1536;

  for (let idx = 0; idx < DOORS_CATALOG.length; idx++) {
    const entry = DOORS_CATALOG[idx];
    const srcPath = await findMatchingGlb('Puertas', entry.match);
    const outPath = path.join(doorDir, `${entry.id}.glb`);
    const beforeBytes = (await fs.stat(srcPath)).size;
    const doc = await io.read(srcPath);
    const tris0 = countTris(doc);
    const imgBytes = entry.bake ? await fs.readFile(path.join(BAKE_DIR, `${entry.id}.png`)) : extractBaseColorImageBytes(doc);

    const col = idx % DOOR_COLS;
    const row = Math.floor(idx / DOOR_COLS);
    doorAtlasTiles.push({ col, row, imageBytes: imgBytes, procedural: entry.proceduralTile });

    clearAllMaterialsToCleanBase(doc);
    await simplifyDocument(doc, entry.tris, Boolean(entry.planarUv || entry.bake || !imgBytes), Boolean(entry.bake || entry.planarUv));
    if (entry.rotateX90Pos) rotatePositionsX90Pos(doc);
    normalizeGeometryMode(doc, 'unitHinge');
    remapUvsToAtlasTile(doc, col, row, DOOR_COLS, DOOR_ROWS, DOOR_ATLAS_W, DOOR_ATLAS_H, PAD, 'unitHinge', Boolean(entry.planarUv || entry.bake));

    await doc.transform(
      normals({ overwrite: true }),
      weld(),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
      prune({ keepAttributes: true })
    );
    assertValidTexcoord0(doc, entry.id);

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
  console.log(`[atlas]    doors/doors_atlas.jpg   -> ${(doorAtlasBytes / 1024).toFixed(1)} KB (${DOOR_ATLAS_W}x${DOOR_ATLAS_H} compartido por las 6 puertas)`);
}

// 3. PARACAÍDAS (3 GLBs con punto de arnés en (0, 0, 0) y textura JPEG 768x768 nítida embebida)
// (los paracaídas del juego ya no usan estos GLB: están hechos por código en client/js/player/parachuteBuilders.js;
// solo se generan si se pide con --with-parachutes)
const skipParachutes = !process.argv.includes('--with-parachutes');
const chuteDir = path.join(OUT_ROOT, 'parachutes');
if (!skipParachutes) await fs.mkdir(chuteDir, { recursive: true });

for (const entry of skipParachutes ? [] : PARACHUTES_CATALOG) {
  const srcPath = await findMatchingGlb('Paracaidas', entry.match);
  const outPath = path.join(chuteDir, `${entry.id}.glb`);
  const beforeBytes = (await fs.stat(srcPath)).size;
  const doc = await io.read(srcPath);
  const tris0 = countTris(doc);
  const imgBytes = entry.bake ? await fs.readFile(path.join(BAKE_DIR, `${entry.id}.png`)) : extractBaseColorImageBytes(doc);

  for (const mat of doc.getRoot().listMaterials()) {
    mat.setMetallicRoughnessTexture(null);
    mat.setNormalTexture(null);
    mat.setOcclusionTexture(null);
    mat.setEmissiveTexture(null);
    mat.setMetallicFactor(0.02);
    mat.setRoughnessFactor(0.78);
    mat.setDoubleSided(true);
  }

  await simplifyDocument(doc, entry.tris, true);
  const dims = normalizeGeometryMode(doc, 'parachute', entry.span);

  // Dejar una textura baseColor nítida 768x768 JPEG embebida
  const compressed = imgBytes ? resizeSingleTextureJpeg(imgBytes, 768) : null;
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
    prune({ keepAttributes: true })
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
