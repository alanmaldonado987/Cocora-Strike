// tools/bake_scenarios.mjs
// Escenarios pequeños del modo Resurgimiento (docs/ESCENARIOS.md): toma los GLB de
// "Modelos 3D/Elementos 3D/Escenarios/<escenario>/" y escribe
//   client/assets/models/scenarios/<escenario>/<escenario>.glb  un solo GLB con un nodo por modelo (nombre = clave),
//                                                                 ya escalado a metros, base en y = 0 y centrado en XZ
//   shared/map/scenarios/<Escenario>.data.js                      medidas y cajas de colisión de cada modelo
// Uso: npm run escenarios
//
// Cajas de colisión: se miran solo los triángulos que bajan de FOOT_H (lo que toca el suelo: paredes, troncos,
// postes) en una rejilla de CELL m; esa huella se cubre con pocas cajas (coverCells). La altura de cada caja es la del punto más alto del modelo dentro de
// ella. Lo que no levanta de SKIP_H (caminos, entradas de garaje) no lleva colisión.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, meshopt, prune, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readGlbTriangles, ensureGlbDecoder } from '../shared/physics/glbMesh.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Escenarios: carpeta de origen, escala del kit y nombre del archivo de datos. */
export const SCENARIOS = Object.freeze({
  pueblo_atomico: Object.freeze({
    src: 'Modelos 3D/Elementos 3D/Escenarios/pueblo_atomico',
    scale: 10,
    data: 'shared/map/scenarios/puebloAtomico.data.js',
    exportName: 'PUEBLO_ATOMICO_MODELS'
  }),
  // Contenedores del City Kit Industrial de Kenney (CC0): a escala 7 miden 2,7 × 2,5 × 5,7 m (de 20 pies)
  carguero: Object.freeze({
    src: 'Modelos 3D/Elementos 3D/Escenarios/carguero',
    scale: 7,
    data: 'shared/map/scenarios/carguero.data.js',
    exportName: 'CARGUERO_MODELS',
    // Bloques macizos: una caja con todo el modelo (no la huella al 90 % de las casas)
    solidBounds: true
  })
});

const CELL = 0.5;
const FOOT_H = 1.5;
const SKIP_H = 0.3;
const MAX_BOXES = 6;
const MIN_CELLS = 4;

/**
 * Cajas que cubren las celdas ocupadas: el mayor rectángulo de celdas ocupadas aún sin cubrir, una y otra vez, hasta
 * cubrir el 90 % o llegar a maxBoxes (una casa sale en 1–2 cajas; una cerca alrededor de un patio, en sus 3–4 tramos
 * finos, no en una caja maciza que tapa el patio). Restos de menos de MIN_CELLS celdas se ignoran.
 * @param {boolean[][]} occ occ[i][k], i en X, k en Z
 * @returns {number[][]} [i0, k0, i1, k1] inclusivos
 */
export function coverCells(occ, maxBoxes = MAX_BOXES) {
  const nx = occ.length, nz = occ[0].length;
  const free = occ.map((row) => row.slice());
  let total = 0;
  for (const row of occ) for (const c of row) if (c) total++;
  let left = total;
  const out = [];
  while (out.length < maxBoxes && left > total * 0.1) {
    // Mayor rectángulo de celdas libres (histograma por columnas de Z)
    const h = new Array(nz).fill(0);
    let best = null;
    for (let i = 0; i < nx; i++) {
      for (let k = 0; k < nz; k++) h[k] = free[i][k] ? h[k] + 1 : 0;
      const st = [];
      for (let k = 0; k <= nz; k++) {
        const cur = k < nz ? h[k] : 0;
        let start = k;
        while (st.length && st[st.length - 1][1] >= cur) {
          const [s, hh] = st.pop();
          const area = hh * (k - s);
          if (hh > 0 && (!best || area > best.area)) best = { area, r: [i - hh + 1, s, i, k - 1] };
          start = s;
        }
        st.push([start, cur]);
      }
    }
    if (!best || best.area < MIN_CELLS) break;
    const [i0, k0, i1, k1] = best.r;
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) free[i][k] = false;
    left -= best.area;
    out.push(best.r);
  }
  return out;
}

/**
 * Medidas y cajas de un modelo a partir de su malla de triángulos (glbMesh.js; ya centrada en XZ, base en y = 0).
 * @param {{ positions: ArrayLike<number>, indices: ArrayLike<number> }} mesh
 */
