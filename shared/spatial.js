// shared/spatial.js
// Índices espaciales cero-allocaciones para exclusión de props y consulta rápida de colisionadores.
// Usa claves enteras biyectivas (Smi) y sellos monotónicos (queryStamp) con buffers reutilizables.
// @ts-check

import { SPATIAL_GRID_CONFIG } from './config.js';

const CELL_OFFSET = SPATIAL_GRID_CONFIG.coordOffset;
const CELL_SHIFT = SPATIAL_GRID_CONFIG.coordShift;
const MAX_QUERY_STAMP = SPATIAL_GRID_CONFIG.maxStamp;
// Radio desde el que un registro ya no se garantiza hallado por la búsqueda de celdas vecinas (radius + 7 sobre celdas de 8 m).
const LARGE_RADIUS = 6;
const EMPTY_RESULTS = Object.freeze([]);

/**
 * Codifica coordenadas enteras de celda (positivas, cero o negativas) en un entero Smi único.
 * Válido sin colisiones para cx, cz en [-512, +511].
 */
export function encodeSpatialCellKey(cx, cz) {
  return ((((cx | 0) + CELL_OFFSET) << CELL_SHIFT) + ((cz | 0) + CELL_OFFSET)) | 0;
}

/**
 * Rejilla de exclusión para colocar objetos sin solaparse (círculos en XZ).
 */
export class SpatialExclusionGrid {
  constructor(cellSize = 8) {
    this.cellSize = cellSize;
    this.buckets = new Map();
    // Registros grandes (puentes, estructuras): su radio supera el alcance de la búsqueda por celdas vecinas,
    // por eso se guardan aparte y se comprueban siempre.
    this.large = [];
  }

  _key(cx, cz) {
    return (((cx | 0) + CELL_OFFSET) << 10) + ((cz | 0) + CELL_OFFSET);
  }

  canPlace(x, z, radius) {
    const large = this.large;
    for (let i = 0; i < large.length; i++) {
      const item = large[i];
      const minSep = radius + item.r;
      const dx = x - item.x;
      const dz = z - item.z;
      if (dx * dx + dz * dz < minSep * minSep) return false;
    }
    const rPad = radius + 7;
    const cs = this.cellSize;
    const cx0 = Math.floor((x - rPad) / cs) | 0;
    const cx1 = Math.floor((x + rPad) / cs) | 0;
    const cz0 = Math.floor((z - rPad) / cs) | 0;
    const cz1 = Math.floor((z + rPad) / cs) | 0;

    for (let cz = cz0; cz <= cz1; cz++) {
      const zPart = (cz + CELL_OFFSET) | 0;
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = (((cx + CELL_OFFSET) << 10) + zPart) | 0;
        const arr = this.buckets.get(key);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const item = arr[i];
          const minSep = radius + item.r;
          const dx = x - item.x;
          const dz = z - item.z;
          if (dx * dx + dz * dz < minSep * minSep) return false;
        }
      }
    }
    return true;
  }

  register(x, z, radius) {
    const cs = this.cellSize;
    if (radius > LARGE_RADIUS) {
      this.large.push({ x, z, r: radius });
      return;
    }
    const cx = Math.floor(x / cs) | 0;
    const cz = Math.floor(z / cs) | 0;
    const key = (((cx + CELL_OFFSET) << 10) + (cz + CELL_OFFSET)) | 0;
    let arr = this.buckets.get(key);
    if (!arr) {
      arr = [];
      this.buckets.set(key, arr);
    }
    arr.push({ x, z, r: radius });
  }

  /** Quita una reserva hecha con los mismos valores (un objeto que al final no se colocó). */
  unregister(x, z, radius) {
    const cs = this.cellSize;
    const arr = radius > LARGE_RADIUS ? this.large : this.buckets.get(this._key(Math.floor(x / cs), Math.floor(z / cs)));
    const i = arr ? arr.findIndex((o) => o.x === x && o.z === z && o.r === radius) : -1;
    if (i >= 0) arr.splice(i, 1);
    return i >= 0;
  }
}

/**
 * Índice espacial de colisionadores (cajas AABB y cilindros verticales) con consultas sin asignaciones.
 */
