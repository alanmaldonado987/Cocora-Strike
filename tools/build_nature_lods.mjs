// tools/build_nature_lods.mjs
// Versión lejana (LOD) de la vegetación de CocoraStrikeUnity: misma malla simplificada con meshoptimizer a ~25 %
// de los triángulos, sin texturas (el cliente usa la del modelo completo, mismas UV). Genera
// client/assets/models/nature/<especie>_lod.glb. Uso: node tools/build_nature_lods.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'client/assets/models/nature');
/** Especie -> [fracción de triángulos que se conserva, error máximo relativo]. Se ve de lejos: se tolera error. */
export const NATURE_LODS = Object.freeze({ jungle_tree: [0.15, 0.25], jungle_palm: [0.25, 0.1], guadua: [0.2, 0.15], plantain: [0.3, 0.05] });

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

for (const [name, [ratio, error]] of Object.entries(NATURE_LODS)) {
  const doc = await io.read(path.join(DIR, `${name}.glb`));
  const count = () => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
  const before = count();
  for (const t of doc.getRoot().listTextures()) t.dispose();
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error }), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(path.join(DIR, `${name}_lod.glb`), doc);
  console.log(`${name.padEnd(12)} ${before} -> ${count()} triángulos`);
}
