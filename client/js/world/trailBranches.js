// client/js/world/trailBranches.js
// Ramales de camino del Valle del Cocora (solo dibujo, pintados en el suelo): unen la puerta principal de cada casa
// destructible y las dos orillas de puentes y vados con el sendero o la plaza más cercanos. El trazado rodea agua, muros,
// rocas y árboles. También completa los senderos del mapa donde la arena del río o un cafetal les borró la tierra. No cambia la superficie del mapa (pisadas, choques) ni llama a su rng().

import { CELL_SIZE, GRID_SIZE, SURFACE, WORLD_HALF, getWaterProfileAt } from '/shared/mapData.js';

/** Media anchura con barro pleno y hasta dónde se deshace en el pasto (m). */
const BRANCH = Object.freeze({ core: 1.0, fade: 2.7 });
const TRAIL = Object.freeze({ core: 2.2, fade: 4.2 });
/** Empedrado desde la puerta: pleno y hasta dónde pasa a tierra (m de recorrido). */
const PAVED = 5;
const PAVED_END = 9;
/** Hueco máximo entre dos puntas de sendero que se unen (m). */
const JOIN_MAX = 36;
const N = GRID_SIZE + 1;
/** Resolución del dibujo: 1 m. */
const SIZE = WORLD_HALF * 2 + 1;

const isPath = (s) => s === SURFACE.DIRT_TRAIL || s === SURFACE.TOWN_COBBLESTONE;

function isWater(x, z) {
  const w = getWaterProfileAt(x, z);
  return w.active && w.distFromEdge < 0.8;
}

/** Puerta principal: la hoja (no contraventana ni balcón) que da al frente de la casa. */
export function frontDoor(map, house) {
  const fx = Math.sin(house.rotY);
  const fz = Math.cos(house.rotY);
  let best = null;
  let score = -Infinity;
  for (const d of map.doors) {
    if (d.house !== house.id || d.shutter || d.isBalcony) continue;
    const s = (d.x - house.x) * fx + (d.z - house.z) * fz - Math.abs(-(d.x - house.x) * fz + (d.z - house.z) * fx) * 0.2;
    if (s > score) {
      score = s;
      best = d;
    }
  }
  return best && { x: best.x, z: best.z, fx, fz };
}

/** Coste extra de pisar una casilla, o Infinity si no se puede (agua, muros, casas). */
function cellCost(map, x, z) {
  const water = getWaterProfileAt(x, z);
  if (water.active && water.distFromEdge < 1.5) return Infinity;
  if (built(map, x, z)) return Infinity;
  return map.getSlopeAt(x, z) * 5 + (map.exclusion.canPlace(x, z, 0.9) ? 0 : 1.6) + (water.active && water.distFromEdge < 7 ? 0.6 : 0);
}

const _footprints = new WeakMap();
/** Planta de cada casa, sacada de sus puertas y ventanas: por dentro el piso va al nivel del suelo y no cuenta como muro. */
function footprints(map) {
  let out = _footprints.get(map);
  if (!out) {
    out = (map.destructibleHouses || []).map((h) => {
      const at = [...map.doors, ...map.windows].filter((o) => o.house === h.id);
      const xs = [h.x - 2, h.x + 2, ...at.map((o) => o.x)];
      const zs = [h.z - 2, h.z + 2, ...at.map((o) => o.z)];
      return [Math.min(...xs) - 0.2, Math.max(...xs) + 0.2, Math.min(...zs) - 0.2, Math.max(...zs) + 0.2];
    });
    _footprints.set(map, out);
  }
  return out;
}

/** ¿Hay una casa o algo construido encima del suelo en ese punto? */
function built(map, x, z) {
  for (const [x0, x1, z0, z1] of footprints(map)) if (x > x0 && x < x1 && z > z0 && z < z1) return true;
  const h = map.getTerrainHeightAt(x, z);
  return map.getFloorBelowY(x, h + 2.5, z) > h + 0.45;
}

/** ¿Se puede ir en línea recta de p a q sin cruzar una casa, un muro o el agua? */
function clearLine(map, p, q) {
  const n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.8);
  for (let i = 1; i <= n; i++) {
    const x = p.x + ((q.x - p.x) * i) / n;
    const z = p.z + ((q.z - p.z) * i) / n;
    if (built(map, x, z) || isWater(x, z)) return false;
  }
  return true;
}

/** Coste por casilla ya calculado (varias rutas pasan por las mismas). */
const _costs = new WeakMap();

