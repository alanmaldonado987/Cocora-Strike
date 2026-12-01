// tools/import_unity_assets.mjs
// Trae modelos y texturas de CocoraStrikeUnity a la versión web, reducidos para GPU integradas (Intel UHD 620):
//   - mallas pesadas simplificadas (meshoptimizer) hasta un presupuesto de triángulos
//   - texturas de 4096/2048 a 1024 px (512 en pasto y helechos), en WebP
//   - geometría comprimida con meshopt (EXT_meshopt_compression + cuantización)
//   - texturas de terreno (color + normal) a 1024 px en JPEG
// Uso:  node tools/import_unity_assets.mjs [--solo nature,wildlife,...] [--unity <ruta a CocoraStrikeUnity>]
// Requiere las devDependencies @gltf-transform/core|extensions|functions, meshoptimizer y sharp.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argVal = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const UNITY = path.resolve(argVal('--unity') || path.join(ROOT, '..', 'CocoraStrikeUnity'));
const SRC = path.join(UNITY, 'Assets', 'Resources');
const OUT = path.join(ROOT, 'client', 'assets');
const solo = argVal('--solo')?.split(',') ?? null;

/**
 * Plan: [grupo, carpeta de Unity, modelo, carpeta web, opciones]. tris: presupuesto de triángulos (se simplifica si
 * el original tiene más); tex: lado máximo de las texturas.
 */
const PLAN = [
  // Naturaleza: se dibuja por instancias cientos de veces, presupuesto bajo
  ['nature', 'Nature', 'wax_palm', 'nature', { tex: 1024 }],
  ['nature', 'Nature', 'coffee_bush', 'nature', { tex: 1024 }],
  ['nature', 'Nature', 'cloud_tree', 'nature', { tex: 1024 }],
  ['nature', 'Nature', 'jungle_tree', 'nature', { tex: 1024, tris: 3000 }],
  ['nature', 'Nature', 'jungle_palm', 'nature', { tex: 1024, tris: 2500 }],
  ['nature', 'Nature', 'guadua', 'nature', { tex: 1024, tris: 2500 }],
  ['nature', 'Nature', 'plantain', 'nature', { tex: 1024, tris: 2000 }],
  ['nature', 'Nature', 'stealth_bush', 'nature', { tex: 1024 }],
  ['nature', 'Nature', 'boulder', 'nature', { tex: 1024 }],
  ['nature', 'Nature', 'fallen_log', 'nature', { tex: 1024 }],
  ['nature', 'Nature', 'rock_cliff', 'nature', { tex: 1024, tris: 12000 }],
  ['nature', 'Nature', 'fern', 'nature', { tex: 512 }],
  ['nature', 'Nature', 'tall_grass', 'nature', { tex: 512 }],
  // Animales, aeronaves y restos
  ['wildlife', 'Wildlife', 'jaguar', 'wildlife', { tex: 1024 }],
  ['wildlife', 'Wildlife', 'bear', 'wildlife', { tex: 1024 }],
  ['wildlife', 'Wildlife', 'capybara', 'wildlife', { tex: 1024 }],
  ['wildlife', 'Wildlife', 'condor', 'wildlife', { tex: 1024 }],
  ['vehicles', 'Vehicles', 'ac130_transport', 'vehicles', { tex: 1024 }],
  ['vehicles', 'Vehicles', 'ch47_transport', 'vehicles', { tex: 1024 }],
  ['landmarks', 'Structures', 'ah64_wreck', 'structures', { tex: 1024, tris: 8000 }],
  ['landmarks', 'Structures', 'uh1h_wreck', 'structures', { tex: 1024, tris: 8000 }],
  ['landmarks', 'Structures', 'cocora_monument', 'structures', { tex: 1024, tris: 7000 }],
  ['landmarks', 'Structures', 'stone_bridge', 'structures', { tex: 1024 }],
  ['landmarks', 'Structures', 'cave', 'structures', { tex: 1024, tris: 7000 }],
  ['landmarks', 'Structures', 'mirador', 'structures', { tex: 1024, tris: 7000 }],
  // Casas coloniales y fincas
  ['houses', 'Structures', 'colonial_house_1story', 'structures', { tex: 1024, tris: 12000 }],
  ['houses', 'Structures', 'colonial_house_2story', 'structures', { tex: 1024, tris: 14000 }],
  ['houses', 'Structures', 'colonial_house_3story', 'structures', { tex: 1024, tris: 16000 }],
  ['houses', 'Structures', 'finca_2f', 'structures', { tex: 1024, tris: 10000 }],
  ['houses', 'Structures', 'finca_3f', 'structures', { tex: 1024, tris: 12000 }],
  ['houses', 'Structures', 'ruined_house', 'structures', { tex: 1024, tris: 9000 }]
];

const TERRAIN_TEXTURES = ['Grass001', 'Grass004', 'Gravel041', 'Ground037', 'Ground048', 'Ground068', 'Ground080', 'PavingStones150', 'Rock058'];

function countTris(doc) {
  let tris = 0;
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const idx = p.getIndices();
      tris += (idx ? idx.getCount() : p.getAttribute('POSITION').getCount()) / 3;
    }
  }
  return Math.round(tris);
}

async function importModel(io, [group, srcDir, name, outDir, opt]) {
  const src = path.join(SRC, 'Models', srcDir, `${name}.glb`);
  const out = path.join(OUT, 'models', outDir, `${name}.glb`);
  const before = (await fs.stat(src)).size;
  const doc = await io.read(src);
  const tris0 = countTris(doc);
  await doc.transform(dedup(), prune(), weld());
  if (opt.tris && tris0 > opt.tris) {
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: opt.tris / tris0, error: 0.02 }));
  }
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [opt.tex, opt.tex], quality: 82 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    prune()
  );
  await fs.mkdir(path.dirname(out), { recursive: true });
  await io.write(out, doc);
  const after = (await fs.stat(out)).size;
  return { group, name, tris0, tris1: countTris(doc), before, after };
}

async function importTerrainTextures() {
  const dir = path.join(OUT, 'textures', 'terrain');
  await fs.mkdir(dir, { recursive: true });
  let total = 0;
  for (const t of TERRAIN_TEXTURES) {
    for (const kind of ['Color', 'Normal']) {
      const src = path.join(SRC, 'Textures', 'Terrain', `${t}_${kind}.jpg`);
      const out = path.join(dir, `${t}_${kind}.jpg`);
      await sharp(src).resize(1024, 1024).jpeg({ quality: kind === 'Normal' ? 90 : 82, mozjpeg: true }).toFile(out);
      total += (await fs.stat(out)).size;
    }
  }
  return total;
}

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

let sumBefore = 0;
let sumAfter = 0;
for (const entry of PLAN) {
  if (solo && !solo.includes(entry[0])) continue;
  const r = await importModel(io, entry);
  sumBefore += r.before;
  sumAfter += r.after;
  console.log(`${r.group.padEnd(9)} ${r.name.padEnd(22)} ${String(r.tris0).padStart(7)} -> ${String(r.tris1).padStart(6)} tri  ${(r.before / 1048576).toFixed(1).padStart(5)} MB -> ${(r.after / 1024).toFixed(0).padStart(5)} KB`);
}
if (!solo || solo.includes('terrain')) {
  const t = await importTerrainTextures();
  sumAfter += t;
  console.log(`terreno   ${TERRAIN_TEXTURES.length * 2} texturas 1024 px: ${(t / 1048576).toFixed(1)} MB`);
}
console.log(`total: ${(sumBefore / 1048576).toFixed(0)} MB de modelos -> ${(sumAfter / 1048576).toFixed(1)} MB`);
