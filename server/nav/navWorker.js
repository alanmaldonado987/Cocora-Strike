// server/nav/navWorker.js
// Hilo aparte que construye la malla de navegación de un mapa a partir de su semilla y su mapa (Cocora o el Gran
// Malecón; ~9 s de Recast en Cocora, que en el hilo principal congelarían la partida). Devuelve la malla serializada
// (exportNavMesh) para importarla allí.

import { parentPort } from 'node:worker_threads';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { init as initRecast, exportNavMesh } from '@recast-navigation/core';
import { generateTiledNavMesh } from '@recast-navigation/generators';
import { generateMap, initPhysicsEngine } from '../../shared/mapData.js';
import { buildNavGeometry, buildNavConfig, navAgentFor } from './navGeometry.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let ready = null;
function ensureReady() {
  ready ??= Promise.all([
    initRecast(),
    initPhysicsEngine({ loadAsset: (rel) => fs.readFile(path.join(ROOT_DIR, 'client', 'assets', 'models', rel)) })
  ]);
  return ready;
}

parentPort.on('message', async ({ seed, mapId = 'cocora' }) => {
  const t0 = performance.now();
  try {
    await ensureReady();
    const map = generateMap(seed, mapId);
    const geo = buildNavGeometry(map);
    const result = generateTiledNavMesh(geo.positions, geo.indices, buildNavConfig(navAgentFor(map)));
    if (!result.success) throw new Error(result.error || 'Recast no generó la malla');
    // Copia propia: el resultado puede ser una vista de la memoria WASM (no se debe transferir)
    const data = exportNavMesh(result.navMesh).slice();
    result.navMesh.destroy();
    parentPort.postMessage({ seed, mapId, data, ms: performance.now() - t0, stats: geo.stats }, [data.buffer]);
  } catch (err) {
    parentPort.postMessage({ seed, mapId, error: String(err?.message || err) });
  }
});
