// tools/bake_regalos.mjs
// Hornea los regalos de "Modelos 3D/Elementos 3D/Evento Navidad/Regalos" para el botín del juego (npm run regalos):
// cada modelo viene en dos archivos, el armado (…_ensamblado_….glb: el regalo cerrado) y el desarmado (…_en_planta_….glb:
// sus piezas en el piso, que el juego usa como el regalo ya abierto). Se aplanan, se juntan las piezas por material, se
// simplifican (en el mapa hay decenas de regalos) y se comprimen con meshopt:
//   client/assets/models/loot/regalo_<n>.glb y regalo_<n>_abierto.glb
//   shared/regalos.data.js: medidas (m) de cada uno, para que el cerrado y el abierto queden a la misma escala.
// El número sale del nombre del archivo (Regalo_01_… -> regalo_1).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { dedup, flatten, join, meshopt, normals, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'Modelos 3D', 'Elementos 3D', 'Evento Navidad', 'Regalos');
const OUT = path.join(ROOT, 'client', 'assets', 'models', 'loot');
const DATA = path.join(ROOT, 'shared', 'regalos.data.js');
/** Triángulos máximos por regalo (cerrado / abierto). */
const MAX_TRIS = { cerrado: 4500, abierto: 6500 };

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().setLogger({ debug() {}, info() {}, warn: console.warn, error: console.error }).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
io.registerExtensions(ALL_EXTENSIONS);

const countTris = (doc) => {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const idx = p.getIndices();
      n += (idx ? idx.getCount() : p.getAttribute('POSITION').getCount()) / 3;
    }
  }
  return n;
};

/** Caja (m) de la escena en coordenadas de mundo. */
function bounds(doc) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        for (let c = 0; c < 3; c++) {
          const w = m[c] * v[0] + m[4 + c] * v[1] + m[8 + c] * v[2] + m[12 + c];
          if (w < min[c]) min[c] = w;
          if (w > max[c]) max[c] = w;
        }
      }
    }
  }
  return { min, max };
}

const files = fs.readdirSync(SRC).filter((f) => /\.glb$/i.test(f));
const models = {};
fs.mkdirSync(OUT, { recursive: true });
for (const f of files) {
  const num = /Regalo_0*(\d+)/i.exec(f)?.[1];
  const kind = /ensamblado/i.test(f) ? 'cerrado' : /en_planta|planta|knolling/i.test(f) ? 'abierto' : null;
  if (!num || !kind) {
    console.log(`  (se ignora ${f}: no es Regalo_NN_…_ensamblado ni …_en_planta)`);
    continue;
  }
  const key = `regalo_${num}${kind === 'abierto' ? '_abierto' : ''}`;
  const doc = await io.read(path.join(SRC, f));
  const before = countTris(doc);
  await doc.transform(flatten(), join({ keepNamed: false }), weld());
  const target = MAX_TRIS[kind];
  // Más error permitido solo si hace falta (formas curvas con mucho detalle, como la cilíndrica)
  for (const error of [0.01, 0.02]) {
    const now = countTris(doc);
    if (now <= target * 1.5) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: target / now, error, lockBorder: false }));
  }
  // Si aún pesa (las costuras de normales y UV no dejan juntar vértices): sin UV (los regalos no tienen texturas) ni
  // normales, se junta y simplifica, y las normales se recalculan
  if (countTris(doc) > target * 1.5) {
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const p of mesh.listPrimitives()) {
        for (const sem of p.listSemantics()) if (sem === 'NORMAL' || sem.startsWith('TEXCOORD')) p.setAttribute(sem, null);
      }
    }
    await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: target / countTris(doc), error: 0.01, lockBorder: false }), normals({ overwrite: true }));
  }
  await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const after = countTris(doc);
  const { min, max } = bounds(doc);
  const dims = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map((v) => +v.toFixed(3));
  const bytes = await io.writeBinary(doc);
  fs.writeFileSync(path.join(OUT, `${key}.glb`), bytes);
  (models[`regalo_${num}`] ??= {})[kind] = { glb: `loot/${key}.glb`, dims, minY: +min[1].toFixed(3) };
  console.log(`✔ ${key.padEnd(18)} ${f}: ${before} -> ${after} triángulos, ${dims.join(' x ')} m, ${Math.round(bytes.length / 1024)} KB`);
}

const complete = Object.fromEntries(Object.entries(models).filter(([k, m]) => {
  if (m.cerrado && m.abierto) return true;
  console.log(`  ⚠ ${k}: falta el ${m.cerrado ? 'desarmado (…_en_planta_…)' : 'armado (…_ensamblado_…)'}; no entra al juego`);
  return false;
}));
const lines = [
  '// shared/regalos.data.js',
  '// GENERADO por tools/bake_regalos.mjs (npm run regalos). No editar a mano.',
  '// Regalos del botín ("Modelos 3D/Elementos 3D/Evento Navidad/Regalos"): cerrado (armado) y abierto (las piezas',
  '// desarmadas en el piso). dims = tamaño en metros (x, y, z); los dos se dibujan a su tamaño real.',
  '// @ts-check',
  '',
  '/** @type {Readonly<Record<string, { cerrado: { glb: string, dims: number[], minY: number }, abierto: { glb: string, dims: number[], minY: number } }>>} */',
  `export const REGALOS = Object.freeze(${JSON.stringify(complete, null, 2)});`,
  ''
];
fs.writeFileSync(DATA, lines.join('\n'));
console.log(`-> ${path.relative(ROOT, DATA)} (${Object.keys(complete).length} regalos)`);
