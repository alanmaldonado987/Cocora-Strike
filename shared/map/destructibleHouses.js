// shared/map/destructibleHouses.js
// Casas destructibles por fragmentos. Hay varios tipos (DH_TYPES): la casa de Salento (modelo Meshy
// structures/salento_destructible.glb) y las fincas de "Modelos 3D/Elementos 3D/Casas 3D" horneadas con
// tools/bake_casas_3d.mjs (finca_destructible, finca_modular_v1, finca_modular_v2). Cada casa se divide en una
// cuadrícula de fragmentos (la `grid` de su tipo): cada fragmento tiene sus cajas de colisión (el proxy voxelizado
// del GLB partido por la cuadrícula) y el cliente corta la malla por los mismos planos. Los disparos y las
// explosiones dañan los fragmentos; los que llegan a 0 se destruyen y los que quedan colgando sin apoyo hasta el
// suelo se caen también.
// La puerta tallada y las ventanas con postigos (también de Meshy) son puertas/ventanas normales del mapa
// (map.doors / map.windows, estilo 'meshy_salento'): se abren, se derriban y se rompen con la lógica de siempre.
// Cliente y servidor ejecutan este mismo código con la misma semilla.
// @ts-check

import { ERA_COLLISION_PROXY } from './eraCollisionProxy.data.js';
import { placeCollisionProxy } from '../physics/collisionProxy.js';
import { WATER_LEVEL } from '../config.js';
import { CASAS_3D } from './casas3d.data.js';

export const DESTRUCTIBLE_HOUSE_KEY = 'salento_destructible';
/** Lado mayor del modelo en metros (mismo valor que ERA_STRUCTURE_MODELS.salento_destructible.size). */
export const DESTRUCTIBLE_HOUSE_SIZE = 12;
/** Estilo de puertas y ventanas Meshy de estas casas (structures.js no las dibuja: las dibuja destructibleHouses). */
export const MESHY_OPENING_STYLE = 'meshy_salento';

/** Cuadrícula de fragmentos en coordenadas del modelo sin girar (base en y = 0, centrado en XZ). */
export const DH_GRID = Object.freeze({ x0: -6, y0: 0, z0: -5.85, sx: 2.0, sy: 1.95, sz: 1.95, nx: 6, ny: 4, nz: 6 });
export const DH_CELL_HP = 100;

/**
 * Huecos de la fachada (+Z del modelo). x, y: esquina inferior central; w, h: tamaño del hueco; z: plano de la
 * fachada. La malla de la casa se recorta ahí y se coloca el modelo Meshy de la puerta o la ventana.
 */
export const DH_OPENINGS = Object.freeze([
  { kind: 'door', x: -1.97, y: 0.33, w: 1.52, h: 2.0, z: 4.41 },
  { kind: 'window', x: -3.85, y: 1.0, w: 1.3, h: 0.9, z: 4.41 },
  { kind: 'window', x: 0.45, y: 1.0, w: 1.3, h: 0.9, z: 4.41 },
  { kind: 'window', x: 3.75, y: 1.0, w: 1.3, h: 0.9, z: 4.16 }
]);

/** [POI, tipo de casa]: junto a cada POI se levanta una casa destructible (una por entrada). */
const PLAN = [
  ['salento', DESTRUCTIBLE_HOUSE_KEY],
  ['salento', DESTRUCTIBLE_HOUSE_KEY],
  ['fincaPalma', DESTRUCTIBLE_HOUSE_KEY],
  ['bodegaRio', DESTRUCTIBLE_HOUSE_KEY],
  // Fincas de "Modelos 3D/Elementos 3D/Casas 3D"
  ['fincaOcaso', 'finca_destructible'],
  ['caserioEste', 'finca_modular_v1'],
  ['fincaPalma', 'finca_modular_v2'],
  ['puestoSur', 'finca_destructible'],
  ['lumberCamp', 'finca_modular_v1']
];

/**
 * Cuadrícula de fragmentos de ~2 m que cubre un modelo de tamaño dims (base en y = 0, centrado en XZ).
 * @param {number[]} dims
 */
