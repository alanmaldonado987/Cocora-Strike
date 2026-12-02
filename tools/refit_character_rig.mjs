// tools/refit_character_rig.mjs
// Ajusta el esqueleto del soldado a personajes ya construidos (tools/build_character_variants.mjs) y recalcula sus
// pesos de piel (ver tools/lib/characterRigFit.mjs). Solo cambia esqueleto, matrices de enlace y pesos.
//
// Uso: node tools/refit_character_rig.mjs [archivos .glb]
//   por defecto: client/assets/models/characters/character_paisa.glb y character_guerrillero.glb (se sobrescriben)
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { refitCharacterRig } from './lib/characterRigFit.mjs';

const CHAR_DIR = path.resolve('client/assets/models/characters');
const DEFAULT_TARGETS = ['character_paisa.glb', 'character_guerrillero.glb'].map((f) => path.join(CHAR_DIR, f));

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/**
 * @param {string} file GLB del personaje (se sobrescribe)
 * @param {string} [reference] soldier.glb
 */
export async function refitCharacterFile(file, reference = path.join(CHAR_DIR, 'soldier.glb')) {
  const [doc, ref] = await Promise.all([io.read(file), io.read(reference)]);
  const info = refitCharacterRig(doc, ref);
  await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(file, doc);
  return info;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('refit_character_rig.mjs')) {
  const targets = process.argv.slice(2).length ? process.argv.slice(2).map((f) => path.resolve(f)) : DEFAULT_TARGETS;
  for (const file of targets) {
    const { moved } = await refitCharacterFile(file);
    const top = Object.entries(moved).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}%`);
    console.log(path.basename(file), '-> articulaciones movidas (fracción de la altura de la cabeza):', top.join(', '));
  }
}
