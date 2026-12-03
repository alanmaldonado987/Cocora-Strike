// tools/import_elementos_3d.mjs
// Escanea, simplifica, normaliza (escala métrica real, pivote centrado en XZ y base exacta en Y = 0,
// recálculo de normales suaves) y comprime con WebP + meshopt los 13 modelos de "Modelos 3D/Elementos 3D/"
// hacia client/assets/models/{structures,props,paths}/ para carga 100 % local en LAN.
// Uso: node tools/import_elementos_3d.mjs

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

/**
 * Catálogo de los 13 modelos de "Elementos 3D/" con su destino ASCII limpio, escala métrica objetivo (lado mayor en m),
 * presupuesto de triángulos mid-poly y resolución máxima de textura baseColor.
 */
const CATALOG = [
  // Bancos urbanos y rústicos
  {
    src: 'Bancos/Meshy_AI_banco_roto_20260318_texture.glb',
    out: 'props/bench_rustic.glb',
    size: 2.0,
    tris: 1800,
    tex: 512
  },
  {
    src: 'Bancos/Meshy_AI_banco_roto_moder_20260318_texture.glb',
    out: 'props/bench_park.glb',
    size: 2.05,
    tris: 1600,
    tex: 512
  },
  // Caminos y escalinatas de piedra
  {
    src: 'Caminos/Meshy_AI_Curved_Equestrian_Trail_Segment_20261104_image-to-3d-texture.glb',
    out: 'paths/equestrian_trail.glb',
    size: 4.2,
    tris: 2200,
    tex: 512
  },
  {
    src: 'Caminos/Meshy_AI_Mossy_Garden_Path_20260916_texture_remesh_tri.glb',
    out: 'paths/mossy_path.glb',
    size: 3.2,
    tris: 1500,
    tex: 512
  },
  {
    src: 'Caminos/Meshy_AI_Stone_Pathway_Steps_20261119_texture.glb',
    out: 'paths/stone_steps.glb',
    size: 3.8,
    tris: 2400,
    tex: 512
  },
  // Casas coloniales / villas / cabañas de época
  {
    src: 'Casas 3D/Meshy_AI_Mediterranean_Villa_20261116_texture.glb',
    out: 'structures/colonial_villa.glb',
    size: 10.5,
    tris: 6500,
    tex: 1024
  },
  {
    src: 'Casas 3D/Meshy_AI_Stone_Cottage_at_Dusk_20261115_texture.glb',
    out: 'structures/stone_cottage.glb',
    size: 8.6,
    tris: 6000,
    tex: 1024
  },
  {
    src: 'Casas 3D/Meshy_AI_Sunlit_Hacienda_Courtyard_20261016_texture.glb',
    out: 'structures/hacienda_courtyard.glb',
    size: 12.0,
    tris: 6800,
    tex: 1024
  },
  {
    src: 'Casas 3D/Meshy_AI_Three_Terracotta_Roof_Cottages_20260530_texture.glb',
    out: 'structures/terracotta_cottages.glb',
    size: 13.5,
    tris: 7200,
    tex: 1024
  },
  // Farolas y alumbrado público
  {
    src: 'Luces/Meshy_AI_Mountain_Road_Streetlight_20260825_generate.glb',
    out: 'props/streetlight_mountain.glb',
    size: 4.4,
    tris: 1200,
    tex: 512,
    fallbackColor: [0.24, 0.27, 0.30, 1.0]
  },
  {
    src: 'Luces/Meshy_AI_Twin_Arm_Streetlight_20261116_texture.glb',
    out: 'props/streetlight_twin.glb',
    size: 4.8,
    tris: 1800,
    tex: 512
  },
  {
    // Encontrado dinámicamente por prefijo/fecha para evitar fragilidad con codificación cirílica en consola
    srcMatch: { dir: 'Luces', includes: '20260423_texture.glb' },
    out: 'props/streetlight_lantern.glb',
    size: 4.2,
    tris: 1800,
    tex: 512
  },
  // Parque colonial
  {
    src: 'Parque/Meshy_AI_Parque_Colonia_Minerva_20261005_texture.glb',
    out: 'structures/colonial_park.glb',
    size: 13.0,
    tris: 7500,
    tex: 1024
  },
  // Mobiliario temático de interiores generado con Meshy CLI (Escuela, Restaurante/Café, Tienda, Casa/Hotel)
  { src: 'Interiores/school_desk.glb', out: 'furniture/school_desk.glb', size: 1.25, tris: 2400, tex: 512 },
  { src: 'Interiores/school_chalkboard.glb', out: 'furniture/school_chalkboard.glb', size: 1.85, tris: 2200, tex: 512 },
  { src: 'Interiores/restaurant_table.glb', out: 'furniture/restaurant_table.glb', size: 1.52, tris: 2600, tex: 512 },
  { src: 'Interiores/cafe_bar.glb', out: 'furniture/cafe_bar.glb', size: 2.15, tris: 2800, tex: 512 },
  { src: 'Interiores/shop_shelf.glb', out: 'furniture/shop_shelf.glb', size: 1.85, tris: 2600, tex: 512 },
  { src: 'Interiores/colonial_sofa.glb', out: 'furniture/colonial_sofa.glb', size: 1.9, tris: 2400, tex: 512 },
  // Casa destructible de Salento generada con Meshy (text-to-3d, PBR 2k): la casa se fragmenta en el cliente
  // (client/js/world/destructibleHouses.js) y la puerta y la ventana son piezas aparte que se pueden derribar
  {
    src: 'MeshyCasa/meshy_output/salento_destructible/salento_colonial_house.glb',
    out: 'structures/salento_destructible.glb',
    size: 12.0,
    tris: 12000,
    tex: 2048
  },
  {
    src: 'MeshyCasa/meshy_output/salento_destructible/salento_carved_door.glb',
    out: 'destructible/salento_door.glb',
    size: 2.3,
    tris: 2400,
    tex: 1024
  },
  {
    src: 'MeshyCasa/meshy_output/salento_destructible/salento_shutter_window.glb',
    out: 'destructible/salento_window.glb',
    size: 1.9,
    tris: 2400,
    tex: 1024
  }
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

/**
 * Normaliza posiciones en coordenadas métricas reales: lado mayor = targetSize, centrado en XZ y base exacta en Y = 0.
 * Resetea transformaciones de nodos para que cualquier cargador (Three.js o glbMesh.js) obtenga la misma caja.
 */
function normalizeDocumentGeometry(doc, targetSize) {
  for (const node of doc.getRoot().listNodes()) {
    node.setTranslation([0, 0, 0]);
    node.setRotation([0, 0, 0, 1]);
    node.setScale([1, 1, 1]);
  }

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

  const dx = max[0] - min[0];
  const dy = max[1] - min[1];
  const dz = max[2] - min[2];
  const scale = targetSize / (Math.max(dx, dy, dz) || 1);
  const ox = -scale * (min[0] + max[0]) * 0.5;
  const oy = -scale * min[1];
  const oz = -scale * (min[2] + max[2]) * 0.5;

  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        pos.setElement(i, [v[0] * scale + ox, v[1] * scale + oy, v[2] * scale + oz]);
      }
    }
  }

  return [
    Number((dx * scale).toFixed(3)),
    Number((dy * scale).toFixed(3)),
    Number((dz * scale).toFixed(3))
  ];
}

