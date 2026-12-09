// tools/measure_fp_grips.mjs
// Poses de dedos de los packs de DJMaesen para los brazos sin arma (client/assets/models/fp/arms.glb): copia el giro
// local de los 16 huesos de cada mano (pulgar, índice, medio, palma, anular y meñique) en un instante de un clip del
// subfusil o del revólver ya importados (client/assets/models/fp/smg.glb y revolver.glb: el mismo esqueleto que
// arms.glb, ver "arms" en tools/fp_packs.json) y la pose de unión (mano estirada, de las matrices inversas de arms.glb).
// Escribe el bloque generado de client/js/player/fpGripPoses.js (entre las marcas "generado") y lo comprueba
// test/fpGripPoses.test.js contra los mismos GLB.
//
// Uso: node tools/measure_fp_grips.mjs        (reescribe el bloque)
//      node tools/measure_fp_grips.mjs --print (solo lo imprime)

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from './lib/fpPackMath.mjs';
import { FINGER_BONES, POSE_SOURCES } from '../client/js/player/fpGripPoses.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FP = path.join(REPO, 'client/assets/models/fp');
const TARGET = path.join(REPO, 'client/js/player/fpGripPoses.js');
const strip = (n) => n.replace(/_\d+$/, '');

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const docs = new Map();
const open = async (file) => {
  if (!docs.has(file)) docs.set(file, await io.read(path.join(FP, file)));
  return docs.get(file);
};

const round = (q) => q.map((x) => Number(x.toFixed(5)) + 0);
/** Elemento i de un accesor (desnormalizado si viene cuantizado). */
const element = (acc, i) => acc.getElement(i, new Array(acc.getElementSize()));

/** Giro local de cada hueso de la mano en el instante `t` del clip (los que el clip no anima: su reposo = quieto). */
async function sample(file, clip, t, side) {
  const root = (await open(file)).getRoot();
  const anim = root.listAnimations().find((a) => a.getName() === clip);
  if (!anim) throw new Error(`${file}: sin clip ${clip}`);
  const tracks = new Map();
  for (const ch of anim.listChannels()) {
    if (ch.getTargetPath() !== 'rotation') continue;
    const s = ch.getSampler();
    const n = s.getInput().getCount();
    const times = Array.from({ length: n }, (_, i) => s.getInput().getScalar(i));
    const values = [];
    for (let i = 0; i < n; i++) values.push(...element(s.getOutput(), i));
    tracks.set(strip(ch.getTargetNode().getName()), { times, values });
  }
  const nodes = new Map(root.listNodes().map((n) => [strip(n.getName()), n]));
  return FINGER_BONES.map((b) => {
    const name = `${side}_${b}`;
    const tr = tracks.get(name);
    if (tr) return round(M.norm(M.sampleTrack(tr.times, tr.values, 4, t, true)));
    const node = nodes.get(name);
    if (!node) throw new Error(`${file}: sin hueso ${name}`);
    return round(M.norm(node.getRotation()));
  });
}

/** Mano estirada: el giro local de unión de cada hueso (matrices inversas de la piel de arms.glb). */
async function bindPose(side) {
  const root = (await open('arms.glb')).getRoot();
  const sk = root.listSkins()[0];
  const ibm = sk.getInverseBindMatrices();
  const world = new Map();
  const parent = new Map();
  sk.listJoints().forEach((j, k) => {
    world.set(j.getName(), M.invert(Array.from(element(ibm, k))));
    parent.set(j.getName(), j.getParentNode()?.getName());
  });
  return FINGER_BONES.map((b) => {
    const name = `${side}_${b}`;
    const w = world.get(name);
    if (!w) throw new Error(`arms.glb: sin hueso ${name}`);
    const pw = world.get(parent.get(name));
    return round(M.decomposeUniform(pw ? M.mul(M.invert(pw), w) : w).q);
  });
}

const out = {};
for (const [name, src] of Object.entries(POSE_SOURCES)) {
  out[name] = {};
  for (const side of ['R', 'L']) {
    out[name][side] = src.file === 'arms.glb' ? await bindPose(side) : await sample(src.file, src.clip, src.t, side);
  }
}

const body = Object.entries(out)
  .map(([name, sides]) => `  ${name}: Object.freeze({\n${['R', 'L'].map((s) => `    ${s}: [${sides[s].map((q) => `[${q.join(', ')}]`).join(', ')}]`).join(',\n')}\n  })`)
  .join(',\n');
const block = `// <generado por tools/measure_fp_grips.mjs: no editar a mano>\nexport const SOURCE_POSES = Object.freeze({\n${body}\n});\n// </generado>`;
if (process.argv.includes('--print')) {
  console.log(block);
} else {
  const text = fs.readFileSync(TARGET, 'utf8');
  const re = /\/\/ <generado por tools\/measure_fp_grips\.mjs[^\n]*\n[\s\S]*?\/\/ <\/generado>/;
  if (!re.test(text)) throw new Error('fpGripPoses.js sin bloque generado');
  fs.writeFileSync(TARGET, text.replace(re, block));
  console.log(`${path.relative(REPO, TARGET)}: ${Object.keys(out).length} poses medidas`);
}
