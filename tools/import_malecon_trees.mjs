// tools/import_malecon_trees.mjs
// Empaqueta las 3 variantes de árboles/mangles del Caribe generadas con Meshy en
// client/assets/models/maps/malecon/trees/{mangrove_red,mangrove_cluster,caribbean_tree}.glb
// con texturas JPEG 512px + compresión meshopt para blindar 30+ FPS en LAN local.
// Uso: node tools/import_malecon_trees.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, weld, dedup, prune } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'Modelos 3D', 'Elementos 3D', 'MeshyArboles', 'meshy_output', 'malecon_trees');
const OUT_DIR = path.join(ROOT, 'client', 'assets', 'models', 'maps', 'malecon', 'trees');
const TMP_DIR = path.join(SRC_DIR, '_tmp_tex');

const TREE_IDS = ['mangrove_red', 'mangrove_cluster', 'caribbean_tree'];

await MeshoptEncoder.ready;
await fs.mkdir(OUT_DIR, { recursive: true });
await fs.mkdir(TMP_DIR, { recursive: true });

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

for (const id of TREE_IDS) {
  const doc = await io.read(path.join(SRC_DIR, `${id}.glb`));
  let idx = 0;
  for (const tex of doc.getRoot().listTextures()) {
    const img = tex.getImage();
    if (!img) continue;
    const inP = path.resolve(TMP_DIR, `${id}_${idx}_in.png`).replace(/\\/g, '/');
    const outP = path.resolve(TMP_DIR, `${id}_${idx}_out.jpg`).replace(/\\/g, '/');
    await fs.writeFile(inP, img);
    const ps = [
      'Add-Type -AssemblyName System.Drawing;',
      `$src=[System.Drawing.Image]::FromFile('${inP}');`,
      '$bmp=New-Object System.Drawing.Bitmap(512,512);',
      '$g=[System.Drawing.Graphics]::FromImage($bmp);',
      '$g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;',
      '$g.DrawImage($src,0,0,512,512);',
      '$g.Dispose(); $src.Dispose();',
      "$enc=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'};",
      '$ep=New-Object System.Drawing.Imaging.EncoderParameters(1);',
      '$ep.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality,82L);',
      `$bmp.Save('${outP}',$enc,$ep);`,
      '$bmp.Dispose();'
    ].join(' ');
    execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'pipe' });
    tex.setImage(await fs.readFile(outP));
    tex.setMimeType('image/jpeg');
    idx++;
  }
  await doc.transform(dedup(), weld(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const outPath = path.join(OUT_DIR, `${id}.glb`);
  await io.write(outPath, doc);

  let tris = 0;
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const ix = p.getIndices();
      tris += ix ? ix.getCount() / 3 : (p.getAttribute('POSITION')?.getCount() || 0) / 3;
    }
  }
  const stat = await fs.stat(outPath);
  console.log(`[empaquetado] ${id}.glb -> ${Math.round(stat.size / 1024)} KB (${Math.round(tris)} tris)`);
}

await fs.rm(TMP_DIR, { recursive: true, force: true });

// Empaquetar también el prop ambiental de la vaca costeña si existe
const COW_SRC = path.join(ROOT, 'Modelos 3D', 'Elementos 3D', 'MeshyArboles', 'meshy_output', 'malecon_props', 'cow_costena.glb');
const COW_OUT_DIR = path.join(ROOT, 'client', 'assets', 'models', 'maps', 'malecon', 'props');
try {
  await fs.access(COW_SRC);
  await fs.mkdir(COW_OUT_DIR, { recursive: true });
  await fs.mkdir(TMP_DIR, { recursive: true });
  const cowDoc = await io.read(COW_SRC);
  let ci = 0;
  for (const tex of cowDoc.getRoot().listTextures()) {
    const img = tex.getImage();
    if (!img) continue;
    const inP = path.resolve(TMP_DIR, `cow_${ci}_in.png`).replace(/\\/g, '/');
    const outP = path.resolve(TMP_DIR, `cow_${ci}_out.jpg`).replace(/\\/g, '/');
    await fs.writeFile(inP, img);
    const ps = [
      'Add-Type -AssemblyName System.Drawing;',
      `$src=[System.Drawing.Image]::FromFile('${inP}');`,
      '$bmp=New-Object System.Drawing.Bitmap(512,512);',
      '$g=[System.Drawing.Graphics]::FromImage($bmp);',
      '$g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;',
      '$g.DrawImage($src,0,0,512,512);',
      '$g.Dispose(); $src.Dispose();',
      "$enc=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'};",
      '$ep=New-Object System.Drawing.Imaging.EncoderParameters(1);',
      '$ep.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality,82L);',
      `$bmp.Save('${outP}',$enc,$ep);`,
      '$bmp.Dispose();'
    ].join(' ');
    execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'pipe' });
    tex.setImage(await fs.readFile(outP));
    tex.setMimeType('image/jpeg');
    ci++;
  }
  await cowDoc.transform(dedup(), weld(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const cowOut = path.join(COW_OUT_DIR, 'cow_costena.glb');
  await io.write(cowOut, cowDoc);
  const cStat = await fs.stat(cowOut);
  console.log(`[empaquetado] props/cow_costena.glb -> ${Math.round(cStat.size / 1024)} KB`);
  await fs.rm(TMP_DIR, { recursive: true, force: true });
} catch {
  // opcional si aún no se generó cow_costena.glb
}
