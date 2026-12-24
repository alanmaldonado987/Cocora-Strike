// tools/rust/huellaProto.mjs
// Lo que rust/cocora-proto debe dar, sacado del código vivo de shared/: la lista plana de cada tabla binaria del
// world_tick (flatFromJs), los mensajes de prueba de WorldTickEncoder (mensajesProto) y filas sueltas con lo que escriben
// packRows y packDeltaRows (mensajesEscritura). Lo usan vectoresProto.mjs, hornearProto.mjs y test/cocoraWasm.test.js.
//
// Lista plana: primero el número de filas. En las tablas simples siguen las celdas de cada fila. En Jugadores, cada
// fila es `id`, `máscara` y solo las celdas presentes. Un texto es su índice, un prefijo es su número y NaN es «está
// en los escapes» (un entero dividido por su escala nunca da NaN).

import {
  PLAYER_HOT_COLUMNS,
  WILDLIFE_COLUMNS,
  VEHICLE_COLUMNS,
  DRONE_COLUMNS,
  StringTable,
  columnsFor,
  packDeltaRows,
  packRows,
  unpackRows,
  unpackDeltaRows
} from '../../shared/snapshotBinary.js';
import {
  PLAYER_HOT_FIELDS,
  WILDLIFE_FIELDS,
  VEHICLE_FIELDS,
  DRONE_HOT_FIELDS,
  WorldTickEncoder
} from '../../shared/snapshotCodec.js';
import { createRNG } from '../../shared/math.js';

/** Las cuatro tablas, en el orden de su tableId. */
export const TABLAS = Object.freeze(
  [
    ['JUGADORES', 'PLAYER_HOT_COLUMNS', PLAYER_HOT_FIELDS, PLAYER_HOT_COLUMNS, 'pb'],
    ['FAUNA', 'WILDLIFE_COLUMNS', WILDLIFE_FIELDS, WILDLIFE_COLUMNS, 'wb'],
    ['VEHICULOS', 'VEHICLE_COLUMNS', VEHICLE_FIELDS, VEHICLE_COLUMNS, 'vb'],
    ['DRONES', 'DRONE_COLUMNS', DRONE_HOT_FIELDS, DRONE_COLUMNS, 'db']
  ].map(([nombre, origen, campos, spec, clave]) =>
    Object.freeze({ nombre, origen, campos, columnas: columnsFor(campos, spec), clave })
  )
);

/** Índices como textos (255 es el centinela): una celda de texto sale como su índice. */
const INDICES = Array.from({ length: 255 }, (_, i) => i);
/** Todo escape sale NaN. */
const ESCAPES = /** @type {Map<string, any>} */ (/** @type {unknown} */ ({ get: () => NaN }));
/** Celda que el mensaje diferencial no trae. */
const AUSENTE = Symbol('ausente');

/**
 * La lista plana de una tabla, leída con unpackDeltaRows (Jugadores) o unpackRows (las demás).
 * @param {number} tableId
 * @param {ArrayBuffer | ArrayBufferView} data
 * @returns {number[]}
 */
export function flatFromJs(tableId, data) {
  const { columnas } = TABLAS[tableId];
  const numero = (v, c) => {
    const col = columnas[c];
    return col.type === 'prefixed' && typeof v === 'string' ? Number(v.slice(col.prefix.length)) : v;
  };
  if (tableId !== 0) {
    const rows = unpackRows(data, columnas, INDICES, ESCAPES, tableId);
    return [rows.length, ...rows.flatMap((row) => row.map(numero))];
  }
  // Con una base llena de AUSENTE, lo que queda sin tocar es lo que no venía; la máscara sale de ahí (el codificador
  // no enciende bits que no tengan columna)
  const base = new Array(columnas.length).fill(AUSENTE);
  const { rows, rowIds } = unpackDeltaRows(data, columnas, INDICES, ESCAPES, tableId, () => base);
  const out = [rows.length];
  rows.forEach((row, r) => {
    let mask = 0;
    const celdas = [];
    row.forEach((v, c) => {
      if (v === AUSENTE) return;
      mask |= 1 << c;
      celdas.push(numero(v, c));
    });
    out.push(rowIds[r], mask >>> 0, ...celdas);
  });
  return out;
}

const TEXTOS = ['ground', 'air', 'swim', 'walk', 'idle', 'fists', 'rifle', 'puma', 'oso', 'wander', 'flee', 'jeep', ''];

/** Un valor para una columna: casi siempre cabe; a veces es de los que viajan como escape. */
function valor(rng, col, textoUnico) {
  const azar = rng();
  const elegir = (lista) => lista[Math.floor(rng() * lista.length)];
  if (col.type === 'i32') {
    if (azar < 0.02) return null;
    if (azar < 0.04) return Math.round(rng() * 1000) + 0.0000123; // decimales de más
    if (azar < 0.06) return elegir([3e9, -2147483648 / col.scale, 2147483647 / col.scale, -0]);
    return Math.round((rng() * 1400 - 700) * col.scale) / col.scale;
  }
  if (col.type === 'u8' || col.type === 'u16') {
    const max = col.type === 'u8' ? 255 : 65535;
    if (azar < 0.02) return null;
    if (azar < 0.05) return max; // el centinela
    if (azar < 0.07) return elegir([-1, max + 1, max - 1, 0]);
    return Math.floor(rng() * max);
  }
  if (col.type === 'prefixed') {
    const n = Math.floor(rng() * 600);
    if (azar < 0.06) return elegir([null, `${col.prefix}007`, `${col.prefix}65535`, 'otro', `${col.prefix}${n}x`]);
    return `${col.prefix}${n}`;
  }
  if (textoUnico) return textoUnico();
  return azar < 0.03 ? null : elegir(TEXTOS);
}

