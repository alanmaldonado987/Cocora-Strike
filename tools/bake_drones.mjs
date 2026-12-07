// tools/bake_drones.mjs
// Hornea los drones de "Modelos 3D/Elementos 3D/Evento Navidad/Dron UV" (npm run drones):
//   atlas-x1.glb               -> client/assets/models/vehicles/dron_atlas.glb  (cuadricóptero de reconocimiento)
//   uav_halcon_navidad_2026.glb -> client/assets/models/vehicles/dron_halcon.glb (avión no tripulado con misiles y bombas)
// Las piezas que el juego mueve o esconde quedan separadas y con nombre ("<grupo>__<pieza>"): las hélices (giran) y, en el
// Halcón, cada misil y bomba (desaparecen al dispararlos). Todo lo demás se aplana, se junta por material, se
// simplifica y se comprime con meshopt.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'Modelos 3D', 'Elementos 3D', 'Evento Navidad', 'Dron UV');
const OUT = path.join(ROOT, 'client', 'assets', 'models', 'vehicles');

/** Drones: archivo de origen, clave en el juego, piezas que se conservan separadas y triángulos máximos. */
const DRONES = [
  { file: 'atlas-x1.glb', key: 'dron_atlas', keep: /^H[ée]lice_/, maxTris: 14000 },
  { file: 'uav_halcon_navidad_2026.glb', key: 'dron_halcon', keep: /^(rotor_helice|misil_\d|bomba_)/, maxTris: 18000 }
];

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .setLogger({ debug() {}, info() {}, warn: console.warn, error: console.error })
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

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

fs.mkdirSync(OUT, { recursive: true });
for (const d of DRONES) {
  const src = path.join(SRC, d.file);
  if (!fs.existsSync(src)) {
    console.log(`  (falta ${d.file}: ${d.key} no se hornea)`);
    continue;
  }
  const doc = await io.read(src);
  const before = countTris(doc);
  // Piezas que se conservan: cada malla de su subárbol se llama "<grupo>__<pieza>"; el resto queda sin nombre (se junta)
  const kept = new Set();
  const mark = (node, group) => {
    if (node.getMesh()) {
      node.setName(`${group}__${node.getName() || 'pieza'}`);
      kept.add(node);
    }
    for (const c of node.listChildren()) mark(c, group);
  };
  for (const node of doc.getRoot().listNodes()) {
    if (d.keep.test(node.getName()) && !kept.has(node) && !node.getName().includes('__')) mark(node, node.getName());
  }
  for (const node of doc.getRoot().listNodes()) if (node.getMesh() && !kept.has(node)) node.setName('');
  await doc.transform(flatten(), join({ keepNamed: true }), weld());
  for (const error of [0.005, 0.01, 0.02]) {
    const now = countTris(doc);
    if (now <= d.maxTris * 1.2) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: d.maxTris / now, error, lockBorder: false }));
  }
  await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const bytes = await io.writeBinary(doc);
  fs.writeFileSync(path.join(OUT, `${d.key}.glb`), bytes);
  const groups = new Set([...kept].map((n) => n.getName().split('__')[0]));
  console.log(`✔ ${d.key.padEnd(12)} ${d.file}: ${before} -> ${countTris(doc)} triángulos, ${doc.getRoot().listMaterials().length} materiales, ` +
    `${groups.size} piezas sueltas, ${Math.round(bytes.length / 1024)} KB`);
}