export class SpatialCollisionIndex {
  /**
   * @param {number} [cellSize] celda de la rejilla general (m)
   * @param {number} [fineCellSize] celda de la rejilla fina para cajas pequeñas y densas (proxy de edificaciones)
   */
  constructor(cellSize = 10, fineCellSize = 2) {
    this.cellSize = cellSize;
    this.cells = new Map();
    // Rejilla fina: en una celda de 10 m caben cientos de cajas del proxy de una edificación; aquí se filtran
    // por distancia exacta. fineBuckets guarda las mismas cajas por celda general para querySegmentXZ.
    this.fineCellSize = fineCellSize;
    this.fineCells = new Map();
    this.fineBuckets = new Map();
    this.allColliders = [];
    this._stamps = new Int32Array(2048);
    this._queryStamp = 0;
    this._nearOut = [];
    this._segmentOut = [];
  }

  _ensureStampCapacity(id) {
    if (id < this._stamps.length) return;
    const nextCap = Math.max(id + 1, this._stamps.length * 2);
    const grown = new Int32Array(nextCap);
    grown.set(this._stamps);
    this._stamps = grown;
  }

  _nextStamp() {
    let next = (this._queryStamp + 1) | 0;
    if (next >= MAX_QUERY_STAMP || next <= 0) {
      this._stamps.fill(0);
      next = 1;
    }
    this._queryStamp = next;
    return next;
  }

  /**
   * @param {boolean} [fine] true: va a la rejilla fina (cajas pequeñas en grupos densos, p. ej. el proxy de una
   *   edificación); queryNear las devuelve solo si su huella XZ está a menos de `radius` del punto.
   */
  addBox(minX, maxX, minY, maxY, minZ, maxZ, walkableTop = false, tag = 'wall', meta = null, fine = false) {
    const col = { type: 'box', minX, maxX, minY, maxY, minZ, maxZ, walkableTop, tag, enabled: true, meta };
    const id = this.allColliders.length;
    this.allColliders.push(col);
    this._ensureStampCapacity(id);
    if (fine) {
      insertIdInCells(this.fineCells, this.fineCellSize, minX, maxX, minZ, maxZ, id);
      insertIdInCells(this.fineBuckets, this.cellSize, minX, maxX, minZ, maxZ, id);
    } else {
      insertIdInCells(this.cells, this.cellSize, minX, maxX, minZ, maxZ, id);
    }
    return col;
  }

  /**
   * Añade un colisionador ya creado (el mismo objeto: quien lo guarda puede seguir apagándolo con `enabled`). Lo usa el
   * Gran Malecón unido, que trae los colisionadores de cada sector ya corridos a su lugar.
   * @param {any} col caja o cilindro con el formato de addBox / addCylinder
   */
  adopt(col) {
    const id = this.allColliders.length;
    this.allColliders.push(col);
    this._ensureStampCapacity(id);
    if (col.type === 'cylinder') insertIdInCells(this.cells, this.cellSize, col.x - col.r, col.x + col.r, col.z - col.r, col.z + col.r, id);
    else insertIdInCells(this.cells, this.cellSize, col.minX, col.maxX, col.minZ, col.maxZ, id);
    return col;
  }

