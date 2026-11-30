// server/nav/navService.js
// Mallas de navegación por semilla de mapa: se piden al hilo de construcción (navWorker.js) apenas se conoce la
// semilla (en la sala, para la próxima partida) y se consultan desde la IA de los bots. Mientras una malla no está
// lista, getNav() devuelve null y los bots se mueven con su esquiva local de siempre.

import { Worker } from 'node:worker_threads';
import { init as initRecast, importNavMesh, NavMeshQuery } from '@recast-navigation/core';

const HALF_EXTENTS = { x: 3, y: 6, z: 3 };
const KEEP_NAVS = 2;

export class NavService {
  constructor({ workerUrl = new URL('./navWorker.js', import.meta.url), log = console } = {}) {
    this.workerUrl = workerUrl;
    this.log = log;
    this.worker = null;
    /** @type {Map<number, { status: 'pending'|'ready'|'failed', nav?: any, promise?: Promise<any> }>} */
    this.bySeed = new Map();
    this.waiters = new Map();
    this.recastReady = initRecast().catch((err) => {
      this.log.warn?.('[nav] Recast no disponible:', err?.message || err);
      return null;
    });
  }

  _ensureWorker() {
    if (this.worker) return this.worker;
    this.worker = new Worker(this.workerUrl);
    this.worker.unref(); // no mantiene vivo el proceso
    this.worker.on('message', (msg) => this._onMessage(msg));
    this.worker.on('error', (err) => {
      this.log.warn?.('[nav] el hilo de navegación falló:', err?.message || err);
      for (const [seed, entry] of this.bySeed) if (entry.status === 'pending') this._settle(seed, null);
      this.worker = null;
    });
    return this.worker;
  }

  async _onMessage(msg) {
    if (msg.error || !msg.data) {
      this.log.warn?.(`[nav] sin malla para la semilla ${msg.seed}: ${msg.error}`);
      this._settle(msg.seed, null);
      return;
    }
    await this.recastReady;
    try {
      // (importNavMesh devuelve solo { navMesh }, aunque sus tipos declaren success)
      const { navMesh } = importNavMesh(new Uint8Array(msg.data));
      if (!navMesh) throw new Error('importNavMesh falló');
      const nav = { seed: msg.seed, navMesh, query: new NavMeshQuery(navMesh), buildMs: msg.ms, stats: msg.stats };
      this.log.info?.(`[nav] malla de la semilla ${msg.seed} lista en ${Math.round(msg.ms)} ms`);
      this._settle(msg.seed, nav);
    } catch (err) {
      this.log.warn?.('[nav]', err?.message || err);
      this._settle(msg.seed, null);
    }
  }

  _settle(seed, nav) {
    const entry = this.bySeed.get(seed);
    if (!entry) {
      nav?.query?.destroy?.();
      nav?.navMesh?.destroy?.();
      return;
    }
    entry.status = nav ? 'ready' : 'failed';
    entry.nav = nav;
    const w = this.waiters.get(seed);
    this.waiters.delete(seed);
    w?.(nav);
  }

  /** Pide (una vez) la malla del mapa de esa semilla. Devuelve una promesa con la malla o null. */
  request(seed) {
    let entry = this.bySeed.get(seed);
    if (entry) return entry.promise;
    entry = { status: 'pending' };
    entry.promise = new Promise((resolve) => this.waiters.set(seed, resolve));
    this.bySeed.set(seed, entry);
    this._prune(seed);
    try {
      this._ensureWorker().postMessage({ seed });
    } catch (err) {
      this.log.warn?.('[nav] no se pudo iniciar el hilo:', err?.message || err);
      this._settle(seed, null);
    }
    return entry.promise;
  }

  /** Malla lista para esa semilla, o null (aún construyéndose o sin malla). */
  getNav(seed) {
    const entry = this.bySeed.get(seed);
    return entry && entry.status === 'ready' ? entry.nav : null;
  }

  _prune(keepSeed) {
    if (this.bySeed.size <= KEEP_NAVS) return;
    for (const [seed, entry] of this.bySeed) {
      if (this.bySeed.size <= KEEP_NAVS) break;
      if (seed === keepSeed || entry.status === 'pending') continue;
      entry.nav?.query?.destroy?.();
      entry.nav?.navMesh?.destroy?.();
      this.bySeed.delete(seed);
    }
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
  }
}

/**
 * Ruta (esquinas) entre dos puntos sobre la malla, o null si no hay. out: arreglo de {x, y, z} reutilizable.
 * @param {any} nav
 */
export function computeNavPath(nav, from, to, out = []) {
  if (!nav) return null;
  const r = nav.query.computePath(from, to, { halfExtents: HALF_EXTENTS, maxPathPolys: 512 });
  if (!r.success || r.path.length === 0) return null;
  out.length = 0;
  for (const p of r.path) out.push({ x: p.x, y: p.y, z: p.z });
  return out;
}
