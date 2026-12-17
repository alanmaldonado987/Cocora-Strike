// tools/import_civil_vehicles.mjs
// Normaliza, optimiza y empaqueta los 8 vehículos civiles generados en Meshy hacia client/assets/models/vehicles/
// (100 % local LAN, presupuesto 30+ FPS):
// - Pivote exacto en ground-center (minY = 0, centro XZ = (0, 0)), eje largo alineado a +Z (ejes del juego).
// - Escala real en metros coincidente con VEHICLE_TYPES[id] (shared/vehicles.js) para encajar en la Avenida del Río.
// - Textura JPEG 512x512 embebida + compresión meshopt (< 220 KB por vehículo).
// Uso: node tools/import_civil_vehicles.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, normals, meshopt, flatten, join } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { VEHICLE_TYPES, CIVIL_VEHICLE_IDS } from '../shared/vehicles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'Modelos 3D', 'Elementos 3D', 'MeshyVehiculos', 'meshy_output', 'malecon_vehicles');
const OUT_DIR = path.join(ROOT, 'client', 'assets', 'models', 'vehicles');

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

function resizeTextureJpeg(rawBytes, maxSide = 512) {
  const b64In = rawBytes.toString('base64');
  const ps = [
    'Add-Type -AssemblyName System.Drawing',
    `$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())`,
    '$ms = New-Object System.IO.MemoryStream(,$bytes)',
    '$img = [System.Drawing.Image]::FromStream($ms)',
    `$s = [Math]::Min(1.0, ${maxSide} / [Math]::Max($img.Width, $img.Height))`,
    '$w = [Math]::Max(1, [int][Math]::Round($img.Width * $s))',
    '$h = [Math]::Max(1, [int][Math]::Round($img.Height * $s))',
    '$bmp = New-Object System.Drawing.Bitmap($w, $h)',
    '$g = [System.Drawing.Graphics]::FromImage($bmp)',
    '$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
    '$g.DrawImage($img, 0, 0, $w, $h)',
    '$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" } | Select-Object -First 1',
    '$ep = New-Object System.Drawing.Imaging.EncoderParameters(1)',
    '$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]84)',
    '$out = New-Object System.IO.MemoryStream',
    '$bmp.Save($out, $codec, $ep)',
    '[Console]::Out.Write([Convert]::ToBase64String($out.ToArray()))'
  ].join('; ');
  const b64Out = execFileSync('powershell', ['-NoProfile', '-Command', ps], {
    input: b64In,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  });
  return Buffer.from(b64Out.trim(), 'base64');
}

function extractBaseColorBytes(doc) {
  for (const mat of doc.getRoot().listMaterials()) {
    const raw = mat.getBaseColorTexture()?.getImage();
    if (raw && raw.byteLength > 0) return Buffer.from(raw);
  }
  for (const tex of doc.getRoot().listTextures()) {
    const raw = tex.getImage();
    if (raw && raw.byteLength > 0) return Buffer.from(raw);
  }
  return null;
}

/**
 * Normaliza el chasis del vehículo al pivote ground-center, orientando el eje largo a +Z
 * y escalando a las dimensiones reales (width, height, length) de shared/vehicles.js.
 */
function normalizeVehicleGeometry(doc, spec) {
  // 1. Medir bounding box inicial
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        const [x, y, z] = pos.getElement(i, [0, 0, 0]);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
    }
  }
  const dx = maxX - minX;
  const dz = maxZ - minZ;
  // Si el modelo vino orientado a lo largo de X (ancho > largo), rotar 90° en Y para que el largo quede en Z
  const rotateY90 = dx > dz * 1.12;

  if (rotateY90) {
    minX = Infinity; maxX = -Infinity; minZ = Infinity; maxZ = -Infinity;
    for (const m of doc.getRoot().listMeshes()) {
      for (const p of m.listPrimitives()) {
        const pos = p.getAttribute('POSITION');
        if (!pos) continue;
        for (let i = 0; i < pos.getCount(); i++) {
          const [x, y, z] = pos.getElement(i, [0, 0, 0]);
          const nx = -z;
          const nz = x;
          pos.setElement(i, [nx, y, nz]);
          if (nx < minX) minX = nx; if (nx > maxX) maxX = nx;
          if (nz < minZ) minZ = nz; if (nz > maxZ) maxZ = nz;
        }
      }
    }
  }

  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const sx = spec.width / Math.max(1e-4, maxX - minX);
  const sy = spec.height / Math.max(1e-4, maxY - minY);
  const sz = spec.length / Math.max(1e-4, maxZ - minZ);

  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        const [x, y, z] = pos.getElement(i, [0, 0, 0]);
        pos.setElement(i, [(x - cx) * sx, (y - minY) * sy, (z - cz) * sz]);
      }
    }
  }
  for (const node of doc.getRoot().listNodes()) {
    node.setTranslation([0, 0, 0]);
    node.setRotation([0, 0, 0, 1]);
    node.setScale([1, 1, 1]);
  }
}

await MeshoptSimplifier.ready;
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder
});

await fs.mkdir(OUT_DIR, { recursive: true });

for (const id of CIVIL_VEHICLE_IDS) {
  const srcPath = path.join(SRC_DIR, `${id}.glb`);
  const outPath = path.join(OUT_DIR, `${id}.glb`);
  const spec = VEHICLE_TYPES[id];
  const doc = await io.read(srcPath);
  const tris0 = countTris(doc);
  const imgBytes = extractBaseColorBytes(doc);

  // Limpiar mapas pesados extra (normal/roughness 2K) y conservar baseColor 512px JPEG nítida para 30+ FPS
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setMetallicRoughnessTexture(null);
    mat.setNormalTexture(null);
    mat.setOcclusionTexture(null);
    mat.setEmissiveTexture(null);
    mat.setBaseColorFactor([1, 1, 1, 1]);
    mat.setMetallicFactor(spec.category === 'car' ? 0.25 : 0.35);
    mat.setRoughnessFactor(spec.category === 'car' ? 0.48 : 0.45);
  }
  for (const tex of doc.getRoot().listTextures()) tex.dispose();
  if (imgBytes) {
    const jpg = resizeTextureJpeg(imgBytes, 512);
    const tex = doc.createTexture(id).setImage(new Uint8Array(jpg)).setMimeType('image/jpeg');
    for (const mat of doc.getRoot().listMaterials()) mat.setBaseColorTexture(tex);
  }

  await doc.transform(flatten(), join(), dedup(), prune({ keepAttributes: true }), weld());
  const targetTris = spec.category === 'car' ? 2800 : 2200;
  const curTris = countTris(doc);
  if (curTris > targetTris) {
    await doc.transform(
      simplify({ simplifier: MeshoptSimplifier, ratio: targetTris / curTris, error: 0.08, lockBorder: false })
    );
  }

  normalizeVehicleGeometry(doc, spec);

  await doc.transform(
    normals({ overwrite: true }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    prune({ keepAttributes: true })
  );

  await io.write(outPath, doc);
  const kb = ((await fs.stat(outPath)).size / 1024).toFixed(1);
  console.log(`[vehículo] ${id.padEnd(15)} ${String(tris0).padStart(6)} -> ${String(countTris(doc)).padStart(4)} tris | ${kb.padStart(6)} KB | ${spec.width}x${spec.height}x${spec.length}m`);
}
