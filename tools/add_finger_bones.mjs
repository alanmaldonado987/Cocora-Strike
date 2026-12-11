// tools/add_finger_bones.mjs
// Añade dedos (nudillos, segunda falange y pulgar) al esqueleto de los personajes para que puedan cerrar la mano
// sobre el arma (ver tools/lib/handRig.mjs). Los archivos que ya tienen dedos se dejan igual salvo con --force.
//
// Uso: node tools/add_finger_bones.mjs [--force] [archivos .glb]
//   por defecto: todos los cuerpos de client/assets/models/characters (soldado base, variantes y personajes)
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { addFingerBones, removeFingerBones } from './lib/handRig.mjs';

const CHAR_DIR = path.resolve('client/assets/models/characters');
export const CHARACTER_BODY_FILES = [
  'soldier.glb',
  'soldier_selva.glb',
  'soldier_oficial.glb',
  'soldier_montana.glb',
  'character_paisa.glb',
  'character_guerrillero.glb',
  'character_alan.glb',
  'character_daniel.glb',
  'character_luis.glb',
  'character_bollo.glb',
  'character_neblina.glb',
  'character_cunado.glb',
  'character_maga.glb',
  'character_drifter.glb',
  'character_pibe.glb',
  'character_scout.glb',
  'character_ejecutiva.glb',
  'character_novia.glb',
  'character_operadora.glb'
  // character_garra.glb va sin dedos a propósito (tools/build_meshy_character.mjs --sin-dedos)
];

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/**
 * @param {string} file GLB del cuerpo (se sobrescribe)
 * @param {boolean} [force] rehacer los dedos aunque ya los tenga
 */
export async function addFingerBonesToFile(file, force = false) {
  const doc = await io.read(file);
  if (force) removeFingerBones(doc);
  const info = addFingerBones(doc);
  if (info.skipped) return info;
  await doc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(file, doc);
  return info;
}

if (process.argv[1]?.endsWith('add_finger_bones.mjs')) {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const files = args.filter((a) => a !== '--force');
  const targets = files.length ? files.map((f) => path.resolve(f)) : CHARACTER_BODY_FILES.map((f) => path.join(CHAR_DIR, f));
  for (const file of targets) {
    const info = await addFingerBonesToFile(file, force);
    if (info.skipped) {
      console.log(path.basename(file), '-> ya tenía dedos (usa --force para rehacerlos)');
      continue;
    }
    const desc = (s) => `${s.thumb ? `pulgar ${s.thumb.verts} vértices` : 'sin pulgar suelto'}`;
    console.log(path.basename(file), `-> izquierda: ${desc(info.Left)}; derecha: ${desc(info.Right)}`);
  }
}
