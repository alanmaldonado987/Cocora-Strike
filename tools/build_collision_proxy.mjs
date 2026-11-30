// tools/build_collision_proxy.mjs
// Genera shared/map/eraCollisionProxy.data.js: las cajas de colisión para el MOVIMIENTO de cada edificación de época,
// a partir de su GLB en client/assets/models/structures (misma normalización que el cliente). Ejecutar de nuevo
// cuando cambie un modelo: npm run build:collision. test/eraCollisionProxy.test.js avisa si los datos no coinciden
// con los GLB actuales.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ERA_STRUCTURE_MODELS } from '../shared/map/eraStructures.js';
import { readGlbTriangles, normalizeLikeCocoraTemplate, simplifyForCollision, ensureGlbDecoder } from '../shared/physics/glbMesh.js';

await ensureGlbDecoder();
import { buildCollisionProxy } from '../shared/physics/collisionProxy.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Celda de 25 cm, niveles de 15 cm y huecos verticales de hasta 30 cm rellenos (marcos, molduras)
export const PROXY_GRID = Object.freeze({ cell: 0.25, yStep: 0.15, gap: 2 });
// Misma simplificación que la malla de Rapier (shared/physics/rapierWorld.js, ERA_COLLISION_CELL)
const SIMPLIFY_CELL = 0.12;

const models = {};
let total = 0;
for (const [key, spec] of Object.entries(ERA_STRUCTURE_MODELS)) {
  const bytes = await fs.readFile(path.join(ROOT, 'client/assets/models/structures', `${key}.glb`));
  const mesh = simplifyForCollision(normalizeLikeCocoraTemplate(readGlbTriangles(bytes), spec.size), SIMPLIFY_CELL);
  const boxes = buildCollisionProxy(mesh, PROXY_GRID);
  models[key] = { glb: crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16), boxes };
  total += boxes.length / 6;
  console.log(`${key.padEnd(14)} ${String(boxes.length / 6).padStart(5)} cajas`);
}

const lines = [
  '// shared/map/eraCollisionProxy.data.js',
  '// GENERADO por tools/build_collision_proxy.mjs (npm run build:collision). No editar a mano.',
  '// Cajas de colisión para el movimiento de cada edificación de época: [ix0, ix1, iy0, iy1, iz0, iz1, ...] en celdas',
  '// de `cell` m y niveles de `yStep` m, en el espacio normalizado del modelo (ver shared/physics/collisionProxy.js).',
  '// `glb`: huella del archivo de origen; test/eraCollisionProxy.test.js comprueba que siga coincidiendo.',
  '// @ts-check',
  '',
  '/** @type {Readonly<{ cell: number, yStep: number, gap: number, models: Record<string, { glb: string, boxes: number[] }> }>} */',
  'export const ERA_COLLISION_PROXY = Object.freeze({',
  `  cell: ${PROXY_GRID.cell},`,
  `  yStep: ${PROXY_GRID.yStep},`,
  `  gap: ${PROXY_GRID.gap},`,
  '  models: {'
];
const keys = Object.keys(models);
keys.forEach((key, i) => {
  lines.push(`    ${key}: { glb: '${models[key].glb}', boxes: [${models[key].boxes.join(',')}] }${i < keys.length - 1 ? ',' : ''}`);
});
lines.push('  }', '});', '');
await fs.writeFile(path.join(ROOT, 'shared/map/eraCollisionProxy.data.js'), lines.join('\n'));
console.log(`total: ${total} cajas -> shared/map/eraCollisionProxy.data.js`);
