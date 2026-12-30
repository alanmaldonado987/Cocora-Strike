// tools/fix_munecas.mjs
// Corrige los pesos de la piel en la muñeca (tools/lib/wristWeights.mjs): el peso de la mano que sube por el antebrazo
// pasa al antebrazo, con una franja corta en la muñeca, para que al doblar la mano no se doble medio antebrazo. Trabaja
// sobre el GLB que usa el juego y solo toca los vértices que pesaban de más a la mano; pasarlo otra vez no cambia nada.
// Después: node tools/medir_munecas.mjs y las pruebas de la piel (skinStretch, skinSeams): si la franja nueva estira la
// piel de más al doblar la mano, ese cuerpo no se puede corregir así (va en WRIST_EXCEPTIONS).
//
// Uso: node tools/fix_munecas.mjs <ids de characterModels.js...> [--lado izq|der] [--salida <carpeta>]
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { bodyFrame, fixWrist, measureWrists, SIDES, WRIST_EXCEPTIONS } from './lib/wristWeights.mjs';
import { characterFile } from '../client/js/player/characterModels.js';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const lado = opt('--lado');
const dir = opt('--salida');
if (dir) fs.mkdirSync(dir, { recursive: true });
const sides = lado ? [{ izq: 'Left', der: 'Right' }[lado]] : SIDES;
if (!args.length || sides.some((s) => !s)) {
  console.error('Uso: node tools/fix_munecas.mjs <ids...> [--lado izq|der] [--salida <carpeta>]');
  process.exit(1);
}
const fmt = (m) => SIDES.filter((s) => m[s]).map((s) => `${s === 'Left' ? 'izq' : 'der'} ${m[s].handUp10}/${m[s].handUp50} cm`).join(', ');
for (const id of args) {
  const rel = characterFile(id);
  if (!rel) throw new Error(`no existe el personaje ${id}`);
  if (WRIST_EXCEPTIONS[id]) {
    console.log(`${id}: no se corrige (${WRIST_EXCEPTIONS[id]})`);
    continue;
  }
  const file = path.resolve('client/assets/models', rel);
  const doc = await io.read(file);
  const before = measureWrists(doc);
  const frame = bodyFrame(doc);
  let changed = 0;
  for (const side of sides) changed += fixWrist(frame, side);
  const after = measureWrists(doc);
  console.log(`${id}: ${changed} vértices. Mano al 10 %/50 % antes de la muñeca: ${fmt(before)} -> ${fmt(after)}`);
  if (!changed) continue;
  await doc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(dir ? path.resolve(dir, path.basename(file)) : file, doc);
}