export function measureModel({ positions: P, indices: I }) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) {
    x0 = Math.min(x0, P[i]); y0 = Math.min(y0, P[i + 1]); z0 = Math.min(z0, P[i + 2]);
    x1 = Math.max(x1, P[i]); y1 = Math.max(y1, P[i + 1]); z1 = Math.max(z1, P[i + 2]);
  }
  const dims = [x1 - x0, y1 - y0, z1 - z0];
  if (dims[1] < SKIP_H) return { dims, boxes: [] };
  const nx = Math.max(1, Math.ceil(dims[0] / CELL)), nz = Math.max(1, Math.ceil(dims[2] / CELL));
  const occ = Array.from({ length: nx }, () => new Array(nz).fill(false));
  const top = Array.from({ length: nx }, () => new Array(nz).fill(0));
  const cellX = (x) => Math.min(nx - 1, Math.max(0, Math.floor((x - x0) / CELL)));
  const cellZ = (z) => Math.min(nz - 1, Math.max(0, Math.floor((z - z0) / CELL)));
  for (let f = 0; f + 2 < I.length; f += 3) {
    const a = I[f] * 3, b = I[f + 1] * 3, c = I[f + 2] * 3;
    const tx0 = Math.min(P[a], P[b], P[c]), tx1 = Math.max(P[a], P[b], P[c]);
    const tz0 = Math.min(P[a + 2], P[b + 2], P[c + 2]), tz1 = Math.max(P[a + 2], P[b + 2], P[c + 2]);
    const ty0 = Math.min(P[a + 1], P[b + 1], P[c + 1]), ty1 = Math.max(P[a + 1], P[b + 1], P[c + 1]);
    for (let i = cellX(tx0); i <= cellX(tx1); i++) for (let k = cellZ(tz0); k <= cellZ(tz1); k++) {
      if (ty0 - y0 < FOOT_H) occ[i][k] = true;
      top[i][k] = Math.max(top[i][k], ty1 - y0);
    }
  }
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const boxes = coverCells(occ).map(([i0, k0, i1, k1]) => {
    let h = 0;
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) h = Math.max(h, top[i][k]);
    return [
      r3(Math.max(x0, x0 + i0 * CELL)), 0, r3(Math.max(z0, z0 + k0 * CELL)),
      r3(Math.min(x1, x0 + (i1 + 1) * CELL)), r3(Math.min(dims[1], h)), r3(Math.min(z1, z0 + (k1 + 1) * CELL))
    ];
  });
  return { dims: dims.map(r3), boxes };
}

async function bake(id, cfg, io) {
  const srcDir = path.join(ROOT, cfg.src);
  const files = (await fs.readdir(srcDir)).filter((f) => f.toLowerCase().endsWith('.glb')).sort();
  const out = new Document();
  const scene = out.createScene(id);
  const models = {};
  for (const f of files) {
    const key = f.replace(/\.glb$/i, '');
    const file = path.join(srcDir, f);
    // Triángulos en metros (la misma lectura de GLB que el proxy de colisión), recentrados: base en y = 0, centro en XZ
    const read = readGlbTriangles(await fs.readFile(file));
    // A doble precisión antes de escalar: en Float32 la escala corre los bordes de las celdas de 0,5 m
    const P = Float64Array.from(read.positions, (v) => v * cfg.scale);
    const mesh = { positions: P, indices: read.indices };
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) {
      x0 = Math.min(x0, P[i]); y0 = Math.min(y0, P[i + 1]); z0 = Math.min(z0, P[i + 2]);
      x1 = Math.max(x1, P[i]); z1 = Math.max(z1, P[i + 2]);
    }
    const off = [-(x0 + x1) / 2, -y0, -(z0 + z1) / 2];
    for (let i = 0; i < P.length; i += 3) { P[i] += off[0]; P[i + 1] += off[1]; P[i + 2] += off[2]; }
    const measured = measureModel(mesh);
    const { dims } = measured;
    const boxes = cfg.solidBounds ? [[-dims[0] / 2, 0, -dims[2] / 2, dims[0] / 2, dims[1], dims[2] / 2].map((v) => Math.round(v * 1000) / 1000)] : measured.boxes;
    // El modelo entra al documento con mergeDocuments (gltf-transform) y sus nodos raíz van bajo un nodo con el nombre
    // de la clave, que lleva la escala y el recentrado (en metros)
    const src = await io.read(file);
    const srcScene = src.getRoot().listScenes()[0];
    const copied = /** @type {any} */ (mergeDocuments(out, src).get(srcScene));
    const holder = out.createNode(key).setScale([cfg.scale, cfg.scale, cfg.scale]).setTranslation(off);
    for (const n of copied.listChildren()) holder.addChild(n);
    copied.dispose();
    scene.addChild(holder);
    models[key] = { file: `${id}.glb`, node: key, dims, boxes };
  }
  await out.transform(unpartition(), weld(), prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const outDir = path.join(ROOT, 'client/assets/models/scenarios', id);
  await fs.mkdir(outDir, { recursive: true });
  await io.write(path.join(outDir, `${id}.glb`), out);
  const header = `// ${cfg.data}\n// GENERADO por tools/bake_scenarios.mjs (npm run escenarios). No editar a mano.\n` +
    `// Modelos del escenario «${id}» en client/assets/models/scenarios/${id}/${id}.glb (un nodo por clave): dims = tamaño\n` +
    `// en metros (x, y, z; base en y = 0, centrado en XZ); boxes = cajas de colisión [x0, y0, z0, x1, y1, z1] en esas\n` +
    `// coordenadas (vacío: sin colisión, como caminos y entradas).\n// @ts-check\n\n` +
    `/** @type {Readonly<Record<string, { file: string, node: string, dims: number[], boxes: number[][] }>>} */\n`;
  await fs.writeFile(path.join(ROOT, cfg.data), `${header}export const ${cfg.exportName} = Object.freeze(${JSON.stringify(models, null, 1)});\n`);
  console.log(`${id}: ${files.length} modelos -> ${path.relative(ROOT, outDir)}/${id}.glb y ${cfg.data}`);
}

async function main() {
  await ensureGlbDecoder();
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  for (const [id, cfg] of Object.entries(SCENARIOS)) await bake(id, cfg, io);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
