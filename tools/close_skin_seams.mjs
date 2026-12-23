// tools/close_skin_seams.mjs
// Cierra las costuras de la piel que se abren al animar (huecos por los que se ve el fondo: bajo la axila, en la espalda,
// en la entrepierna). Son vértices repetidos en el mismo punto con pesos muy distintos: los cortes brazo-tronco y
// muslo-muslo de cutWebs (tools/lib/skinRepair.mjs) o de cutArmBodySeams (build_meshy_character.mjs). En reposo coinciden;
// al mover el brazo una copia va con él y la otra con el tronco, y entre ellas queda un agujero.
//  1. Cada grupo de copias toma el mismo peso (la media): se mueven juntas (tools/lib/skinSeams.mjs).
//  2. Los pesos se vuelven a difundir sin cortar (fix_skin_weights.mjs con cuts.arms y legCuts apagados): el paso de brazo
//     a tronco se reparte en muchos triángulos y la axila se pliega en vez de estirarse en una lámina.
// Solo se tocan las zonas pedidas: brazo con tronco (axilas) y muslo con muslo (entrepierna). Los demás cortes (mano con
// muslo, antebrazo con cadera: falda y vestido de la novia) se quedan como están.
// Al cerrar las de un personaje, apagar también sus cortes en REPAIR_OPTIONS (fix_skin_weights.mjs): si no, una
// reparación posterior los vuelve a abrir.
//
// Uso: node tools/close_skin_seams.mjs [--salida <carpeta>] [--zonas axilas,entrepierna] <ids de characterModels.js...>
// Después: test/skinStretch.test.js (que no vuelva la lámina) y test/skinSeams.test.js (que no quede costura abierta).
import { fileOverrides } from './lib/avatarNode.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { characterFile } from '../client/js/player/characterModels.js';
import { findTornSeams, blendSeams, readSkinned } from './lib/skinSeams.mjs';
import { fixSkinWeights } from './fix_skin_weights.mjs';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** @param {string} id personaje; @param {string} out GLB de salida; @param {string[]} zones */
export async function closeSkinSeams(id, out, zones, log = console.log) {
  const file = path.resolve('client/assets/models', characterFile(id));
  const doc = await io.read(file);
  const body = readSkinned(doc);
  const seams = findTornSeams(body, { zones });
  const byZone = {};
  for (const s of seams) byZone[s.zone] = (byZone[s.zone] || 0) + 1;
  log(`${id}: ${seams.length} costuras cerradas ${JSON.stringify(byZone)}`);
  if (!seams.length) return 0;
  const { J, W } = blendSeams(body, seams);
  body.prim.getAttribute('JOINTS_0').setArray(Uint16Array.from(J)).setNormalized(false);
  body.prim.getAttribute('WEIGHTS_0').setArray(W).setNormalized(false);
  // Paso 2 sobre el cuerpo ya cerrado: fix_skin_weights lo lee en lugar del de la carpeta del juego
  const closed = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'costuras-')), path.basename(file));
  await io.write(closed, doc);
  fileOverrides.set(path.basename(file), closed);
  // Sin anatomía (rehacía miles de pesos y estiraba más) ni cortes nuevos en las zonas cerradas
  const opts = { anatomy: false, cutOver: 99, log };
  if (zones.includes('axilas')) opts.cuts = { arms: false };
  if (zones.includes('entrepierna')) opts.legCuts = false;
  await fixSkinWeights(id, out, opts);
  fileOverrides.delete(path.basename(file));
  fs.rmSync(path.dirname(closed), { recursive: true, force: true });
  return seams.length;
}

if (process.argv[1]?.endsWith('close_skin_seams.mjs')) {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const k = args.indexOf(name);
    return k < 0 ? null : args.splice(k, 2)[1];
  };
  const dir = opt('--salida');
  const zones = (opt('--zonas') || 'axilas,entrepierna').split(',');
  if (!args.length) throw new Error('uso: node tools/close_skin_seams.mjs [--salida <carpeta>] [--zonas axilas,entrepierna] <ids...>');
  for (const id of args) {
    const file = path.resolve('client/assets/models', characterFile(id));
    await closeSkinSeams(id, dir ? path.resolve(dir, path.basename(file)) : file, zones);
  }
}