function gridFor(dims) {
  const [w, h, d] = dims;
  const nx = Math.max(2, Math.round(w / 2));
  const ny = Math.max(2, Math.round(h / 2));
  const nz = Math.max(2, Math.round(d / 2));
  const r = (v) => Number(v.toFixed(4));
  return Object.freeze({ x0: r(-w / 2 - 0.05), y0: 0, z0: r(-d / 2 - 0.05), sx: r((w + 0.1) / nx), sy: r((h + 0.05) / ny), sz: r((d + 0.1) / nz), nx, ny, nz });
}

/** Volumen de daño de los disparos: fracción del daño del arma que recibe un fragmento por impacto. */
export const DH_BULLET_DAMAGE_MULT = 0.45;

/**
 * Tipos de casa destructible. size: lado mayor (m, igual que ERA_STRUCTURE_MODELS); dims: tamaño del modelo;
 * grid: cuadrícula de fragmentos; openings: huecos con puerta/ventana Meshy (solo la casa de Salento);
 * doors: hojas de puerta quitadas del modelo [x0, y0, z0, x1, y1, z1] donde se ponen puertas del juego.
 */
export const DH_TYPES = Object.freeze({
  [DESTRUCTIBLE_HOUSE_KEY]: Object.freeze({
    key: DESTRUCTIBLE_HOUSE_KEY,
    size: DESTRUCTIBLE_HOUSE_SIZE,
    dims: [12.0, 7.671, 11.692],
    grid: DH_GRID,
    openings: DH_OPENINGS,
    doors: [],
    doorStyle: MESHY_OPENING_STYLE
  }),
  ...Object.fromEntries(
    Object.entries(CASAS_3D).map(([key, c]) => [
      key,
      Object.freeze({
        key,
        size: Math.max(...c.dims),
        dims: c.dims,
        grid: gridFor(c.dims),
        openings: [],
        doors: c.doors,
        doorStyle: 'door_wood_panel'
      })
    ])
  )
});

/** Tipo de una casa (por su clave). */
export function dhTypeOf(h) {
  return DH_TYPES[h?.key] || DH_TYPES[DESTRUCTIBLE_HOUSE_KEY];
}

/** @param {number} ix @param {number} iy @param {number} iz */
export function dhCellIndex(ix, iy, iz, g = DH_GRID) {
  return (iy * g.nz + iz) * g.nx + ix;
}

/** @param {number} c @returns {[number, number, number]} */
export function dhCellCoords(c, g = DH_GRID) {
  const ix = c % g.nx;
  const rest = (c - ix) / g.nx;
  const iz = rest % g.nz;
  return [ix, (rest - iz) / g.nz, iz];
}

/** Celda (sin acotar) que contiene un punto local. */
export function dhCellOf(x, y, z, g = DH_GRID) {
  const ix = Math.min(g.nx - 1, Math.max(0, Math.floor((x - g.x0) / g.sx)));
  const iy = Math.min(g.ny - 1, Math.max(0, Math.floor((y - g.y0) / g.sy)));
  const iz = Math.min(g.nz - 1, Math.max(0, Math.floor((z - g.z0) / g.sz)));
  return dhCellIndex(ix, iy, iz, g);
}

/** Cuartos de vuelta (0..3) de un giro rotY. */
export function quarterOf(rotY) {
  return ((Math.round(rotY / (Math.PI / 2)) % 4) + 4) % 4;
}

/** Punto local -> mundo (giro por cuartos de vuelta, igual que rotation.y de three y placeCollisionProxy). */
export function dhLocalToWorld(h, x, y, z) {
  const q = quarterOf(h.rotY);
  let wx = x;
  let wz = z;
  if (q === 1) { wx = z; wz = -x; }
  else if (q === 2) { wx = -x; wz = -z; }
  else if (q === 3) { wx = -z; wz = x; }
  return { x: h.x + wx, y: h.y + y, z: h.z + wz };
}

