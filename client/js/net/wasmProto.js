// client/js/net/wasmProto.js
// Decodificador de Rust de las tablas binarias del world_tick (?protowasm, fase 1f-2 de docs/MIGRACION_RUST.md): los
// mismos `unpackRows` y `unpackDeltaRows` de shared/snapshotBinary.js, pero las celdas las lee `proto_leer_tabla`
// (rust/cocora-proto). No guarda estado: bases, textos y escapes siguen en WorldTickDecoder, que lo recibe por
// NetworkManager.setUnpack. Si el WASM falla, esa tabla se lee en JS.

import { unpackRows, unpackDeltaRows } from '/shared/snapshotBinary.js';

/** Los bytes de una tabla: en el navegador llega un ArrayBuffer y en Node una vista (Buffer) sobre otro. */
function bytesOf(data) {
  return data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** El valor de una celda de la lista plana: NaN está en los escapes, un texto es su índice y un prefijo su número. */
function cellValue(q, column, strings, escapes, tableId, r, c) {
  if (Number.isNaN(q)) return escapes.get(`${tableId}:${r}:${c}`);
  if (column.type === 'str') return strings[q];
  if (column.type === 'prefixed') return `${column.prefix}${q}`;
  return q;
}

/** La lista debe acabarse justo con la última fila: si no, el WASM es de otras columnas (falta `npm run wasm`). */
function checkLength(flat, used) {
  if (used !== flat.length) throw new Error(`la lista trae ${flat.length} valores y las columnas piden ${used}`);
}

/** `unpackRows` desde la lista plana. */
function rowsFromFlat(flat, columns, strings, escapes, tableId) {
  const n = flat[0];
  const rows = new Array(n);
  let i = 1;
  for (let r = 0; r < n; r++) {
    const row = new Array(columns.length);
    for (let c = 0; c < columns.length; c++) row[c] = cellValue(flat[i++], columns[c], strings, escapes, tableId, r, c);
    rows[r] = row;
  }
  checkLength(flat, i);
  return rows;
}

/**
 * `unpackDeltaRows` desde la lista plana (cada fila: id, máscara y las celdas presentes). La máscara llega cruda: puede
 * traer bits por encima de las columnas, que no tienen celda pero sí hacen que la fila no cuente como completa.
 */
function deltaRowsFromFlat(flat, columns, strings, escapes, tableId, getBase) {
  const n = flat[0];
  const full = columns.length >= 32 ? 0xffffffff : 2 ** columns.length - 1;
  const rows = new Array(n);
  const rowIds = new Array(n);
  let i = 1;
  for (let r = 0; r < n; r++) {
    rowIds[r] = flat[i++];
    const mask = flat[i++];
    const base = mask === full ? null : getBase(rowIds[r]);
    const row = base ? base.slice() : new Array(columns.length);
    for (let c = 0; c < columns.length; c++) {
      if (mask & (1 << c)) row[c] = cellValue(flat[i++], columns[c], strings, escapes, tableId, r, c);
    }
    rows[r] = mask === full || base ? row : null;
  }
  checkLength(flat, i);
  return { rows, rowIds };
}

/** ¿Las mismas filas, celda por celda? (null es una fila diferencial sin base) */
function sameRows(a, b) {
  if (a.length !== b.length) return false;
  for (let r = 0; r < a.length; r++) {
    const x = a[r];
    const y = b[r];
    if (x === null || y === null) {
      if (x !== y) return false;
      continue;
    }
    if (x.length !== y.length) return false;
    for (let c = 0; c < x.length; c++) if (!Object.is(x[c], y[c])) return false;
  }
  return true;
}

function sameDeltaRows(a, b) {
  if (!sameRows(a.rows, b.rows)) return false;
  for (let r = 0; r < a.rowIds.length; r++) if (a.rowIds[r] !== b.rowIds[r]) return false;
  return true;
}

/**
 * Los lectores de WorldTickDecoder con Rust, o null sin WASM o con uno viejo que no trae `proto_leer_tabla`.
 * @param {{ leerTabla?: (tableId: number, bytes: Uint8Array) => Float64Array } | null} wasm de loadWasmSim
 * @param {{ shadow?: boolean }} [options] shadow: lee con los dos, compara y devuelve lo de JS
 */
export function createWasmUnpack(wasm, { shadow = false } = {}) {
  const leerTabla = wasm?.leerTabla;
  if (typeof leerTabla !== 'function') return null;
  /** tables: tablas pedidas; fallbacks: las que leyó JS porque el WASM falló; mismatches: las de la sombra distintas;
   * ms: tiempo en leer y armar las filas con el WASM. */
  const stats = { tables: 0, fallbacks: 0, mismatches: 0, ms: 0 };
  let warnedFallback = false;
  let warnedMismatch = false;

  /** La tabla con el WASM, o null si falló. */
  const read = (fromFlat, data, columns, strings, escapes, tableId, getBase) => {
    stats.tables++;
    const t0 = performance.now();
    let out = null;
    try {
      out = fromFlat(leerTabla(tableId, bytesOf(data)), columns, strings, escapes, tableId, getBase);
    } catch (e) {
      stats.fallbacks++;
      if (!warnedFallback) {
        warnedFallback = true;
        console.warn('[protowasm] una tabla se lee en JS:', e?.message ?? e);
      }
    }
    stats.ms += performance.now() - t0;
    return out;
  };

  const mismatch = (tableId) => {
    stats.mismatches++;
    if (warnedMismatch) return;
    warnedMismatch = true;
    console.warn(`[protowasm] sombra: el WASM difiere de JS en la tabla ${tableId}`);
  };

  return {
    stats,
    /** Misma firma que `unpackRows`. */
    rows(data, columns, strings, escapes, tableId) {
      const out = read(rowsFromFlat, data, columns, strings, escapes, tableId);
      if (out !== null && !shadow) return out;
      const js = unpackRows(data, columns, strings, escapes, tableId);
      if (out !== null && !sameRows(out, js)) mismatch(tableId);
      return js;
    },
    /** Misma firma que `unpackDeltaRows`. */
    deltaRows(data, columns, strings, escapes, tableId, getBase) {
      const out = read(deltaRowsFromFlat, data, columns, strings, escapes, tableId, getBase);
      if (out !== null && !shadow) return out;
      const js = unpackDeltaRows(data, columns, strings, escapes, tableId, getBase);
      if (out !== null && !sameDeltaRows(out, js)) mismatch(tableId);
      return js;
    }
  };
}
