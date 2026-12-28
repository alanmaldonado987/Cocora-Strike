// shared/map/destructibleHouses.js
// Casas destructibles por fragmentos: las fincas de "Modelos 3D/Elementos 3D/Casas 3D" horneadas con
// tools/bake_casas_3d.mjs (finca_destructible, finca_modular_v1, finca_modular_v2), las únicas casas del mapa.
// Cada casa se divide en una cuadrícula de fragmentos (la `grid` de su tipo): cada fragmento tiene sus cajas de
// colisión (el proxy voxelizado del GLB partido por la cuadrícula) y el cliente corta la malla por los mismos
// planos. Solo las explosiones destruyen fragmentos (las balas dejan agujeros); los que llegan a 0 se destruyen y
// los que quedan colgando sin apoyo hasta el suelo se caen también. La base (piso y zócalo, dhBaseTop) no se rompe. En los vanos de las hojas de puerta quitadas del
// modelo se ponen puertas normales del mapa (map.doors); en los de las ventanas, un vidrio que se rompe solo
// (map.windows) y dos contraventanas que se abren con E (puertas pequeñas). Puertas, vidrios y contraventanas sí
// se rompen a tiros, cada uno por su lado.
// Cliente y servidor ejecutan este mismo código con la misma semilla.
// @ts-check

import { ERA_COLLISION_PROXY } from './eraCollisionProxy.data.js';
import { placeCollisionProxy } from '../physics/collisionProxy.js';
import { WATER_LEVEL } from '../config.js';
import { footprintHeightRange } from './footprint.js';
import { CASAS_3D } from './casas3d.data.js';
import { dcos, dsin } from '../detMath.js';
import { SALENTO_SIDEWALK, salentoTownLots, salentoTownSidewalks, TOWN_BUILDINGS } from './salentoTown.js';

export const DH_CELL_HP = 100;
/** Estilo de los vidrios de las ventanas de las casas (los dibuja client/js/world/destructibleHouses.js). */
export const HOUSE_GLASS_STYLE = 'house_glass';
/** Estilo de las contraventanas: puertas pequeñas del mapa (se abren con E y se rompen a tiros). */
export const SHUTTER_STYLE = 'house_shutter';
/** Vida de una contraventana (unos pocos tiros). */
export const SHUTTER_HP = 40;
/** Distancia (m) de las contraventanas por fuera del vidrio. */
const SHUTTER_OFFSET = 0.2;

/**
 * POIs donde se levantan casas destructibles (una por entrada; un POI puede repetirse). Los tipos de casa de
 * casas3d.data.js se reparten en rueda: si hay más tipos que entradas, se sigue dando la vuelta a los POIs para que
 * todas las casas de la carpeta salgan en el mapa.
 */
const HOUSE_POIS = ['salento', 'salento', 'fincaOcaso', 'caserioEste', 'fincaPalma', 'bodegaRio', 'puestoNorte', 'puestoSur', 'lumberCamp'];

/** Botín de cada casa: tipos preferidos de sus puntos (null: el sorteo de botín decide). */
const HOUSE_LOOT = [null, null, 'ammo'];
/**
 * Arbolito de Navidad de cada casa (`h.tree`), con un regalo al pie (`h.treeGift`, lo crea server/room/loot.js): lo
 * dibuja client/js/world/miniTree.js con estas medidas. Choca solo el tronco, para no tapar el paso con la copa.
 */
export const MINI_TREE_HEIGHT = 1.68;

/**
 * Casas con la luz prendida de noche: qué parte de las casas (`share`), cuántas ventanas de cada una empiezan con las
 * contraventanas abiertas (`windows`: las más cercanas al bombillo, que son las del cuarto alumbrado; las demás y las
 * otras casas quedan cerradas) y a qué altura sobre el piso cuelga el bombillo (`bulbHeight`, sobre el arbolito, que
 * siempre está en un cuarto cerrado y bajo techo).
 */
export const HOUSE_NIGHT_LIGHTS = Object.freeze({ share: 0.34, windows: 2, bulbHeight: 2.15 });