/** Caja local [x0,x1,y0,y1,z0,z1] -> caja de mundo con el mismo giro. */
function boxToWorld(h, b) {
  const a = dhLocalToWorld(h, b[0], b[2], b[4]);
  const c = dhLocalToWorld(h, b[1], b[3], b[5]);
  return [Math.min(a.x, c.x), Math.max(a.x, c.x), a.y, c.y, Math.min(a.z, c.z), Math.max(a.z, c.z)];
}

/** Volumen local que se abre en la colisión para cada hueco (atraviesa el muro). */
export function openingCarveBox(o) {
  const y0 = o.kind === 'door' ? 0.3 : o.y;
  return [o.x - o.w * 0.5, o.x + o.w * 0.5, y0, o.y + o.h, o.z - 0.7, o.z + 0.7];
}

/** Resta la caja c de b; emite los trozos restantes. */
function subtract(b, c, emit) {
  if (c[1] <= b[0] || c[0] >= b[1] || c[3] <= b[2] || c[2] >= b[3] || c[5] <= b[4] || c[4] >= b[5]) {
    emit(b);
    return;
  }
  const y0 = b[2];
  const y1 = b[3];
  let [x0, x1, , , z0, z1] = b;
  if (c[0] > x0) { emit([x0, c[0], y0, y1, z0, z1]); x0 = c[0]; }
  if (c[1] < x1) { emit([c[1], x1, y0, y1, z0, z1]); x1 = c[1]; }
  if (c[4] > z0) { emit([x0, x1, y0, y1, z0, c[4]]); z0 = c[4]; }
  if (c[5] < z1) { emit([x0, x1, y0, y1, c[5], z1]); z1 = c[5]; }
  if (c[2] > y0) emit([x0, x1, y0, c[2], z0, z1]);
  if (c[3] < y1) emit([x0, x1, c[3], y1, z0, z1]);
}

/** Parte una caja local por los planos de la cuadrícula: devuelve [celda, caja] por trozo. */
function splitBoxByGrid(b, g = DH_GRID) {
  /** @type {Array<[number, number[]]>} */
  const out = [];
  const range = (lo, hi, o, s, n) => {
    const a = Math.max(0, Math.floor((lo - o) / s));
    const z = Math.min(n - 1, Math.floor((hi - o - 1e-6) / s));
    return [a, Math.max(a, z)];
  };
  const [ax, bx] = range(b[0], b[1], g.x0, g.sx, g.nx);
  const [ay, by] = range(b[2], b[3], g.y0, g.sy, g.ny);
  const [az, bz] = range(b[4], b[5], g.z0, g.sz, g.nz);
  for (let iy = ay; iy <= by; iy++) {
    const y0 = iy === ay ? b[2] : g.y0 + iy * g.sy;
    const y1 = iy === by ? b[3] : g.y0 + (iy + 1) * g.sy;
    for (let iz = az; iz <= bz; iz++) {
      const z0 = iz === az ? b[4] : g.z0 + iz * g.sz;
      const z1 = iz === bz ? b[5] : g.z0 + (iz + 1) * g.sz;
      for (let ix = ax; ix <= bx; ix++) {
        const x0 = ix === ax ? b[0] : g.x0 + ix * g.sx;
        const x1 = ix === bx ? b[1] : g.x0 + (ix + 1) * g.sx;
        if (x1 - x0 > 1e-4 && y1 - y0 > 1e-4 && z1 - z0 > 1e-4) out.push([dhCellIndex(ix, iy, iz, g), [x0, x1, y0, y1, z0, z1]]);
      }
    }
  }
  return out;
}

/**
 * Levanta las casas destructibles junto a sus POIs: nivela la parcela, registra las cajas de colisión por
 * fragmento y añade la puerta y las ventanas Meshy a ctx.doors / ctx.windows.
 * @param {any} ctx contexto de buildStructures
 */