  addCylinder(x, z, radius, minY, maxY, tag = 'trunk', meta = null) {
    const col = { type: 'cylinder', x, z, r: radius, minY, maxY, walkableTop: false, tag, enabled: true, meta };
    const id = this.allColliders.length;
    this.allColliders.push(col);
    this._ensureStampCapacity(id);
    const cs = this.cellSize;
    const cx0 = Math.floor((x - radius) / cs) | 0;
    const cx1 = Math.floor((x + radius) / cs) | 0;
    const cz0 = Math.floor((z - radius) / cs) | 0;
    const cz1 = Math.floor((z + radius) / cs) | 0;
    for (let cz = cz0; cz <= cz1; cz++) {
      const zPart = (cz + CELL_OFFSET) | 0;
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = (((cx + CELL_OFFSET) << CELL_SHIFT) + zPart) | 0;
        let list = this.cells.get(k);
        if (!list) {
          list = [];
          this.cells.set(k, list);
        }
        list.push(id);
      }
    }
    return col;
  }

  /**
   * Colisionadores cerca de (x, z). Las cajas de la rejilla general vienen por celda (pueden estar más lejos que
   * `radius`); las de la rejilla fina solo si su huella está a `fineRadius` o menos (por defecto, `radius`).
   * @param {number} x
   * @param {number} z
   * @param {number} radius
   * @param {any[]} [out]
   * @param {number} [fineRadius]
   */
  queryNear(x, z, radius, out, fineRadius = radius) {
    const customOut = Array.isArray(out);
    const target = customOut ? out : this._nearOut;
    const cs = this.cellSize;
    const cx0 = Math.floor((x - radius) / cs) | 0;
    const cx1 = Math.floor((x + radius) / cs) | 0;
    const cz0 = Math.floor((z - radius) / cs) | 0;
    const cz1 = Math.floor((z + radius) / cs) | 0;
    let count = 0;
    const stamp = this._nextStamp();
    const stamps = this._stamps;
    const all = this.allColliders;
    for (let cz = cz0; cz <= cz1; cz++) {
      const zPart = (cz + CELL_OFFSET) | 0;
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = (((cx + CELL_OFFSET) << CELL_SHIFT) + zPart) | 0;
        const list = this.cells.get(key);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const id = list[i];
          if (stamps[id] !== stamp) {
            stamps[id] = stamp;
            target[count++] = all[id];
          }
        }
      }
    }
    if (this.fineCells.size > 0) {
      const fs = this.fineCellSize;
      const fx0 = Math.floor((x - fineRadius) / fs) | 0;
      const fx1 = Math.floor((x + fineRadius) / fs) | 0;
      const fz0 = Math.floor((z - fineRadius) / fs) | 0;
      const fz1 = Math.floor((z + fineRadius) / fs) | 0;
      const r2 = fineRadius * fineRadius;
      for (let cz = fz0; cz <= fz1; cz++) {
        const zPart = (cz + CELL_OFFSET) | 0;
        for (let cx = fx0; cx <= fx1; cx++) {
          const list = this.fineCells.get((((cx + CELL_OFFSET) << CELL_SHIFT) + zPart) | 0);
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const id = list[i];
            if (stamps[id] === stamp) continue;
            stamps[id] = stamp;
            const c = all[id];
            const dx = c.minX > x ? c.minX - x : (x > c.maxX ? x - c.maxX : 0);
            const dz = c.minZ > z ? c.minZ - z : (z > c.maxZ ? z - c.maxZ : 0);
            if (dx * dx + dz * dz <= r2) target[count++] = c;
          }
        }
      }
    }
    if (count === 0 && !customOut) return EMPTY_RESULTS;
    target.length = count;
    return target;
  }

  querySegmentXZ(x0, z0, x1, z1, out) {
    const customOut = Array.isArray(out);
    const target = customOut ? out : this._segmentOut;
    const cs = this.cellSize;
    const minX = (x0 < x1 ? x0 : x1) - 1;
    const maxX = (x0 > x1 ? x0 : x1) + 1;
    const minZ = (z0 < z1 ? z0 : z1) - 1;
    const maxZ = (z0 > z1 ? z0 : z1) + 1;
    const cx0 = Math.floor(minX / cs) | 0;
    const cx1 = Math.floor(maxX / cs) | 0;
    const cz0 = Math.floor(minZ / cs) | 0;
    const cz1 = Math.floor(maxZ / cs) | 0;
    let count = 0;
    const stamp = this._nextStamp();
    const stamps = this._stamps;
    const all = this.allColliders;
    for (let cz = cz0; cz <= cz1; cz++) {
      const zPart = (cz + CELL_OFFSET) | 0;
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = (((cx + CELL_OFFSET) << CELL_SHIFT) + zPart) | 0;
        const list = this.cells.get(key);
        if (list) {
          for (let i = 0; i < list.length; i++) {
            const id = list[i];
            if (stamps[id] !== stamp) {
              stamps[id] = stamp;
              target[count++] = all[id];
            }
          }
        }
        const fineList = this.fineBuckets.get(key);
        if (!fineList) continue;
        for (let i = 0; i < fineList.length; i++) {
          const id = fineList[i];
          if (stamps[id] !== stamp) {
            stamps[id] = stamp;
            target[count++] = all[id];
          }
        }
      }
    }
    if (count === 0 && !customOut) return EMPTY_RESULTS;
    target.length = count;
    return target;
  }
}

/** Registra `id` en las celdas de `cells` (lado `cs`) que cubre el rectángulo XZ dado. */
function insertIdInCells(cells, cs, minX, maxX, minZ, maxZ, id) {
  const cx0 = Math.floor(minX / cs) | 0;
  const cx1 = Math.floor(maxX / cs) | 0;
  const cz0 = Math.floor(minZ / cs) | 0;
  const cz1 = Math.floor(maxZ / cs) | 0;
  for (let cz = cz0; cz <= cz1; cz++) {
    const zPart = (cz + CELL_OFFSET) | 0;
    for (let cx = cx0; cx <= cx1; cx++) {
      const k = (((cx + CELL_OFFSET) << CELL_SHIFT) + zPart) | 0;
      let list = cells.get(k);
      if (!list) {
        list = [];
        cells.set(k, list);
      }
      list.push(id);
    }
  }
}
