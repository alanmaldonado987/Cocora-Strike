// server/nav/navService.js
// Mallas de navegación por mapa y semilla: se piden al hilo de construcción (navWorker.js) apenas se conocen (en la
// sala, para la próxima partida) y se consultan desde la IA de los bots. Mientras una malla no está lista, getNav()
// devuelve null y los bots se mueven con su esquiva local de siempre. La llave lleva el mapa: con la misma semilla
// el Valle del Cocora y el Gran Malecón son mundos distintos (antes el Malecón usaba la malla del Cocora).

import { Worker } from 'node:worker_threads';
import { init as initRecast, importNavMesh, NavMeshQuery } from '@recast-navigation/core';
import { sanitizeMapId, mapKey } from '../../shared/maps.js';

const HALF_EXTENTS = { x: 3, y: 6, z: 3 };
const KEEP_NAVS = 2;

/** Llave de una malla: mapa (saneado) y semilla. */
export function navKey(seed, mapId = 'cocora') {
  return mapKey(seed, mapId);
}

export class NavService {
  constructor({ workerUrl = new URL('./navWorker.js', import.meta.url), log = console } = {}) {
    this.workerUrl = workerUrl;
    this.log = log;
    this.worker = null;
    /** Por navKey(seed, mapId) @type {Map<string, { status: 'pending'|'ready'|'failed', nav?: any, promise?: Promise<any> }>} */
    this.byKey = new Map();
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
      for (const [key, entry] of this.byKey) if (entry.status === 'pending') this._settle(key, null);
      this.worker = null;
    });
    return this.worker;
  }

  async _onMessage(msg) {
    // Con `node --watch` (npm run dev) el hilo también manda un aviso por cada módulo que importa: no son mallas
    if (!Number.isInteger(msg?.seed)) return;
    const key = navKey(msg.seed, msg.mapId);
    if (msg.error || !msg.data) {
      this.log.warn?.(`[nav] sin malla para ${key}: ${msg.error}`);
      this._settle(key, null);
      return;
    }
    await this.recastReady;
    try {
      // (importNavMesh devuelve solo { navMesh }, aunque sus tipos declaren success)
      const { navMesh } = importNavMesh(new Uint8Array(msg.data));
      if (!navMesh) throw new Error('importNavMesh falló');
      const nav = { seed: msg.seed, mapId: sanitizeMapId(msg.mapId), navMesh, query: new NavMeshQuery(navMesh), buildMs: msg.ms, stats: msg.stats };
      this.log.info?.(`[nav] malla de ${key} lista en ${Math.round(msg.ms)} ms`);
      this._settle(key, nav);
    } catch (err) {
      this.log.warn?.('[nav]', err?.message || err);
      this._settle(key, null);
    }
  }

  _settle(key, nav) {
    const entry = this.byKey.get(key);
    if (!entry) {
      nav?.query?.destroy?.();
      nav?.navMesh?.destroy?.();
      return;
    }
    entry.status = nav ? 'ready' : 'failed';
    entry.nav = nav;
    const w = this.waiters.get(key);
    this.waiters.delete(key);
    w?.(nav);
  }

  /** Pide (una vez) la malla de ese mapa con esa semilla. Devuelve una promesa con la malla o null. */
  request(seed, mapId = 'cocora') {
    const key = navKey(seed, mapId);
    let entry = this.byKey.get(key);
    if (entry) return entry.promise;
    entry = { status: 'pending' };
    entry.promise = new Promise((resolve) => this.waiters.set(key, resolve));
    this.byKey.set(key, entry);
    this._prune(key);
    try {
      this._ensureWorker().postMessage({ seed, mapId: sanitizeMapId(mapId) });
    } catch (err) {
      this.log.warn?.('[nav] no se pudo iniciar el hilo:', err?.message || err);
      this._settle(key, null);
    }
    return entry.promise;
  }

  /** Malla lista para ese mapa y semilla, o null (aún construyéndose o sin malla). */
  getNav(seed, mapId = 'cocora') {
    const entry = this.byKey.get(navKey(seed, mapId));
    return entry && entry.status === 'ready' ? entry.nav : null;
  }

  _prune(keepKey) {
    if (this.byKey.size <= KEEP_NAVS) return;
    for (const [key, entry] of this.byKey) {
      if (this.byKey.size <= KEEP_NAVS) break;
      if (key === keepKey || entry.status === 'pending') continue;
      entry.nav?.query?.destroy?.();
      entry.nav?.navMesh?.destroy?.();
      this.byKey.delete(key);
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