export function placeDestructibleHouses(ctx) {
  const { colliders, exclusion, levelRectPlatform, getTerrainHeightAt, doors, windows } = ctx;
  /** @type {any[]} */
  const houses = [];
  let seed = ((ctx.seed ?? 1) * 2246822519 + 97) >>> 0;
  const rng = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (const [poiKey, typeKey] of PLAN) {
    const type = DH_TYPES[typeKey];
    const proxy = ERA_COLLISION_PROXY.models[typeKey];
    const poi = ctx[poiKey];
    if (!poi || !type || !proxy) continue;
    const halfW = type.dims[0] * 0.5;
    const halfD = type.dims[2] * 0.5;
    const carves = type.openings.map(openingCarveBox);
    const quarter = Math.floor(rng() * 4);
    const rotY = quarter * (Math.PI / 2);
    const halfX = quarter % 2 === 0 ? halfW : halfD;
    const halfZ = quarter % 2 === 0 ? halfD : halfW;
    const reach = Math.hypot(halfX, halfZ) + 1.5;
    const startAng = rng() * Math.PI * 2;
    let spot = null;
    for (let ring = 0; ring < 6 && !spot; ring++) {
      const r = poi.radius * 0.7 + reach + ring * 6;
      for (let k = 0; k < 16 && !spot; k++) {
        const a = startAng + (k / 16) * Math.PI * 2;
        const x = poi.x + Math.cos(a) * r;
        const z = poi.z + Math.sin(a) * r;
        if (!exclusion.canPlace(x, z, reach)) continue;
        let lo = Infinity;
        let hi = -Infinity;
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
          const gy = getTerrainHeightAt(x + sx * halfX, z + sz * halfZ);
          lo = Math.min(lo, gy);
          hi = Math.max(hi, gy);
        }
        if (hi - lo > 3.0 || lo < WATER_LEVEL + 1.2) continue;
        spot = { x, z, y: (lo + hi) * 0.5 };
      }
    }
    if (!spot) continue;
    levelRectPlatform(spot.x, spot.z, halfX + 1.5, halfZ + 1.5, spot.y, 4.0);
    exclusion.register(spot.x, spot.z, reach);

    const h = {
      id: houses.length,
      key: typeKey,
      x: Number(spot.x.toFixed(3)),
      y: Number(spot.y.toFixed(3)),
      z: Number(spot.z.toFixed(3)),
      rotY,
      /** @type {Map<number, any>} celda -> { c, hp, destroyed, colliders, min, max } */
      cells: new Map(),
      doorIds: /** @type {string[]} */ ([]),
      windowIds: /** @type {string[]} */ ([])
    };

    // Cajas del proxy en metros locales, sin los huecos, partidas por fragmento
    placeCollisionProxy(ERA_COLLISION_PROXY, proxy.boxes, { x: 0, y: 0, z: 0, rotY: 0 }, (x0, x1, y0, y1, z0, z1) => {
      let pieces = [[x0, x1, y0, y1, z0, z1]];
      for (const c of carves) {
        const next = [];
        for (const b of pieces) subtract(b, c, (p) => next.push(p));
        pieces = next;
      }
      for (const b of pieces) {
        for (const [c, sub] of splitBoxByGrid(b, type.grid)) {
          let cell = h.cells.get(c);
          if (!cell) {
            cell = { c, hp: DH_CELL_HP, destroyed: false, colliders: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
            h.cells.set(c, cell);
          }
          const w = boxToWorld(h, sub);
          const walkable = w[3] - w[2] <= 0.6;
          cell.colliders.push(colliders.addBox(w[0], w[1], w[2], w[3], w[4], w[5], walkable, 'house_chunk', { house: h.id, cell: c }, true));
          cell.min[0] = Math.min(cell.min[0], w[0]);
          cell.max[0] = Math.max(cell.max[0], w[1]);
          cell.min[1] = Math.min(cell.min[1], w[2]);
          cell.max[1] = Math.max(cell.max[1], w[3]);
          cell.min[2] = Math.min(cell.min[2], w[4]);
          cell.max[2] = Math.max(cell.max[2], w[5]);
        }
      }
    });

    const q = quarterOf(rotY);
    // Puerta y ventanas Meshy en los huecos de la fachada (casa de Salento)
    const axis = q % 2 === 0 ? 'z' : 'x';
    const outSign = q === 0 || q === 1 ? 1 : -1;
    for (const o of type.openings) {
      const p = dhLocalToWorld(h, o.x, o.y, o.z);
      const span = o.w * 0.5 - 0.04;
      const thin = o.kind === 'door' ? 0.09 : 0.05;
      const colBox =
        axis === 'z'
          ? [p.x - span, p.x + span, p.y, p.y + o.h - 0.04, p.z - thin, p.z + thin]
          : [p.x - thin, p.x + thin, p.y, p.y + o.h - 0.04, p.z - span, p.z + span];
      if (o.kind === 'door') {
        const doorId = `door_${doors.length + 1}`;
        const col = colliders.addBox(colBox[0], colBox[1], colBox[2], colBox[3], colBox[4], colBox[5], false, 'door', { doorId });
        doors.push({
          id: doorId,
          x: p.x,
          y: p.y,
          z: p.z,
          axis,
          width: o.w - 0.08,
          height: o.h - 0.04,
          depth: 0.2,
          outwardSign: outSign,
          swingSign: -outSign,
          style: MESHY_OPENING_STYLE,
          house: h.id,
          isBalcony: false,
          isOpen: false,
          hp: 120,
          maxHp: 120,
          destroyed: false,
          collider: col
        });
        h.doorIds.push(doorId);
      } else {
        const winId = `win_${windows.length + 1}`;
        const col = colliders.addBox(colBox[0], colBox[1], colBox[2], colBox[3], colBox[4], colBox[5], false, 'window', { windowId: winId });
        windows.push({
          id: winId,
          x: p.x,
          y: p.y,
          z: p.z,
          axis,
          rotY,
          width: o.w,
          height: o.h,
          depth: 0.3,
          style: MESHY_OPENING_STYLE,
          house: h.id,
          broken: false,
          collider: col
        });
        h.windowIds.push(winId);
      }
    }

    // Fincas horneadas: puertas del juego (se abren con E y se derriban a tiros) en los vanos de las hojas quitadas
    for (const d of mergeDoorLeaves(type.doors)) {
      const [x0, y0, z0, x1, y1, z1] = d;
      const spansX = x1 - x0 >= z1 - z0; // la hoja corre a lo largo de x local (plano de la puerta normal a z)
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const p = dhLocalToWorld(h, cx, y0, cz);
      const worldAxis = spansX === (q % 2 === 0) ? 'z' : 'x';
      // Hacia afuera: alejándose del centro de la casa por la normal de la hoja
      const n = spansX ? dhLocalToWorld(h, 0, 0, Math.sign(cz) || 1) : dhLocalToWorld(h, Math.sign(cx) || 1, 0, 0);
      const out = worldAxis === 'z' ? Math.sign(n.z - h.z) || 1 : Math.sign(n.x - h.x) || 1;
      const width = Math.max(x1 - x0, z1 - z0);
      const height = y1 - y0;
      const span = width * 0.5 - 0.02;
      const thin = 0.08;
      const colBox =
        worldAxis === 'z'
          ? [p.x - span, p.x + span, p.y, p.y + height, p.z - thin, p.z + thin]
          : [p.x - thin, p.x + thin, p.y, p.y + height, p.z - span, p.z + span];
      const doorId = `door_${doors.length + 1}`;
      const col = colliders.addBox(colBox[0], colBox[1], colBox[2], colBox[3], colBox[4], colBox[5], false, 'door', { doorId });
      doors.push({
        id: doorId,
        x: Number(p.x.toFixed(3)),
        y: Number(p.y.toFixed(3)),
        z: Number(p.z.toFixed(3)),
        axis: worldAxis,
        width: Number(width.toFixed(3)),
        height: Number(height.toFixed(3)),
        depth: 0.13,
        outwardSign: out,
        swingSign: -out,
        style: type.doorStyle,
        house: h.id,
        isBalcony: false,
        isOpen: false,
        hp: 90,
        maxHp: 90,
        destroyed: false,
        collider: col
      });
      h.doorIds.push(doorId);
    }
    houses.push(h);
  }
  return houses;
}