/** Sorteo fijo en [0, 1) a partir de la semilla del mapa y una clave. */
function nightRoll(seed, key) {
  let h = 2166136261;
  const text = `${seed | 0}|luz|${key}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * Ids de las casas que de noche tienen la luz prendida: las mismas en el servidor (les deja contraventanas abiertas,
 * server/room/interactables.js) y en el cliente (les cuelga el bombillo, client/js/world/destructibleHouses.js), porque
 * salen de la semilla. Solo casas con arbolito (`h.tree`): ahí va el bombillo.
 * @param {{ destructibleHouses?: { id: number, tree?: object }[] } | null | undefined} map
 * @param {number} seed semilla de la partida
 * @returns {Set<number>}
 */
export function litHouseIds(map, seed) {
  const houses = (map?.destructibleHouses || []).filter((h) => h.tree);
  const count = Math.ceil(houses.length * HOUSE_NIGHT_LIGHTS.share);
  const ranked = houses.map((h) => ({ id: h.id, roll: nightRoll(seed, h.id) })).sort((a, b) => a.roll - b.roll || a.id - b.id);
  return new Set(ranked.slice(0, count).map((e) => e.id));
}

/**
 * Ids de las ventanas que de noche empiezan con las contraventanas abiertas: en cada casa encendida, las
 * `HOUSE_NIGHT_LIGHTS.windows` más cercanas al bombillo.
 * @param {{ destructibleHouses?: any[], windows?: { id: string, x: number, z: number, house?: number }[] } | null | undefined} map
 * @param {number} seed semilla de la partida
 * @returns {Set<string>}
 */
export function litWindowIds(map, seed) {
  const out = new Set();
  const lit = litHouseIds(map, seed);
  for (const h of map?.destructibleHouses || []) {
    if (!lit.has(h.id)) continue;
    const near = (map.windows || [])
      .filter((w) => w.house === h.id)
      .map((w) => ({ id: w.id, d: Math.hypot(w.x - h.tree.x, w.z - h.tree.z) }))
      .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1));
    for (const w of near.slice(0, HOUSE_NIGHT_LIGHTS.windows)) out.add(w.id);
  }
  return out;
}
export const MINI_TREE_TRUNK_RADIUS = 0.2;
/**
 * Cofres de más dentro de los edificios grandes (`h.chests`), además del regalo del arbolito: repartidos por sus
 * cuartos, para que valga la pena entrar y recorrerlos. Qué trae cada uno lo decide server/room/loot.js
 * (HOUSE_CHEST_LOOT). En Navidad se ven como regalos, igual que todo el botín.
 */
export const HOUSE_CHESTS = Object.freeze({
  escuela_pueblo: 6,
  centro_medico_pueblo: 4,
  bar_pueblo: 3,
  casa_pueblo_terraza: 3,
  finca_modular_v1: 2,
  finca_modular_v2: 2
});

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


/**
 * Tipos de casa destructible. size: lado mayor (m, igual que ERA_STRUCTURE_MODELS); dims: tamaño del modelo;
 * grid: cuadrícula de fragmentos; doors: hojas de puerta quitadas del modelo [x0, y0, z0, x1, y1, z1] donde se
 * ponen puertas del juego; floorY: altura del piso (la base de las puertas).
 */
export const DH_TYPES = Object.freeze(
  Object.fromEntries(
    Object.entries(CASAS_3D).map(([key, c]) => [
      key,
      Object.freeze({
        key,
        size: Math.max(...c.dims),
        dims: c.dims,
        grid: gridFor(c.dims),
        doors: c.doors,
        windows: c.windows || [],
        doorStyle: 'door_wood_panel',
        // Altura del piso: la base de sus puertas (sin puertas, el suelo)
        floorY: c.doors.length ? Math.min(...c.doors.map((d) => d[1])) : 0
      })
    ])
  )
);

/**
 * Altura (m, local) hasta donde llega la base de la casa: el piso y el zócalo que lo sostiene. La base no se destruye
 * ni se cae: al volar una casa queda su plataforma limpia, sin huecos hasta la tierra. El cliente corta la malla ahí.
 */
export function dhBaseTop(type) {
  return type.floorY + 0.02;
}

/** La misma altura en la colisión: el proxy sube el piso al nivel siguiente de su rejilla vertical. */
function dhBaseTopCollision(type) {
  const s = ERA_COLLISION_PROXY.yStep;
  return (Math.floor(type.floorY / s) + 1) * s;
}

/** Tipo de una casa (por su clave). */
export function dhTypeOf(h) {
  return DH_TYPES[h?.key];
}

/** @param {number} ix @param {number} iy @param {number} iz */
export function dhCellIndex(ix, iy, iz, g) {
  return (iy * g.nz + iz) * g.nx + ix;
}

/** @param {number} c @returns {[number, number, number]} */
export function dhCellCoords(c, g) {
  const ix = c % g.nx;
  const rest = (c - ix) / g.nx;
  const iz = rest % g.nz;
  return [ix, (rest - iz) / g.nz, iz];
}

/** Celda (sin acotar) que contiene un punto local. */
export function dhCellOf(x, y, z, g) {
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

/** Parte una caja local por los planos de la cuadrícula: devuelve [celda, caja] por trozo. */
function splitBoxByGrid(b, g) {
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
 * fragmento, añade sus puertas a ctx.doors, sus vidrios a ctx.windows (con contraventanas en ctx.doors) y su botín.
 * @param {any} ctx contexto de buildStructures
 */
export function placeDestructibleHouses(ctx) {
  const it = placeDestructibleHousesSteps(ctx);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/**
 * Lo mismo por pasos (generador): cede después de levantar cada casa, para que el navegador pinte entre una y otra
 * al armar el mapa (las 15 seguidas eran un tramo de cerca de un segundo). Mismo orden y mismo resultado.
 * @param {any} ctx contexto de buildStructures
 */
export function* placeDestructibleHousesSteps(ctx) {
  const { colliders, exclusion, levelRectPlatform, getTerrainHeightAt, doors, windows, addLootSpawn } = ctx;
  /** @type {any[]} */
  const houses = [];
  let seed = ((ctx.seed ?? 1) * 2246822519 + 97) >>> 0;
  const rng = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Por el valle solo van las fincas: los edificios de pueblo (con andén, escuela, bar…) solo en la calle de Salento
  const types = Object.keys(DH_TYPES).filter((k) => !TOWN_BUILDINGS.has(k)).sort();
  const plan = types.length
    ? Array.from({ length: Math.max(HOUSE_POIS.length, types.length) }, (_, i) => [HOUSE_POIS[i % HOUSE_POIS.length], types[i % types.length]])
    : [];
  /**
   * Levanta una casa en `spot` (centro y altura del piso de su terreno): colisión por fragmentos, puertas, ventanas,
   * botín y arbolito. `reserved`: el terreno ya está nivelado y reservado (un lote del pueblo de Salento).
   */
  const raise = (typeKey, spot, rotY, reserved = false) => {
    const type = DH_TYPES[typeKey];
    const proxy = ERA_COLLISION_PROXY.models[typeKey];
    const quarter = quarterOf(rotY);
    const halfX = (quarter % 2 === 0 ? type.dims[0] : type.dims[2]) * 0.5;
    const halfZ = (quarter % 2 === 0 ? type.dims[2] : type.dims[0]) * 0.5;
    const reach = Math.hypot(halfX, halfZ) + 1.5;
    if (!reserved) {
      levelRectPlatform(spot.x, spot.z, halfX + 1.5, halfZ + 1.5, spot.y, 4.0);
      exclusion.register(spot.x, spot.z, reach);
    }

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

    // Cajas del proxy en metros locales, sin los vanos de las puertas y partidas por fragmento
    const carves = [...mergeDoorLeaves(type.doors).map(doorwayCarve), ...type.windows.map(windowCarve)];
    const baseTop = dhBaseTopCollision(type);
    placeCollisionProxy(ERA_COLLISION_PROXY, proxy.boxes, { x: 0, y: 0, z: 0, rotY: 0 }, (x0, x1, y0, y1, z0, z1) => {
      let pieces = [[x0, x1, y0, y1, z0, z1]];
      for (const cv of carves) {
        const next = [];
        for (const b of pieces) subtractBox(b, cv, (piece) => next.push(piece));
        pieces = next;
      }
      for (const [c, sub] of pieces.flatMap((b) => splitBoxByGrid(b, type.grid))) {
        let cell = h.cells.get(c);
        if (!cell) {
          cell = { c, hp: DH_CELL_HP, destroyed: false, colliders: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
          h.cells.set(c, cell);
        }
        const w = boxToWorld(h, sub);
        // Lo que queda por debajo del piso es la base: su colisión no pertenece al fragmento y nunca se apaga
        const top = h.y + baseTop;
        if (w[2] < top - 1e-4) {
          const y1 = Math.min(w[3], top);
          colliders.addBox(w[0], w[1], w[2], y1, w[4], w[5], y1 - w[2] <= 0.6, 'house_chunk', { house: h.id, base: true }, true);
        }
        if (w[3] > top + 1e-4) {
          const y0 = Math.max(w[2], top);
          cell.colliders.push(colliders.addBox(w[0], w[1], y0, w[3], w[4], w[5], w[3] - y0 <= 0.6, 'house_chunk', { house: h.id, cell: c }, true));
        }
        cell.min[0] = Math.min(cell.min[0], w[0]);
        cell.max[0] = Math.max(cell.max[0], w[1]);
        cell.min[1] = Math.min(cell.min[1], w[2]);
        cell.max[1] = Math.max(cell.max[1], w[3]);
        cell.min[2] = Math.min(cell.min[2], w[4]);
        cell.max[2] = Math.max(cell.max[2], w[5]);
      }
    });

    const q = quarterOf(rotY);
    // Puertas del juego (se abren con E y se derriban a tiros) en los vanos de las hojas quitadas del modelo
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
    // Ventanas: un vidrio que se rompe solo (map.windows) y, si la ventana tenía contraventanas, dos hojas por fuera
    // que se abren con E y se rompen a tiros (map.doors, estilo SHUTTER_STYLE)
    for (const w of type.windows) {
      const [x0, y0, z0, x1, y1, z1, shutters] = w;
      const spansX = x1 - x0 >= z1 - z0;
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const width = Math.max(x1 - x0, z1 - z0);
      const height = y1 - y0;
      const worldAxis = spansX === (q % 2 === 0) ? 'z' : 'x';
      const n = spansX ? dhLocalToWorld(h, 0, 0, Math.sign(cz) || 1) : dhLocalToWorld(h, Math.sign(cx) || 1, 0, 0);
      const out = worldAxis === 'z' ? Math.sign(n.z - h.z) || 1 : Math.sign(n.x - h.x) || 1;
      const p = dhLocalToWorld(h, cx, y0, cz);
      const box = (px, pz, span, thin) =>
        worldAxis === 'z'
          ? [px - span, px + span, p.y, p.y + height, pz - thin, pz + thin]
          : [px - thin, px + thin, p.y, p.y + height, pz - span, pz + span];
      // Vano abierto (sin vidrio ni hojas: el horneado lo marca con -1 contraventanas): solo el alféizar saltable, sin
      // ventana que romper. vault.js lo salta como un muro bajo porque no trae windowId
      if (shutters < 0) {
        const cell = h.cells.get(dhCellOf(cx, y0 - 0.06, cz, type.grid));
        if (cell) {
          const sb = box(p.x, p.z, width * 0.5 - 0.05, 0.18);
          cell.colliders.push(colliders.addBox(sb[0], sb[1], p.y - 0.12, p.y, sb[4], sb[5], false, 'sill', { house: h.id }, true));
        }
        continue;
      }
      const winId = `win_${windows.length + 1}`;
      const gb = box(p.x, p.z, width * 0.5, 0.04);
      const col = colliders.addBox(gb[0], gb[1], gb[2], gb[3], gb[4], gb[5], false, 'window', { windowId: winId });
      windows.push({
        id: winId,
        x: Number(p.x.toFixed(3)),
        y: Number(p.y.toFixed(3)),
        z: Number(p.z.toFixed(3)),
        axis: worldAxis,
        width: Number(width.toFixed(3)),
        height: Number(height.toFixed(3)),
        depth: 0.04,
        style: HOUSE_GLASS_STYLE,
        house: h.id,
        broken: false,
        collider: col
      });
      h.windowIds.push(winId);
      // Alféizar saltable: W + Espacio delante de la ventana la cruza rompiendo el vidrio (shared/physics/vault.js lo
      // reconoce por la etiqueta 'sill' y su windowId). Es una tira delgada dentro del muro, a ras del borde bajo del
      // vano, y pertenece al fragmento de la casa donde está: cuando ese muro cae, deja de estar
      const sillCell = h.cells.get(dhCellOf(cx, y0 - 0.06, cz, type.grid));
      if (sillCell) {
        const sb = box(p.x, p.z, width * 0.5 - 0.05, 0.18);
        sillCell.colliders.push(colliders.addBox(sb[0], sb[1], p.y - 0.12, p.y, sb[4], sb[5], false, 'sill', { windowId: winId, house: h.id }, true));
      }
      if (!shutters) continue;
      // Hojas por fuera del vidrio, colgadas de los lados del vano: la de un lado gira en su borde menor y la del otro
      // en el mayor (hingeMax); las dos abren hacia afuera
      const off = SHUTTER_OFFSET * out;
      const sx = worldAxis === 'x' ? p.x + off : p.x;
      const sz = worldAxis === 'z' ? p.z + off : p.z;
      const leaves = width >= 0.8 ? 2 : 1;
      const leafW = width / leaves;
      for (let k = 0; k < leaves; k++) {
        const along = -width * 0.5 + leafW * (k + 0.5);
        const lx = worldAxis === 'z' ? sx + along : sx;
        const lz = worldAxis === 'x' ? sz + along : sz;
        const hingeMax = leaves === 2 && k === 1;
        const lb = box(lx, lz, leafW * 0.5 - 0.01, 0.04);
        const doorId = `door_${doors.length + 1}`;
        const dcol = colliders.addBox(lb[0], lb[1], lb[2], lb[3], lb[4], lb[5], false, 'door', { doorId });
        doors.push({
          id: doorId,
          x: Number(lx.toFixed(3)),
          y: Number(p.y.toFixed(3)),
          z: Number(lz.toFixed(3)),
          axis: worldAxis,
          width: Number((leafW - 0.02).toFixed(3)),
          height: Number(height.toFixed(3)),
          depth: 0.06,
          outwardSign: out,
          // Hacia afuera: depende del eje y del lado de la bisagra (rotation.y positiva lleva +x hacia -z y +z hacia +x)
          swingSign: worldAxis === 'z' ? (hingeMax ? out : -out) : hingeMax ? -out : out,
          hingeMax,
          style: SHUTTER_STYLE,
          shutter: true,
          window: winId,
          house: h.id,
          isBalcony: false,
          isOpen: false,
          hp: SHUTTER_HP,
          maxHp: SHUTTER_HP,
          destroyed: false,
          collider: dcol
        });
        h.doorIds.push(doorId);
      }
    }

    // Los choques de alrededor, en una rejilla propia: las búsquedas de abajo hacen miles de consultas (areaColliders)
    const area = areaColliders(colliders, h.x, h.z, Math.max(type.dims[0], type.dims[2]) / 2 + ENCLOSED_REACH);
    // Botín dentro de la casa: sitios con piso y techo, sin muebles ni muros encima, bien repartidos
    const { spots, cands } = findLootSpots(h, type, area);
    spots.forEach((p, i) => addLootSpawn(p.x, p.y + 0.02, p.z, HOUSE_LOOT[i] ?? null, true));
    // Arbolito de Navidad con su regalo: adentro y lejos de las puertas, para que haya que entrar por él
    const tree = pickTreeSpot(cands, spots, doors.filter((d) => d.house === h.id && !d.shutter), (c) => isEnclosed(h, c, area));
    if (tree) {
      const r3 = (v) => Number(v.toFixed(3));
      h.tree = { x: r3(tree.at.x), y: r3(tree.at.y), z: r3(tree.at.z) };
      h.treeGift = { x: r3(tree.gift.x), y: r3(tree.gift.y), z: r3(tree.gift.z) };
      colliders.addCylinder(h.tree.x, h.tree.z, MINI_TREE_TRUNK_RADIUS, h.tree.y, h.tree.y + MINI_TREE_HEIGHT, 'house_tree', { house: h.id });
    }
    // Cofres de más (HOUSE_CHESTS): en el piso de adentro, lejos unos de otros y del arbolito
    const chests = HOUSE_CHESTS[type.key] || 0;
    if (chests) {
      const r3 = (v) => Number(v.toFixed(3));
      // (bajo techo de verdad: el alero sobre un patio no cuenta)
      const roofed = (c) => area.some(c.x, c.z, 0, (k) => k.type === 'box' && k.meta?.house === h.id && k.minX <= c.x && k.maxX >= c.x && k.minZ <= c.z && k.maxZ >= c.z && k.minY > c.y + 1.7);
      h.chests = pickChestSpots(cands, chests, h.tree ? [h.tree] : [], spots, h.y + type.floorY, (c) => roofed(c) && isEnclosed(h, c, area)).map((c) => ({ x: r3(c.x), y: r3(c.y), z: r3(c.z) }));
    }
    houses.push(h);
  };

  for (const [poiKey, typeKey] of plan) {
    const type = DH_TYPES[typeKey];
    const proxy = ERA_COLLISION_PROXY.models[typeKey];
    const poi = ctx[poiKey];
    if (!poi || !type || !proxy) continue;
    // Las casas de Salento ya no van sueltas alrededor de la plaza: forman el pueblo (más abajo). Se gastan sus dos
    // sorteos para que las demás casas del mapa queden donde estaban
    if (poiKey === 'salento' && ctx.salentoTown) {
      rng();
      rng();
      continue;
    }
    const halfW = type.dims[0] * 0.5;
    const halfD = type.dims[2] * 0.5;
    const quarter = Math.floor(rng() * 4);
    const rotY = quarter * (Math.PI / 2);
    const halfX = quarter % 2 === 0 ? halfW : halfD;
    const halfZ = quarter % 2 === 0 ? halfD : halfW;
    const reach = Math.hypot(halfX, halfZ) + 1.5;
    const startAng = rng() * Math.PI * 2;
    let spot = null;
    for (let ring = 0; ring < 6 && !spot; ring++) {
      const r = poi.radius * 0.35 + reach + ring * 6;
      for (let k = 0; k < 16 && !spot; k++) {
        const a = startAng + (k / 16) * Math.PI * 2;
        const x = poi.x + dcos(a) * r;
        const z = poi.z + dsin(a) * r;
        if (!exclusion.canPlace(x, z, reach)) continue;
        const { lo, hi } = footprintHeightRange(getTerrainHeightAt, x, z, halfX, halfZ);
        if (hi - lo > 3.0 || lo < WATER_LEVEL + 1.2) continue;
        spot = { x, z, y: (lo + hi) * 0.5 };
      }
    }
    if (!spot) continue;
    raise(typeKey, spot, rotY);
    yield;
  }
  // Pueblo de Salento (salentoTown.js): dos filas de casas a los lados de la calle, de frente a ella, sobre el terreno
  // que buildings.js niveló, empedró y reservó
  if (ctx.salentoTown && ctx.salento) {
    for (const lot of salentoTownLots(ctx.salento)) {
      if (!DH_TYPES[lot.key] || !ERA_COLLISION_PROXY.models[lot.key]) continue;
      raise(lot.key, { x: lot.x, z: lot.z, y: ctx.salentoTown.y }, lot.rotY, true);
      yield;
    }
    // Andén de las fincas de la calle: una losa pisable (se sube como un escalón) del borde de la calzada hasta la
    // base de la casa. Va después de levantar las casas porque llega hasta donde empieza cada una
    const streetY = ctx.salentoTown.y;
    const solidTopAt = (/** @type {number} */ x, /** @type {number} */ z) => {
      let top = 0;
      for (const c of colliders.queryNear(x, z, 0.3)) {
        if (c.enabled === false || c.tag === 'town_sidewalk') continue;
        if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ || c.minY > streetY + 1 || c.maxY <= streetY) continue;
        top = Math.max(top, c.maxY - streetY);
      }
      return top;
    };
    const sidewalks = salentoTownSidewalks(ctx.salento, solidTopAt);
    for (const s of sidewalks) {
      for (const p of s.parts) {
        const far = s.curbZ + s.dir * p.depth;
        colliders.addBox(p.x0, p.x1, streetY - 0.6, streetY + SALENTO_SIDEWALK.height, Math.min(s.curbZ, far), Math.max(s.curbZ, far), true, 'town_sidewalk');
      }
    }
    ctx.salentoTown.sidewalks = sidewalks;
  }
  return houses;
}

/** Hasta dónde miran las búsquedas desde un sitio de la casa (m): los rayos de isEnclosed llegan a 14 m, 0,9 m de lado. */
const ENCLOSED_REACH = 16;

/**
 * Los choques de alrededor de una casa en una rejilla propia de 1 m. Buscar sitios dentro de una casa hace miles de
 * consultas pegadas unas a otras (una por cada 0,5 m de piso y por cada 0,2 m de rayo), y en cada una la rejilla general
 * devolvía cientos de cajas de la casa: era lo que más tardaba al generar el mapa (un 40 %). Aquí cada consulta mira
 * solo las celdas que toca. Da los mismos choques que `colliders.queryNear` y alguno de más, pero quien consulta decide
 * con su propia prueba de solape, así que los sitios que salen son exactamente los mismos.
 * Vale mientras no se agreguen choques que importen a quien consulta (se arma después de levantar la casa).
 * @param {any} colliders índice del mapa
 * @param {number} cx centro
 * @param {number} cz
 * @param {number} half media anchura del cuadrado que cubre (m)
 */
function areaColliders(colliders, cx, cz, half) {
  const x0 = cx - half;
  const z0 = cz - half;
  const n = Math.ceil(half * 2) + 1;
  /** @type {any[][]} */
  const cells = new Array(n * n);
  // (el radio cubre las esquinas del cuadrado: la rejilla fina del índice filtra por distancia al centro)
  for (const c of colliders.queryNear(cx, cz, half * Math.SQRT2 + 1, [])) {
    const i0 = Math.floor((c.minX ?? c.x - c.r) - x0);
    const i1 = Math.floor((c.maxX ?? c.x + c.r) - x0);
    const j0 = Math.floor((c.minZ ?? c.z - c.r) - z0);
    const j1 = Math.floor((c.maxZ ?? c.z + c.r) - z0);
    if (!(i1 >= 0 && j1 >= 0 && i0 < n && j0 < n)) continue; // fuera del cuadrado (o sin medidas)
    for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) {
      for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) (cells[j * n + i] ??= []).push(c);
    }
  }
  /**
   * Llama a `fn` con cada choque que puede tocar el cuadrado [x ± pad, z ± pad] (alguno puede repetirse) hasta que
   * devuelva true. Fuera de la rejilla se pregunta al índice del mapa, como antes.
   */
  const some = (x, z, pad, fn) => {
    const i0 = Math.floor(x - pad - x0);
    const i1 = Math.floor(x + pad - x0);
    const j0 = Math.floor(z - pad - z0);
    const j1 = Math.floor(z + pad - z0);
    if (!(i0 >= 0 && j0 >= 0 && i1 < n && j1 < n)) {
      for (const c of colliders.queryNear(x, z, pad * 1.5 + 0.3)) if (fn(c) === true) return true;
      return false;
    }
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const list = cells[j * n + i];
        if (!list) continue;
        for (let k = 0; k < list.length; k++) if (fn(list[k]) === true) return true;
      }
    }
    return false;
  };
  return { some, /** Como `some`, para todos (lo que devuelva `fn` no importa). */ each: (x, z, pad, fn) => { some(x, z, pad, (c) => { fn(c); return false; }); } };
}

/**
 * Hasta HOUSE_LOOT.length puntos de botín dentro de una casa (planta baja): sobre el piso de su colisión, con techo
 * encima, sin nada en 1,8 m de alto alrededor y separados entre sí. Determinista (recorre una rejilla fija).
 */
function findLootSpots(h, type, area) {
  const base = h.y + type.floorY;
  const [w, , d] = type.dims;
  const cands = [];
  for (let lz = -d / 2 + 0.8; lz <= d / 2 - 0.8; lz += 0.5) {
    for (let lx = -w / 2 + 0.8; lx <= w / 2 - 0.8; lx += 0.5) {
      const p = dhLocalToWorld(h, lx, 0, lz);
      let floor = -Infinity;
      area.each(p.x, p.z, 0, (c) => {
        // Piso: una losa de la casa (hasta ~0,95 m de grueso) cuya cara de arriba está a la altura del piso
        if (c.meta?.house !== h.id || c.maxY - c.minY > 0.95 || c.maxY > base + 0.5 || c.maxY < base - 0.8) return;
        if (c.minX <= p.x && c.maxX >= p.x && c.minZ <= p.z && c.maxZ >= p.z) floor = Math.max(floor, c.maxY);
      });
      if (!Number.isFinite(floor)) continue;
      let blocked = false;
      let roofed = false;
      area.each(p.x, p.z, 0.4, (c) => {
        if (c.enabled === false) return;
        const minX = c.minX ?? c.x - c.r;
        const maxX = c.maxX ?? c.x + c.r;
        const minZ = c.minZ ?? c.z - c.r;
        const maxZ = c.maxZ ?? c.z + c.r;
        if (maxX < p.x - 0.4 || minX > p.x + 0.4 || maxZ < p.z - 0.4 || minZ > p.z + 0.4) return;
        if (c.maxY > floor + 0.05 && c.minY < floor + 1.8) blocked = true;
        else if (c.meta?.house === h.id && c.minY >= floor + 1.8 && c.minY < floor + 6) roofed = true;
      });
      if (!blocked && roofed) cands.push({ x: p.x, y: floor, z: p.z, r: Math.hypot(lx, lz) });
    }
  }
  /** @type {Array<{ x: number, y: number, z: number, r: number }>} */
  const out = [];
  cands.sort((a, b) => a.r - b.r);
  if (cands.length) out.push(cands[0]);
  // Separados 2 m (menos en casas chicas); si no caben todos, se acepta 1 m
  let minSep = Math.min(2.0, Math.max(w, d) / 4);
  while (out.length < HOUSE_LOOT.length) {
    let best = null;
    let bestD = minSep;
    for (const c of cands) {
      const dmin = Math.min(...out.map((o) => Math.hypot(o.x - c.x, o.z - c.z)));
      if (dmin > bestD) {
        bestD = dmin;
        best = c;
      }
    }
    if (!best) {
      if (minSep <= 1) break;
      minSep = 1;
      continue;
    }
    out.push(best);
  }
  return { spots: out, cands };
}

/**
 * Para buscar vecinos a menos de 1 m sin comparar cada sitio con todos los demás (una escuela tiene más de mil): los
 * reparte en celdas de 1 m y devuelve una función que da los de la celda del sitio y las ocho de alrededor, en el mismo
 * orden que la lista (quien la usa filtra con su distancia de siempre, así que el resultado no cambia).
 * @template {{ x: number, z: number }} T
 * @param {T[]} list
 * @returns {(c: { x: number, z: number }) => T[]}
 */
function nearbyIn(list) {
  const key = (i, j) => (i + 32768) * 65536 + (j + 32768);
  /** @type {Map<number, number[]>} */
  const cells = new Map();
  list.forEach((o, n) => {
    const k = key(Math.floor(o.x), Math.floor(o.z));
    const at = cells.get(k);
    if (at) at.push(n);
    else cells.set(k, [n]);
  });
  return (c) => {
    const i = Math.floor(c.x);
    const j = Math.floor(c.z);
    const found = [];
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const at = cells.get(key(i + di, j + dj));
        if (at) for (const n of at) found.push(n);
      }
    }
    found.sort((a, b) => a - b);
    return found.map((n) => list[n]);
  };
}

/**
 * Sitio del arbolito de una casa y de su regalo, entre los sitios libres de findLootSpots (rejilla de 0,5 m): el más
 * lejano de las puertas que tenga sitio libre alrededor y no esté pegado al botín suelto. El regalo va en el sitio
 * libre de al lado que mira hacia la puerta, bajo el borde de la copa.
 * @param {Array<{ x: number, y: number, z: number }>} cands
 * @param {Array<{ x: number, z: number }>} spots puntos de botín de la casa
 * @param {Array<{ x: number, z: number }>} doors puertas de la casa
 * @param {(c: { x: number, y: number, z: number }) => boolean} enclosed ¿el sitio está dentro de un cuarto?
 * @returns {{ at: { x: number, y: number, z: number }, gift: { x: number, y: number, z: number } } | null}
 */
function pickTreeSpot(cands, spots, doors, enclosed) {
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const nearest = (p, list) => (list.length ? Math.min(...list.map((o) => dist(p, o))) : 0);
  const ranked = [];
  const close = nearbyIn(cands);
  for (const c of cands) {
    // Vecinos libres a un paso de la rejilla (0,5 m; 0,71 m en diagonal), en el mismo piso
    const around = close(c).filter((o) => o !== c && dist(o, c) < 0.75 && Math.abs(o.y - c.y) < 0.1);
    const side = around.filter((o) => dist(o, c) < 0.55);
    if (side.length < 2 || around.length < 4) continue;
    const loot = nearest(c, spots);
    if (loot < 1.2) continue;
    // Lejos de las puertas, con sitio alrededor y, mejor, a 2,5 m o más del botín suelto (un regalo del valle mide 1 m:
    // al lado, se come al arbolito)
    ranked.push({ c, side, score: nearest(c, doors) + around.length * 0.15 + (loot >= 2.5 ? 1 : 0) });
  }
  // (orden estable: a igual puntaje, el primero de la rejilla)
  ranked.sort((a, b) => b.score - a.score);
  // El mejor que esté dentro de un cuarto (se prueba en orden y se para en el primero: mirar si un sitio está entre
  // cuatro paredes cuesta); si la casa no tiene ninguno (todo corredor), el mejor a secas
  const best = ranked.find((r) => enclosed(r.c)) ?? ranked[0];
  if (!best) return null;
  const gift = best.side.reduce((a, b) => (nearest(b, doors) < nearest(a, doors) - 1e-9 ? b : a));
  return { at: best.c, gift };
}

/**
 * Sitios de los cofres de más de una casa (HOUSE_CHESTS), entre los sitios libres de findLootSpots: en el piso de
 * adentro (no en el andén ni en un patio más bajo), con sitio alrededor, entre cuatro paredes, y cada uno lo más lejos
 * que se pueda del arbolito y de los cofres ya puestos: así caen en cuartos distintos.
 * @param {Array<{ x: number, y: number, z: number }>} cands
 * @param {number} count
 * @param {Array<{ x: number, z: number }>} taken sitios ya ocupados (el arbolito)
 * @param {Array<{ x: number, z: number }>} spots puntos de botín suelto de la casa
 * @param {number} floorY altura del piso de adentro
 * @param {(c: { x: number, y: number, z: number }) => boolean} enclosed
 * @returns {Array<{ x: number, y: number, z: number }>}
 */
function pickChestSpots(cands, count, taken, spots, floorY, enclosed) {
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const inside = cands.filter((c) => Math.abs(c.y - floorY) < 0.06);
  // Con sitio alrededor (4 de sus 8 vecinos de la rejilla libres) y sin pegarse al botín suelto
  const close = nearbyIn(inside);
  const free = inside.filter((c) => {
    if (spots.some((s) => dist(s, c) < 1.2)) return false;
    let around = 0;
    for (const o of close(c)) if (o !== c && dist(o, c) < 0.75) around++;
    return around >= 4;
  });
  const placed = taken.slice();
  /** @type {Array<{ x: number, y: number, z: number }>} */
  const out = [];
  const seen = new Map();
  const ok = (c) => {
    if (!seen.has(c)) seen.set(c, enclosed(c));
    return seen.get(c);
  };
  while (out.length < count) {
    // El más lejano de lo ya puesto que esté entre cuatro paredes (se prueba de mayor a menor y se para en el primero:
    // mirar si un sitio está cerrado cuesta); a menos de 2,5 m de otro ya no cabe ninguno más
    const ranked = free
      .map((c) => ({ c, d: placed.length ? Math.min(...placed.map((p) => dist(p, c))) : 0 }))
      .filter((r) => !placed.length || r.d >= 2.5)
      .sort((a, b) => b.d - a.d);
    const best = ranked.find((r) => ok(r.c));
    if (!best) break;
    out.push(best.c);
    placed.push(best.c);
  }
  return out;
}

/**
 * ¿El sitio está entre cuatro paredes de su casa? Desde el punto, a 1,55 m del piso (por encima de las barandas de los
 * corredores), se miran las cuatro direcciones con cinco rayos cada una: en un cuarto todas dan con un muro, una puerta
 * o un vidrio a menos de 14 m; en un corredor, alguna sale al campo (una columna tapa hasta tres de los cinco rayos).
 */
// (1,55 y no 1,5 justos: la tapia de un patio suele medir 1,5 m y a esa altura contaba o no como pared por redondeo)
const ENCLOSED_RAY_UP = 1.55;
/**
 * Un vidrio o una hoja de puerta miden menos que el paso del rayo (0,2 m): sin este margen, que el rayo diera o no con
 * ellos dependía de a qué distancia quedaran, y un cuarto con ventana a veces no contaba como cuarto.
 */
const ENCLOSED_THIN_PAD = 0.1;
function isEnclosed(h, c, area) {
  const y = c.y + ENCLOSED_RAY_UP;
  const blockedAt = (x, z) => area.some(x, z, ENCLOSED_THIN_PAD, (k) => {
    if (k.enabled === false || k.minY === undefined) return false;
    // El alféizar de un vano abierto (sin vidrio: no trae windowId) cuenta como pared a cualquier altura: el hueco de
    // esa ventana no hace del cuarto un corredor
    const openSill = k.tag === 'sill' && k.meta?.house === h.id && !k.meta.windowId;
    if (!openSill && (k.minY > y || k.maxY < y)) return false;
    const thin = k.tag === 'door' || k.tag === 'window';
    const own = openSill || thin || (k.tag === 'house_chunk' && k.meta?.house === h.id);
    const pad = thin ? ENCLOSED_THIN_PAD : 0;
    return own && x >= k.minX - pad && x <= k.maxX + pad && z >= k.minZ - pad && z <= k.maxZ + pad;
  });
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    let hits = 0;
    // Cinco rayos en 1,8 m de ancho, de los que deben dar cuatro: una columna con su zapata (hasta 1 m) tapa tres. Van
    // a 0,45 y 0,9 m y no a 0,5 y 1: los sitios están en una rejilla de 0,5 m y los choques en celdas de 0,25, así que a
    // 0,5 el rayo corría justo por el borde de las cajas y daba o no con ellas por redondeo
    for (const off of [-0.9, -0.45, 0, 0.45, 0.9]) {
      for (let t = 0.5; t <= 14; t += 0.2) {
        if (blockedAt(c.x + dx * t - dz * off, c.z + dz * t + dx * off)) {
          hits++;
          break;
        }
      }
    }
    if (hits < 4) return false;
  }
  return true;
}

/**
 * Volumen que se abre en la colisión en el vano de una puerta [x0, y0, z0, x1, y1, z1] (coordenadas del modelo): la
 * hoja con 5 cm de más a los lados, 15 cm más arriba y medio metro a cada lado del muro. Así el redondeo del proxy
 * (celdas de 25 cm) no deja el paso más angosto que la puerta.
 * @returns {number[]} caja [x0, x1, y0, y1, z0, z1]
 */
function doorwayCarve(d) {
  const [x0, y0, z0, x1, y1, z1] = d;
  const spansX = x1 - x0 >= z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  return spansX
    ? [x0 - 0.05, x1 + 0.05, y0 + 0.02, y1 + 0.15, cz - 0.5, cz + 0.5]
    : [cx - 0.5, cx + 0.5, y0 + 0.02, y1 + 0.15, z0 - 0.05, z1 + 0.05];
}

/** Resta la caja c de la caja b ([x0, x1, y0, y1, z0, z1]) y emite los trozos que quedan. */
function subtractBox(b, c, emit) {
  if (c[1] <= b[0] || c[0] >= b[1] || c[3] <= b[2] || c[2] >= b[3] || c[5] <= b[4] || c[4] >= b[5]) {
    emit(b);
    return;
  }
  const [, , y0, y1] = b;
  let [x0, x1, , , z0, z1] = b;
  if (c[0] > x0) { emit([x0, c[0], y0, y1, z0, z1]); x0 = c[0]; }
  if (c[1] < x1) { emit([c[1], x1, y0, y1, z0, z1]); x1 = c[1]; }
  if (c[4] > z0) { emit([x0, x1, y0, y1, z0, c[4]]); z0 = c[4]; }
  if (c[5] < z1) { emit([x0, x1, y0, y1, c[5], z1]); z1 = c[5]; }
  if (c[2] > y0) emit([x0, x1, y0, c[2], z0, z1]);
  if (c[3] < y1) emit([x0, x1, c[3], y1, z0, z1]);
}

/** Volumen que se abre en la colisión en el vano de una ventana [x0, y0, z0, x1, y1, z1, …]. */
function windowCarve(w) {
  const [x0, y0, z0, x1, y1, z1] = w;
  const spansX = x1 - x0 >= z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  return spansX
    ? [x0 - 0.04, x1 + 0.04, y0, y1, cz - 0.45, cz + 0.45]
    : [cx - 0.45, cx + 0.45, y0, y1, z0 - 0.04, z1 + 0.04];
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
 * Parte los triángulos (coordenadas locales del modelo) por la cuadrícula de fragmentos de su tipo de casa.
 * @param {number[][][]} tris triángulos de vértices [x, y, z, ...]
 * @param {(cell: number, a: number[], b: number[], c: number[]) => void} emit
 * @param {any} type tipo de casa (DH_TYPES)
 */
export function fractureTriangles(tris, emit, type) {
  const g = type.grid;
  /** @type {number[][][]} */
  const list = tris;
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
