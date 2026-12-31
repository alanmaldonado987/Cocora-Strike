// tools/simplify_character.mjs
// Modelo de Meshy (image-to-3d) -> malla de ~25k triángulos lista para el rigging (docs/PERSONAJES_3D.md, paso 3).
// Quita los mapas de normales, metal, oclusión y brillo (el juego solo usa el color) y reduce con meshoptimizer.
//
// Uso: node tools/simplify_character.mjs <modelo.glb> <salida.glb> [triángulos=25000]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
const [,, inp, out, target = '25000'] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
for (const m of doc.getRoot().listMaterials()) { m.setNormalTexture(null); m.setMetallicRoughnessTexture(null); m.setOcclusionTexture(null); m.setEmissiveTexture(null); m.setEmissiveFactor([0, 0, 0]); m.setMetallicFactor(0); m.setRoughnessFactor(1); }
await MeshoptSimplifier.ready;
let tris = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, Number(target) / tris), error: 0.01, lockBorder: false }), prune(), dedup());
let t2 = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t2 += p.getIndices().getCount() / 3;
console.log('tris', tris, '->', t2);
await io.write(out, doc);