/** Junta hojas de puerta vecinas del mismo vano (puertas dobles) en una sola caja. */
function mergeDoorLeaves(list) {
  /** @type {number[][]} */
  const out = [];
  for (const d of list) {
    const m = out.find(
      (o) =>
        Math.abs(o[1] - d[1]) < 0.05 &&
        Math.abs(o[4] - d[4]) < 0.05 &&
        // misma franja delgada y tocándose por el lado largo
        ((Math.abs(o[2] - d[2]) < 0.06 && Math.abs(o[5] - d[5]) < 0.06 && Math.min(Math.abs(o[3] - d[0]), Math.abs(d[3] - o[0])) < 0.05) ||
          (Math.abs(o[0] - d[0]) < 0.06 && Math.abs(o[3] - d[3]) < 0.06 && Math.min(Math.abs(o[5] - d[2]), Math.abs(d[5] - o[2])) < 0.05))
    );
    if (m) {
      for (let i = 0; i < 3; i++) m[i] = Math.min(m[i], d[i]);
      for (let i = 3; i < 6; i++) m[i] = Math.max(m[i], d[i]);
    } else out.push([...d]);
  }
  return out;
}

/** Distancia de un punto a la caja de mundo de un fragmento. */
export function distanceToCell(cell, x, y, z) {
  const dx = Math.max(cell.min[0] - x, 0, x - cell.max[0]);
  const dy = Math.max(cell.min[1] - y, 0, y - cell.max[1]);
  const dz = Math.max(cell.min[2] - z, 0, z - cell.max[2]);
  return Math.hypot(dx, dy, dz);
}