/**
 * Las tablas binarias de `ticksPorGrupo` ticks con 0, 1, 12 y 40 jugadores (un solo codificador, con su diferencial),
 * más fauna, vehículos y drones que aparecen y desaparecen.
 * @param {number} seed
 * @param {number} ticksPorGrupo
 * @returns {{ tableId: number, data: ArrayBuffer, escapes: any[] }[]} `escapes` son los de todo el mensaje (`bx`)
 */
export function mensajesProto(seed, ticksPorGrupo) {
  const rng = createRNG(seed);
  const encoder = new WorldTickEncoder();
  const players = {};
  const mensajes = [];
  let unicos = 0;
  const textoUnico = () => `texto_${unicos++}`;

  const objeto = (tabla, unico) =>
    Object.fromEntries(TABLAS[tabla].campos.map((k, c) => [k, valor(rng, TABLAS[tabla].columnas[c], unico)]));
  const lista = (tabla, n, unico) => Array.from({ length: n }, () => objeto(tabla, unico));

  let tick = 0;
  for (const cuantos of [0, 1, 12, 40]) {
    for (let t = 0; t < ticksPorGrupo; t++, tick++) {
      for (let i = 0; i < cuantos; i++) {
        const id = `p${i}`;
        if (!players[id]) {
          players[id] = objeto(0);
          continue;
        }
        // Cambia solo una parte de los campos (algunos jugadores, ninguno): máscaras parciales
        if (rng() < 0.1) continue;
        TABLAS[0].campos.forEach((k, c) => {
          if (rng() < 0.2) players[id][k] = valor(rng, TABLAS[0].columnas[c]);
        });
      }
      // Ticks 8 y 108: más de 255 textos distintos en un mensaje (la tabla de cadenas se llena)
      const lleno = tick % 100 === 8;
      const msg = encoder.encode({
        t: tick,
        players,
        wildlife: lista(1, lleno ? 100 : Math.floor(rng() * 6), lleno ? textoUnico : undefined),
        plane: null,
        storm: null,
        aliveCount: cuantos,
        vehicles: lista(2, Math.floor(rng() * 4)),
        drones: tick % 7 < 4 ? lista(3, 1 + Math.floor(rng() * 2)) : []
      });
      TABLAS.forEach(({ clave }, tableId) => {
        if (msg[clave]) mensajes.push({ tableId, data: msg[clave], escapes: msg.bx ?? [] });
      });
    }
  }
  return mensajes;
}

/**
 * Mensajes con las filas de entrada y lo que escriben packDeltaRows (Jugadores) y packRows (las demás): los bytes, la
 * tabla de cadenas y los escapes, que comparten las tablas de un mismo mensaje.
 * @param {number} seed
 * @param {number} cuantos
 */
export function mensajesEscritura(seed, cuantos) {
  const rng = createRNG(seed);
  let unicos = 0;
  const textoUnico = () => `texto_${unicos++}`;
  const fila = (tabla, unico) => TABLAS[tabla].columnas.map((col) => valor(rng, col, unico));
  /** @type {any[][]} la última fila de cada jugador */
  const antes = [];
  const mensajes = [];
  for (let m = 0; m < cuantos; m++) {
    const strings = new StringTable();
    const escapes = [];
    const tablas = [];
    const ids = [];
    const filas = [];
    const bases = [];
    for (let i = 0; i < m % 7; i++) {
      const base = antes[i] && rng() < 0.85 ? antes[i] : null;
      const nueva = base ? base.map((v, c) => (rng() < 0.2 ? valor(rng, TABLAS[0].columnas[c]) : v)) : fila(0);
      antes[i] = nueva;
      ids.push(i);
      filas.push(nueva);
      bases.push(base);
    }
    const poner = (id, data, resto) => tablas.push({ id, hex: Buffer.from(data).toString('hex'), ...resto });
    poner(0, packDeltaRows(filas, bases, ids, TABLAS[0].columnas, strings, escapes, 0), { filas, bases, ids });
    const lleno = m % 10 === 5; // más de 255 textos: la tabla de cadenas se llena
    for (let t = 1; t < TABLAS.length; t++) {
      const n = lleno && t === 1 ? 90 : Math.floor(rng() * 4);
      const otras = Array.from({ length: n }, () => fila(t, lleno && t === 1 ? textoUnico : undefined));
      poner(t, packRows(otras, TABLAS[t].columnas, strings, escapes, t), { filas: otras });
    }
    mensajes.push({ tablas, st: strings.list, bx: escapes });
  }
  return mensajes;
}
