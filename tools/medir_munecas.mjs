// tools/medir_munecas.mjs
// Mide los pesos de la piel en la muñeca de los personajes (tools/lib/wristWeights.mjs): hasta dónde sube el peso de la
// mano por el antebrazo. Si sube mucho, al doblar la mano se dobla medio antebrazo. Pasarlo tras crear o rehacer un
// cuerpo; si falla, tools/fix_munecas.mjs lo corrige. test/munecas.test.js vigila los 20.
//
// Uso: node tools/medir_munecas.mjs [ids de characterModels.js...] [--json]   (sin ids: todos)
//      node tools/medir_munecas.mjs --glb <archivo.glb>                       (un GLB suelto, p. ej. recién exportado)
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { measureWrists, WRIST_LIMITS, WRIST_EXCEPTIONS } from './lib/wristWeights.mjs';
import { CHARACTER_VARIANTS, characterFile } from '../client/js/player/characterModels.js';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const args = process.argv.slice(2);
const json = args.includes('--json');
const g = args.indexOf('--glb');
const targets = g >= 0
  ? [[path.basename(args[g + 1], '.glb'), path.resolve(args[g + 1])]]
  : (args.filter((a) => !a.startsWith('--')).length ? args.filter((a) => !a.startsWith('--')) : ['base', ...CHARACTER_VARIANTS.map((c) => c.id)])
    .map((id) => {
      const f = characterFile(id);
      if (!f) throw new Error(`no existe el personaje ${id}`);
      return [id, path.resolve('client/assets/models', f)];
    });

const out = {};
let bad = 0;
for (const [id, file] of targets) {
  const m = measureWrists(await io.read(file));
  out[id] = m;
  if (!WRIST_EXCEPTIONS[id] && Object.values(m).some((x) => !x.ok)) bad++;
}
if (json) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`Peso de la mano antes de la muñeca: el 10 % hasta ${WRIST_LIMITS.handUp10} cm y el 50 % hasta ${WRIST_LIMITS.handUp50} cm.`);
  console.log('(antebrazo en la mano: hasta dónde, pasada la muñeca, el antebrazo aún mueve el 10 % de la palma)\n');
  const col = (x) => (x ? `${x.ok ? '  ' : '✗ '}mano 10 %: ${String(x.handUp10).padStart(4)} cm, 50 %: ${String(x.handUp50).padStart(3)} cm, antebrazo en la mano: ${String(x.foreIn10).padStart(4)} cm` : 'sin brazo');
  for (const [id, m] of Object.entries(out)) {
    console.log(`${id.padEnd(12)} izq ${col(m.Left)}`);
    console.log(`${''.padEnd(12)} der ${col(m.Right)}`);
    if (WRIST_EXCEPTIONS[id]) console.log(`${''.padEnd(12)}     (excepción: ${WRIST_EXCEPTIONS[id]})`);
  }
  console.log(bad ? `\n${bad} con alguna muñeca fuera del límite: node tools/fix_munecas.mjs <ids>` : '\nTodas las muñecas dentro del límite.');
}
process.exitCode = bad ? 1 : 0;