/**
 * Fragmentos que se caen por haberse quedado sin apoyo: los que ya no están unidos (por caras de la cuadrícula,
 * a través de fragmentos enteros) a uno de la fila del suelo.
 * @param {any} h casa
 * @returns {number[]} celdas que se derrumban (aún no marcadas)
 */
export function findUnsupportedCells(h) {
  const g = dhTypeOf(h).grid;
  const reached = new Set();
  const stack = [];
  for (const cell of h.cells.values()) {
    if (cell.destroyed) continue;
    if (dhCellCoords(cell.c, g)[1] === 0) {
      reached.add(cell.c);
      stack.push(cell.c);
    }
  }
  while (stack.length) {
    const c = /** @type {number} */ (stack.pop());
    const [ix, iy, iz] = dhCellCoords(c, g);
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = ix + dx;
      const ny = iy + dy;
      const nz = iz + dz;
      if (nx < 0 || ny < 0 || nz < 0 || nx >= g.nx || ny >= g.ny || nz >= g.nz) continue;
      const n = dhCellIndex(nx, ny, nz, g);
      if (reached.has(n)) continue;
      const cell = h.cells.get(n);
      if (!cell || cell.destroyed) continue;
      reached.add(n);
      stack.push(n);
    }
  }
  const out = [];
  for (const cell of h.cells.values()) if (!cell.destroyed && !reached.has(cell.c)) out.push(cell.c);
  return out;
}

/** Marca fragmentos destruidos y apaga su colisión (cliente y servidor). */
export function markCellsDestroyed(h, cells) {
  for (const c of cells) {
    const cell = h.cells.get(c);
    if (!cell || cell.destroyed) continue;
    cell.destroyed = true;
    cell.hp = 0;
    for (const col of cell.colliders) col.enabled = false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Geometría (cliente y herramientas): recorte de huecos y partición de triángulos por la cuadrícula.
// Un vértice es un arreglo plano [x, y, z, ...atributos]; se interpolan todos los atributos linealmente.

/** Recorta un polígono convexo por el semiespacio (v[axis] - value) * sign >= 0. */
export function clipPolygon(poly, axis, value, sign) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const da = (a[axis] - value) * sign;
    const db = (b[axis] - value) * sign;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      const v = new Array(a.length);
      for (let k = 0; k < a.length; k++) v[k] = a[k] + (b[k] - a[k]) * t;
      v[axis] = value;
      out.push(v);
    }
  }
  return out.length >= 3 ? out : null;
}

/** Polígono -> triángulos en abanico. */
function fan(poly, emit) {
  for (let i = 1; i + 1 < poly.length; i++) emit(poly[0], poly[i], poly[i + 1]);
}