/** Camino más barato (Dijkstra en la rejilla de 2 m) desde un punto hasta donde `arrived` diga que llegó. */
function routeTo(map, sx, sz, arrived) {
  let costs = _costs.get(map);
  if (!costs) _costs.set(map, (costs = new Map()));
  const cell = (v) => Math.max(0, Math.min(GRID_SIZE, Math.round((v + WORLD_HALF) / CELL_SIZE)));
  const world = (i) => i * CELL_SIZE - WORLD_HALF;
  const start = cell(sz) * N + cell(sx);
  const dist = new Map([[start, 0]]);
  const from = new Map();
  const done = new Set();
  const heap = [[0, start]];
  const push = (e) => {
    let i = heap.push(e) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let c = i * 2 + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[i][0] <= heap[c][0]) break;
        [heap[c], heap[i]] = [heap[i], heap[c]];
        i = c;
      }
    }
    return top;
  };
  while (heap.length && done.size < 14000) {
    const [d, at] = pop();
    if (done.has(at)) continue;
    done.add(at);
    const ix = at % N;
    const iz = (at - ix) / N;
    if (arrived(world(ix), world(iz), at)) {
      const pts = [];
      for (let k = at; k !== undefined; k = from.get(k)) pts.push({ x: world(k % N), z: world(Math.floor(k / N)) });
      return pts.reverse();
    }
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dz) || ix + dx < 8 || ix + dx > N - 9 || iz + dz < 8 || iz + dz > N - 9) continue;
        const to = (iz + dz) * N + ix + dx;
        if (done.has(to)) continue;
        let extra = costs.get(to);
        if (extra === undefined) costs.set(to, (extra = cellCost(map, world(ix + dx), world(iz + dz))));
        if (extra === Infinity) continue;
        const nd = d + Math.hypot(dx, dz) * (1 + extra);
        if (nd < (dist.get(to) ?? Infinity)) {
          dist.set(to, nd);
          from.set(to, at);
          push([nd, to]);
        }
      }
    }
  }
  return null;
}

/** Quita el zigzag de la rejilla (las puntas no se mueven). */
function smoothPath(map, pts) {
  let out = pts;
  for (let pass = 0; pass < 6; pass++) {
    const prev = out;
    out = prev.map((p, i) => {
      if (i === 0 || i === prev.length - 1) return p;
      const q = { x: (prev[i - 1].x + p.x * 2 + prev[i + 1].x) / 4, z: (prev[i - 1].z + p.z * 2 + prev[i + 1].z) / 4 };
      return built(map, q.x, q.z) ? p : q; // sin recortar esquinas de casas
    });
  }
  return out;
}

