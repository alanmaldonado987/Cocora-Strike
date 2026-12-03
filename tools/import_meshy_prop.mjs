// tools/import_meshy_prop.mjs
// Modelo estático hecho con Meshy (text-to-3d / image-to-3d) -> GLB ligero para el juego, como los demás de
// client/assets/models (botín, armas, vehículos):
//   - solo la textura de color, a --tex px en JPEG (el juego es cel-shaded: sin normales, metal ni rugosidad);
//   - malla simplificada a --ratio de sus triángulos (Meshy entrega decenas de miles) con meshoptimizer;
//   - comprimido con meshopt.
// La escala y el giro se fijan en el catálogo del cliente (COCORA_MODELS en client/js/world/cocoraAssets.js).
//
// Uso: node tools/import_meshy_prop.mjs <model.glb de Meshy> <salida .glb> [--tex 1024] [--ratio 0.1] [--error 0.004]
//   --error: desviación máxima de la simplificación (fracción del tamaño del modelo); súbela en piezas simples
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, weld, simplify, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

/** Imagen -> JPEG cuadrado (proceso aparte: dos versiones de sharp no conviven en el mismo proceso). */
function toJpeg(image, size) {
  const code = `const sharp=require('sharp');const c=[];process.stdin.on('data',d=>c.push(d)).on('end',async()=>{` +
    `process.stdout.write(await sharp(Buffer.concat(c)).resize(${size},${size}).jpeg({quality:82}).toBuffer())})`;
  return new Uint8Array(execFileSync(process.execPath, ['-e', code], { input: Buffer.from(image), maxBuffer: 128 << 20 }));
}

const triangles = (doc) =>
  doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, p) => s + (p.getIndices()?.getCount() ?? 0) / 3, 0);

export async function importMeshyProp(src, out, { tex = 1024, ratio = 0.1, error = 0.004 } = {}) {
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(src);
  const before = triangles(doc);
  for (const anim of doc.getRoot().listAnimations()) anim.dispose();
  for (const mat of doc.getRoot().listMaterials()) {
    const t = mat.getBaseColorTexture();
    if (t) t.setImage(toJpeg(t.getImage(), tex)).setMimeType('image/jpeg').setURI('');
    mat
      .setNormalTexture(null)
      .setMetallicRoughnessTexture(null)
      .setOcclusionTexture(null)
      .setEmissiveTexture(null)
      .setMetallicFactor(0)
      .setRoughnessFactor(1);
  }
  await doc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio, error }),
    prune(),
    dedup(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' })
  );
  await io.write(out, doc);
  return { trianglesBefore: before, trianglesAfter: triangles(doc) };
}

if (process.argv[1]?.endsWith('import_meshy_prop.mjs')) {
  const args = process.argv.slice(2);
  const opt = (name, def) => {
    const i = args.indexOf(name);
    return i >= 0 ? Number(args[i + 1]) : def;
  };
  const [src, out] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
  if (!src || !out) {
    console.error('Uso: node tools/import_meshy_prop.mjs <model.glb de Meshy> <salida .glb> [--tex 1024] [--ratio 0.1]');
    process.exit(1);
  }
  const info = await importMeshyProp(path.resolve(src), path.resolve(out), { tex: opt('--tex', 1024), ratio: opt('--ratio', 0.1), error: opt('--error', 0.004) });
  console.log(path.basename(out), info);
}