async function resolveSourcePath(entry) {
  if (entry.src) return path.join(SRC_ROOT, entry.src);
  const dir = path.join(SRC_ROOT, entry.srcMatch.dir);
  const files = await fs.readdir(dir);
  const found = files.find((f) => f.includes(entry.srcMatch.includes));
  if (!found) throw new Error(`No se encontró modelo con "${entry.srcMatch.includes}" en ${dir}`);
  return path.join(dir, found);
}

await MeshoptSimplifier.ready;
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder
  });

const onlyFurniture = process.argv.includes('--only-furniture');
const onlyMeshyCasa = process.argv.includes('--only-meshycasa');
let sumBefore = 0;
let sumAfter = 0;

for (const entry of CATALOG) {
  if (onlyFurniture && !entry.out.startsWith('furniture/')) continue;
  if (onlyMeshyCasa && !entry.src?.startsWith('MeshyCasa/')) continue;
  const srcPath = await resolveSourcePath(entry);
  const outPath = path.join(OUT_ROOT, entry.out);
  const beforeBytes = (await fs.stat(srcPath)).size;
  const doc = await io.read(srcPath);
  const tris0 = countTris(doc);

  // Conservar únicamente baseColorTexture (el motor usa sombreado cel-toon / PBR ligero sin mapas secundarios pesados)
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setMetallicRoughnessTexture(null);
    mat.setNormalTexture(null);
    mat.setOcclusionTexture(null);
    mat.setEmissiveTexture(null);
    mat.setMetallicFactor(0.04);
    mat.setRoughnessFactor(0.84);
  }

  // Asignar material PBR limpio si el GLB viene en malla blanca sin material (p. ej. streetlight_mountain)
  if (doc.getRoot().listMaterials().length === 0 && entry.fallbackColor) {
    const fallbackMat = doc
      .createMaterial('iron_streetlamp')
      .setBaseColorFactor(entry.fallbackColor)
      .setRoughnessFactor(0.55)
      .setMetallicFactor(0.55);
    for (const m of doc.getRoot().listMeshes()) {
      for (const p of m.listPrimitives()) {
        if (!p.getMaterial()) p.setMaterial(fallbackMat);
      }
    }
  }

  await doc.transform(
    flatten(),
    join(),
    dedup(),
    prune(),
    weld()
  );

  let trisWelded = countTris(doc);
  if (entry.tris && trisWelded > entry.tris) {
    await doc.transform(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: entry.tris / trisWelded,
        error: 1.0,
        lockBorder: false
      })
    );
    trisWelded = countTris(doc);
    if (trisWelded > entry.tris * 1.35) {
      await doc.transform(
        weld(),
        simplify({
          simplifier: MeshoptSimplifier,
          ratio: entry.tris / trisWelded,
          error: 2.0,
          lockBorder: false
        })
      );
    }
  }

  const dims = normalizeDocumentGeometry(doc, entry.size);

  // Redimensionar y comprimir baseColorTexture con Pillow (JPEG/PNG estándar glTF 2.0, igual que optimize_glb.py)
  for (const tex of doc.getRoot().listTextures()) {
    const raw = tex.getImage();
    if (!raw) continue;
    const pyScript = [
      'import io, sys',
      'from PIL import Image',
      'Image.init()',
      `max_side = ${entry.tex}`,
      'img = Image.open(io.BytesIO(sys.stdin.buffer.read()))',
      'has_a = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)',
      'if has_a:',
      '    img = img.convert("RGBA")',
      '    if img.getchannel("A").getextrema()[0] >= 250: has_a = False',
      'img = img.convert("RGBA" if has_a else "RGB")',
      's = min(1.0, max_side / max(img.size))',
      'if s < 1.0: img = img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)',
      'out = io.BytesIO()',
      'if has_a: img.save(out, "PNG", optimize=True)',
      'else: img.save(out, "JPEG", quality=82, optimize=True, progressive=False)',
      'sys.stdout.buffer.write((b"PNG\\n" if has_a else b"JPG\\n") + out.getvalue())'
    ].join('\n');
    const res = execFileSync('python', ['-I', '-c', pyScript], {
      input: Buffer.from(raw),
      maxBuffer: 32 * 1024 * 1024
    });
    const isPng = res.subarray(0, 4).toString('ascii') === 'PNG\n';
    tex.setImage(new Uint8Array(res.subarray(4))).setMimeType(isPng ? 'image/png' : 'image/jpeg');
  }

  // Recalcular normales de vértice suaves tras simplificar y escalar, soldar e indexar para meshopt
  await doc.transform(
    normals({ overwrite: true }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    prune()
  );

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await io.write(outPath, doc);
  const afterBytes = (await fs.stat(outPath)).size;
  const tris1 = countTris(doc);

  sumBefore += beforeBytes;
  sumAfter += afterBytes;

  console.log(
    `${entry.out.padEnd(36)} ${String(tris0).padStart(8)} -> ${String(tris1).padStart(5)} tris | ` +
      `${(beforeBytes / 1048576).toFixed(2).padStart(6)} MB -> ${(afterBytes / 1024).toFixed(1).padStart(6)} KB | ` +
      `dims=[${dims.join(', ')}] Y0=0`
  );
}

console.log(
  `TOTAL: ${(sumBefore / 1048576).toFixed(2)} MB crudos -> ${(sumAfter / 1048576).toFixed(2)} MB optimizados (${CATALOG.length} modelos)`
);