/** Centro del sendero más cercano (para que el ramal entre hasta el eje y no acabe en su orilla). */
function closestOnTrails(map, p, reach) {
  let best = null;
  let bd = reach;
  for (const [ax, az, bx, bz] of map.trailSegments) {
    const ux = bx - ax;
    const uz = bz - az;
    const t = Math.max(0, Math.min(1, ((p.x - ax) * ux + (p.z - az) * uz) / (ux * ux + uz * uz || 1)));
    const q = { x: ax + ux * t, z: az + uz * t };
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

/**
 * Uniones entre tramos del mapa que se quedan cortos al llegar a una meseta (POI): de punta a punta, las más cortas primero y
 * solo entre partes de la red que aún no estén unidas.
 */
function traceJoins(map) {
  const segs = map.trailSegments;
  const root = segs.map((_, i) => i);
  const find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
  const plaza = map.surfaceGrid;
  const inPlaza = (x, z) => plaza[Math.round((z + WORLD_HALF) / CELL_SIZE) * N + Math.round((x + WORLD_HALF) / CELL_SIZE)] === SURFACE.TOWN_COBBLESTONE;
  const ends = segs.flatMap(([ax, az, bx, bz], i) => [{ i, x: ax, z: az }, { i, x: bx, z: bz }]);
  const inTown = ends.filter((e) => inPlaza(e.x, e.z));
  for (const e of inTown) root[find(e.i)] = find(inTown[0].i);
  const pairs = [];
  for (let a = 0; a < ends.length; a++) {
    for (let b = a + 1; b < ends.length; b++) {
      const d = Math.hypot(ends[a].x - ends[b].x, ends[a].z - ends[b].z);
      if (ends[a].i !== ends[b].i && d <= JOIN_MAX) pairs.push([d, ends[a], ends[b]]);
    }
  }
  const out = [];
  for (const [d, p, q] of pairs.sort((a, b) => a[0] - b[0])) {
    if (find(p.i) === find(q.i)) continue;
    const pts = d < 5 ? [] : routeTo(map, p.x, p.z, (x, z) => Math.hypot(x - q.x, z - q.z) < 2);
    if (!pts) continue;
    root[find(p.i)] = find(q.i);
    if (pts.length) out.push(smoothPath(map, [p, ...pts.slice(1, -1), q]));
  }
  return out;
}

/** Trazado de todos los ramales del mapa: puntos del recorrido y si empieza empedrado. */
export function traceTrailBranches(map, painted = () => false) {
  const out = [];
  const add = (name, lead, paved) => {
    const tail = routeTo(map, lead.at(-1).x, lead.at(-1).z, (x, z, cell) => isPath(map.surfaceGrid[cell]) || painted(x, z));
    if (!tail) return;
    const end = closestOnTrails(map, tail.at(-1), 6);
    const pts = smoothPath(map, [...lead, ...tail.slice(1), ...(end && clearLine(map, tail.at(-1), end) ? [end] : [])]);
    out.push({ name, paved, pts });
  };
  for (const h of map.destructibleHouses || []) {
    const d = frontDoor(map, h);
    // De la puerta, recto hacia afuera antes de girar
    if (d) add(h.key, [0.4, 2, 3.6].map((k) => ({ x: d.x + d.fx * k, z: d.z + d.fz * k })), true);
  }
  for (const c of map.riverCrossings || []) {
    for (const side of [-1, 1]) {
      let x = c.x;
      // Primera casilla seca de esa orilla
      for (let k = 0; k < 40 && getWaterProfileAt(x, c.z).distFromEdge < 2.5; k++) x += side;
      add(`${c.type}${side < 0 ? '_oeste' : '_este'}`, [{ x, z: c.z }, { x: x + side * 2, z: c.z }], false);
    }
  }
  return out;
}

const _fields = new WeakMap();
const NONE = Object.freeze({ weight: 0, paved: 0 });

/** Pinta un recorrido en el dibujo: `width` da su ancho; `skip`, dónde no se pinta. */
function paintPath(f, pts, width, paved, skip) {
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1];
    const q = pts[i];
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const steps = Math.max(1, Math.ceil(len / 0.5));
    for (let s = 0; s <= steps; s++) {
      const x = p.x + ((q.x - p.x) * s) / steps;
      const z = p.z + ((q.z - p.z) * s) / steps;
      if (skip?.(x, z)) continue;
      const stone = paved ? Math.max(0, Math.min(1, (PAVED_END - run - (len * s) / steps) / (PAVED_END - PAVED))) : 0;
      for (let gz = Math.ceil(z - width.fade); gz <= z + width.fade; gz++) {
        for (let gx = Math.ceil(x - width.fade); gx <= x + width.fade; gx++) {
          if (Math.abs(gx) > WORLD_HALF || Math.abs(gz) > WORLD_HALF) continue;
          const t = Math.max(0, Math.min(1, (width.fade - Math.hypot(gx - x, gz - z)) / (width.fade - width.core)));
          const w = Math.round(t * t * (3 - 2 * t) * 255);
          const k = (gz + WORLD_HALF) * SIZE + gx + WORLD_HALF;
          if (w > f.weight[k]) f.weight[k] = w;
          if (w > 0) f.paved[k] = Math.max(f.paved[k], Math.round(stone * 255));
        }
      }
    }
    run += len;
  }
}

/** Dibujo de senderos y ramales por metro cuadrado (una vez por mapa). */
function fieldOf(map) {
  let f = _fields.get(map);
  if (f) return f;
  f = { weight: new Uint8Array(SIZE * SIZE), paved: new Uint8Array(SIZE * SIZE) };
  for (const [ax, az, bx, bz] of map.trailSegments) paintPath(f, [{ x: ax, z: az }, { x: bx, z: bz }], TRAIL, false, isWater);
  for (const pts of traceJoins(map)) paintPath(f, pts, TRAIL, false, isWater);
  const painted = (x, z) => f.weight[(Math.round(z) + WORLD_HALF) * SIZE + Math.round(x) + WORLD_HALF] > 128;
  for (const b of traceTrailBranches(map, painted)) paintPath(f, b.pts, BRANCH, b.paved);
  _fields.set(map, f);
  _costs.delete(map);
  return f;
}

/** Ramal en un punto: peso (0-1) y cuánto de él es empedrado (0-1). Solo en el Valle del Cocora. */
export function trailBranchAt(map, x, z) {
  if (map.mapId !== 'cocora' || !map.exclusion || !map.surfaceGrid) return NONE;
  const f = fieldOf(map);
  const ix = Math.round(x + WORLD_HALF);
  const iz = Math.round(z + WORLD_HALF);
  if (ix < 0 || iz < 0 || ix >= SIZE || iz >= SIZE) return NONE;
  const k = iz * SIZE + ix;
  return f.weight[k] ? { weight: f.weight[k] / 255, paved: f.paved[k] / 255 } : NONE;
}