/**
 * Quita de un triángulo el rectángulo de un hueco en la fachada (plano z = o.z) y emite lo que queda.
 * Los triángulos de detalle dentro del hueco (marco pintado, relieve de la puerta) se descartan.
 * @returns {boolean} true si el triángulo se procesó (emitido recortado o descartado)
 */
function carveOpening(tri, o, emit) {
  const x0 = o.x - o.w * 0.5;
  const x1 = o.x + o.w * 0.5;
  const y0 = o.kind === 'door' ? 0.3 : o.y;
  const y1 = o.y + o.h;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const v of tri) {
    minX = Math.min(minX, v[0]); maxX = Math.max(maxX, v[0]);
    minY = Math.min(minY, v[1]); maxY = Math.max(maxY, v[1]);
    minZ = Math.min(minZ, v[2]); maxZ = Math.max(maxZ, v[2]);
  }
  if (maxX <= x0 || minX >= x1 || maxY <= y0 || minY >= y1) return false;
  if (minZ > o.z + 0.4 || maxZ < o.z - 0.4) return false;
  const inPlane = maxZ - minZ < 0.06 && Math.abs((minZ + maxZ) * 0.5 - o.z) < 0.12;
  if (!inPlane) {
    const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
    const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
    if (cx > x0 && cx < x1 && cy > y0 && cy < y1) return true; // detalle dentro del hueco: fuera
    return false;
  }
  const emitPoly = (p) => p && fan(p, emit);
  emitPoly(clipPolygon(tri, 0, x0, -1));
  emitPoly(clipPolygon(tri, 0, x1, 1));
  const mid = clipPolygon(tri, 0, x0, 1);
  const mid2 = mid && clipPolygon(mid, 0, x1, -1);
  if (mid2) {
    emitPoly(clipPolygon(mid2, 1, y0, -1));
    emitPoly(clipPolygon(mid2, 1, y1, 1));
  }
  return true;
}

/**
 * Recorta los huecos y parte los triángulos (coordenadas locales del modelo) por la cuadrícula.
 * @param {number[][][]} tris triángulos de vértices [x, y, z, ...]
 * @param {(cell: number, a: number[], b: number[], c: number[]) => void} emit
 * @param {any} [type] tipo de casa (DH_TYPES); por omisión la casa de Salento
 */
export function fractureTriangles(tris, emit, type = DH_TYPES[DESTRUCTIBLE_HOUSE_KEY]) {
  const g = type.grid;
  /** @type {number[][][]} */
  let list = tris;
  for (const o of type.openings) {
    const next = [];
    for (const t of list) {
      if (!carveOpening(t, o, (a, b, c) => next.push([a, b, c]))) next.push(t);
    }
    list = next;
  }
  const axes = [
    [0, g.x0, g.sx, g.nx],
    [1, g.y0, g.sy, g.ny],
    [2, g.z0, g.sz, g.nz]
  ];
  for (const t of list) {
    /** @type {number[][][]} */
    let polys = [t];
    for (const [axis, o, s, n] of axes) {
      const next = [];
      for (const p of polys) {
        let lo = Infinity;
        let hi = -Infinity;
        for (const v of p) { lo = Math.min(lo, v[axis]); hi = Math.max(hi, v[axis]); }
        const a = Math.max(0, Math.floor((lo - o) / s));
        const b = Math.min(n - 1, Math.floor((hi - o) / s));
        if (a >= b) { next.push(p); continue; }
        for (let k = a; k <= b; k++) {
          let piece = p;
          if (k > a) piece = piece && clipPolygon(piece, axis, o + k * s, 1);
          if (k < b) piece = piece && clipPolygon(piece, axis, o + (k + 1) * s, -1);
          if (piece) next.push(piece);
        }
      }
      polys = next;
    }
    for (const p of polys) {
      let cx = 0, cy = 0, cz = 0;
      for (const v of p) { cx += v[0]; cy += v[1]; cz += v[2]; }
      const cell = dhCellOf(cx / p.length, cy / p.length, cz / p.length, g);
      fan(p, (a, b, c) => emit(cell, a, b, c));
    }
  }
}
