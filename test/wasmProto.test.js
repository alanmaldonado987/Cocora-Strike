// test/wasmProto.test.js
// client/js/net/wasmProto.js (?protowasm): las tablas binarias del world_tick leídas con el WASM dan lo mismo que
// unpackRows y unpackDeltaRows (shared/snapshotBinary.js), dentro de WorldTickDecoder y de NetworkManager.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import { GameRoom } from '../server/gameRoom.js';
import { WorldTickDecoder } from '../shared/snapshotCodec.js';
import {
  StringTable,
  escapeMap,
  packRows,
  packDeltaRows,
  unpackRows,
  unpackDeltaRows
} from '../shared/snapshotBinary.js';
import { TABLAS, flatFromJs, mensajesProto } from '../tools/rust/huellaProto.mjs';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { loadWasmSim } = await import('../client/js/net/wasmSim.js');
const { protoWasmModeFromUrl } = await import('../client/js/net/prediction.js');
const { createWasmUnpack } = await import('../client/js/net/wasmProto.js');

const URL_WASM = new URL('../shared/wasm/cocora_wasm.js', import.meta.url);
const hayWasm = existsSync(URL_WASM);
const SKIP = { skip: !hayWasm && 'sin WASM: npm run wasm' };

/** El módulo cargado con los bytes del .wasm (en Node no hay `fetch` de archivos). */
async function cargar() {
  const bytes = await readFile(new URL('../shared/wasm/cocora_wasm_bg.wasm', import.meta.url));
  const wasm = await loadWasmSim(URL_WASM.href, bytes);
  assert.equal(typeof wasm?.leerTabla, 'function', 'el WASM trae proto_leer_tabla (npm run wasm)');
  return wasm;
}

/** Los `world_tick` de `n` ticks de una partida de verdad (un humano y bots en el Valle). */
function partida(n) {
  const ticks = [];
  const io = {
    emit(name, data) {
      if (name === 'world_tick') ticks.push(data);
    },
    to() {
      return io;
    }
  };
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    const room = new GameRoom(io);
    clearInterval(room.tickInterval);
    room.addHumanPlayer({ id: 'h1', emit() {} }, 'Tester');
    room.configureBots({ botDifficulty: 'normal', botCount: 12 });
    room.startGame({ autoFillBots: false, botCount: 12 });
    for (let i = 0; i < n; i++) {
      now += 50;
      room.tick();
    }
  } finally {
    Date.now = realNow;
  }
  assert.equal(ticks.length, n);
  return ticks;
}

let ticksCache = null;
const ticksDePartida = () => (ticksCache ??= partida(300));

/** Como llega en Node: las tablas en un Buffer que no empieza en el byte 0 de su memoria. */
function comoVistas(msg) {
  const out = { ...msg };
  for (const k of ['pb', 'wb', 'vb', 'db']) {
    if (!msg[k]) continue;
    const buf = Buffer.alloc(msg[k].byteLength + 6);
    buf.set(new Uint8Array(msg[k]), 3);
    out[k] = buf.subarray(3, 3 + msg[k].byteLength);
  }
  return out;
}

/** Las claves de cada fila guardada: una fila de Rust no puede tener más ni menos que la de JS. */
const claves = (dec) => [...dec.lastRows].map(([id, row]) => [id, Object.keys(row)]);

test('protowasm: una partida entera da en cada tick lo mismo que en JS, sin pasos en JS', SKIP, async (t) => {
  const unpack = createWasmUnpack(await cargar());
  const js = new WorldTickDecoder();
  const rust = new WorldTickDecoder({ unpack });
  let conVehiculos = 0;
  ticksDePartida().forEach((msg, i) => {
    const wire = i % 2 ? comoVistas(msg) : msg;
    const a = js.decode(wire);
    const b = rust.decode(wire);
    assert.deepStrictEqual(b, a, `tick ${i}`);
    assert.deepStrictEqual(claves(rust), claves(js), `claves de las filas, tick ${i}`);
    assert.equal(rust.needsKeyframe, js.needsKeyframe);
    if (msg.vb) conVehiculos++;
  });
  assert.ok(conVehiculos > 0, 'la partida manda vehículos');
  assert.ok(unpack.stats.tables > 300);
  assert.equal(unpack.stats.fallbacks, 0);
  assert.equal(unpack.stats.mismatches, 0);
  assert.ok(unpack.stats.ms > 0);
  t.diagnostic(`${unpack.stats.tables} tablas, ${(unpack.stats.ms / unpack.stats.tables).toFixed(4)} ms por tabla`);
});

test('protowasm: las cuatro tablas con escapes, textos, prefijos y filas sin base salen como en JS', SKIP, async () => {
  const unpack = createWasmUnpack(await cargar());
  const textos = Array.from({ length: 255 }, (_, i) => `t${i}`);
  const vistas = new Set();
  let sinBase = 0;
  mensajesProto(91, 40).forEach(({ tableId, data, escapes }, m) => {
    const { columnas } = TABLAS[tableId];
    const esc = escapeMap(escapes);
    vistas.add(tableId);
    if (tableId !== 0) {
      assert.deepStrictEqual(unpack.rows(data, columnas, textos, esc, tableId), unpackRows(data, columnas, textos, esc, tableId), `mensaje ${m}`);
      return;
    }
    // Una base de cada tres falta: esas filas parciales se descartan (null)
    const base = columnas.map((_, c) => `base ${c}`);
    const getBase = (id) => (id % 3 === 0 ? null : base);
    const a = unpackDeltaRows(data, columnas, textos, esc, tableId, getBase);
    sinBase += a.rows.filter((r) => r === null).length;
    assert.deepStrictEqual(unpack.deltaRows(data, columnas, textos, esc, tableId, getBase), a, `mensaje ${m}`);
  });
  assert.equal(vistas.size, TABLAS.length);
  assert.ok(sinBase > 0);
  assert.equal(unpack.stats.fallbacks, 0);
});

test('protowasm: una máscara con el bit 31 encendido no es una fila completa, igual que en JS', SKIP, async () => {
  const unpack = createWasmUnpack(await cargar());
  const { columnas } = TABLAS[0];
  const fila = columnas.map((col) => (col.type === 'str' ? 'walk' : 1));
  const otra = fila.map((v, c) => (c < 2 ? 7 : v));
  const base = columnas.map((_, c) => `base ${c}`);
  // Fila completa (sin previa) y parcial (dos columnas): al bit 31 no le corresponde ninguna celda
  for (const prev of [null, otra]) {
    const textos = new StringTable();
    const data = packDeltaRows([fila], [prev], [5], columnas, textos, [], 0);
    const dv = new DataView(data);
    dv.setUint32(4, (dv.getUint32(4, true) | 0x80000000) >>> 0, true);
    for (const getBase of [() => base, () => null]) {
      const a = unpackDeltaRows(data, columnas, textos.list, new Map(), 0, getBase);
      assert.deepStrictEqual(unpack.deltaRows(data, columnas, textos.list, new Map(), 0, getBase), a);
      assert.equal(a.rows[0] === null, getBase() === null, 'sin base se descarta aunque traiga las 27 celdas');
    }
  }
  assert.equal(unpack.stats.fallbacks, 0);
});

test('protowasm: salto de numeración; sin el tick 40 los dos piden fotograma clave a la vez y se recuperan igual', SKIP, async () => {
  const unpack = createWasmUnpack(await cargar());
  const js = new WorldTickDecoder();
  const rust = new WorldTickDecoder({ unpack });
  const pedidos = [];
  ticksDePartida().forEach((msg, i) => {
    if (i === 40) return;
    assert.deepStrictEqual(rust.decode(msg), js.decode(msg), `tick ${i}`);
    assert.equal(rust.needsKeyframe, js.needsKeyframe, `tick ${i}`);
    if (js.needsKeyframe) pedidos.push(i);
  });
  assert.equal(pedidos[0], 41);
  assert.equal(js.needsKeyframe, false, 'el fotograma clave del tick 200 los recupera');
  assert.equal(unpack.stats.fallbacks, 0);
});

test('protowasm: reconexión; el decodificador nuevo de NetworkManager conserva el elegido', async () => {
  const { NetworkManager } = await import('../client/js/net/network.js');
  const handlers = {};
  const socket = {
    io: { opts: {}, engine: { transport: { name: 'websocket' }, once() {} }, timeout() {} },
    connected: true,
    on: (ev, fn) => (handlers[ev] ??= []).push(fn),
    emit() {}
  };
  const fire = (ev, data) => {
    for (const fn of handlers[ev] || []) fn(data);
  };
  const before = globalThis.window;
  globalThis.window = { io: () => socket };
  try {
    const net = new NetworkManager({ add() {}, remove() {} });
    fire('connect');
    const unpack = createWasmUnpack({ leerTabla: () => new Float64Array(1) });
    const primero = net.tickDecoder;
    net.setUnpack(unpack);
    assert.equal(net.tickDecoder, primero, 'se cambia a mitad de partida sin perder las bases');
    assert.equal(net.tickDecoder.unpack, unpack);
    fire('disconnect', 'transport close');
    fire('connect');
    assert.notEqual(net.tickDecoder, primero);
    assert.equal(net.tickDecoder.unpack, unpack);
  } finally {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  }
});

test('protowasm: mensaje cortado; cuenta un fallback y lanza el mismo error que en JS', SKIP, async (t) => {
  t.mock.method(console, 'warn', () => {});
  const wasm = await cargar();
  const [msg] = ticksDePartida();
  const cortado = { ...msg, pb: msg.pb.slice(0, msg.pb.byteLength - 3) };
  const errorDe = (dec) => {
    try {
      dec.decode(cortado);
    } catch (e) {
      return [e.constructor, e.message];
    }
    return assert.fail('no lanzó');
  };
  for (const shadow of [false, true]) {
    const unpack = createWasmUnpack(wasm, { shadow });
    assert.deepStrictEqual(errorDe(new WorldTickDecoder({ unpack })), errorDe(new WorldTickDecoder()));
    assert.equal(unpack.stats.fallbacks, 1);
  }
});

/** Una tabla de fauna de dos filas. */
function faunaDePrueba() {
  const { columnas } = TABLAS[1];
  const textos = new StringTable();
  const fila = (n) => [`animal_${n}`, 'puma', 1.5, 2, -3, 0.25, 80, 100, 'wander', 'walk', 0.5];
  return { columnas, textos: textos.list, data: packRows([fila(1), fila(2)], columnas, textos, [], 1) };
}

test('protowasm: sombra; con una celda cambiada cuenta una diferencia y devuelve lo de JS', (t) => {
  const aviso = t.mock.method(console, 'warn', () => {});
  const { columnas, textos, data } = faunaDePrueba();
  const fiel = (tabla, bytes) => Float64Array.from(flatFromJs(tabla, bytes));
  const cambiado = (tabla, bytes) => {
    const flat = fiel(tabla, bytes);
    flat[flat.length - 1] += 1;
    return flat;
  };
  const esperado = unpackRows(data, columnas, textos, new Map(), 1);
  for (const [leerTabla, mismatches] of [[fiel, 0], [cambiado, 1]]) {
    const unpack = createWasmUnpack({ leerTabla }, { shadow: true });
    assert.deepStrictEqual(unpack.rows(data, columnas, textos, new Map(), 1), esperado);
    assert.equal(unpack.stats.mismatches, mismatches);
    assert.equal(unpack.stats.fallbacks, 0);
  }
  assert.equal(aviso.mock.callCount(), 1);
});

/** Dos filas de jugadores: una completa y otra parcial (solo `x` e `y`), que sin base se descarta. */
function jugadoresDePrueba() {
  const { columnas } = TABLAS[0];
  const textos = new StringTable();
  const fila = columnas.map((col) => (col.type === 'str' ? 'walk' : 1));
  const parcial = fila.map((v, c) => (c < 2 ? 7 : v));
  const data = packDeltaRows([fila, parcial], [null, fila], [5, 6], columnas, textos, [], 0);
  return { columnas, textos: textos.list, data, fiel: (tabla, bytes) => Float64Array.from(flatFromJs(tabla, bytes)) };
}

test('protowasm: la fila con base es una copia; la base no se toca', () => {
  const { columnas, textos, data, fiel } = jugadoresDePrueba();
  const base = columnas.map((_, c) => `base ${c}`);
  const intacta = [...base];
  const unpack = createWasmUnpack({ leerTabla: fiel });
  const { rows } = unpack.deltaRows(data, columnas, textos, new Map(), 0, () => base);
  assert.equal(unpack.stats.fallbacks, 0);
  assert.equal(rows[1][0], 7);
  assert.notStrictEqual(rows[1], base);
  assert.deepStrictEqual(base, intacta);
});

test('protowasm: sombra de jugadores; una celda, un id o una fila sin base distintos cuentan y sale lo de JS', (t) => {
  t.mock.method(console, 'warn', () => {});
  const { columnas, textos, data, fiel } = jugadoresDePrueba();
  const lee = (u) => u.deltaRows(data, columnas, textos, new Map(), 0, () => null);
  const esperado = unpackDeltaRows(data, columnas, textos, new Map(), 0, () => null);
  assert.equal(esperado.rows[1], null);
  // La lista plana: n, y por fila id, máscara y celdas; la segunda fila empieza tras las 27 celdas de la primera
  const segunda = 3 + columnas.length;
  const cambiar = (i) => (tabla, bytes) => {
    const flat = fiel(tabla, bytes);
    flat[i] += 1;
    return flat;
  };
  /** La segunda fila llega completa (con datos) donde JS la descarta. */
  const conDatos = (tabla, bytes) => {
    const flat = [...fiel(tabla, bytes)];
    const completa = flat.slice(3, segunda);
    return Float64Array.from([...flat.slice(0, segunda + 1), flat[2], ...completa]);
  };
  const casos = { fiel: [fiel, 0], celda: [cambiar(3), 1], id: [cambiar(1), 1], 'fila null': [conDatos, 1] };
  for (const [nombre, [leerTabla, mismatches]] of Object.entries(casos)) {
    const unpack = createWasmUnpack({ leerTabla }, { shadow: true });
    assert.deepStrictEqual(lee(unpack), esperado, nombre);
    assert.equal(unpack.stats.fallbacks, 0, nombre);
    assert.equal(unpack.stats.mismatches, mismatches, nombre);
  }
});

test('protowasm: una lista que no cuadra con las columnas (WASM sin recompilar) se lee en JS', (t) => {
  t.mock.method(console, 'warn', () => {});
  const { columnas, textos, data } = faunaDePrueba();
  const corta = (tabla, bytes) => Float64Array.from(flatFromJs(tabla, bytes)).subarray(0, -1);
  const unpack = createWasmUnpack({ leerTabla: corta });
  assert.deepStrictEqual(unpack.rows(data, columnas, textos, new Map(), 1), unpackRows(data, columnas, textos, new Map(), 1));
  assert.equal(unpack.stats.fallbacks, 1);
});

test('protowasm: sin WASM, o con uno viejo sin proto_leer_tabla, no hay decodificador', () => {
  assert.equal(createWasmUnpack(null), null);
  assert.equal(createWasmUnpack({ leerTabla: undefined }), null);
});

test('protowasm: el modo sale de la URL; sin ?protowasm es null y main.js no importa wasmProto.js', async () => {
  assert.equal(protoWasmModeFromUrl(new URLSearchParams('')), null);
  assert.equal(protoWasmModeFromUrl(new URLSearchParams('?simwasm&debug')), null);
  assert.equal(protoWasmModeFromUrl(new URLSearchParams('?protowasm')), 'wasm');
  assert.equal(protoWasmModeFromUrl(new URLSearchParams('?debug&protowasm=sombra')), 'sombra');
  const src = await readFile(new URL('../client/js/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /^import[^;]*wasmProto\.js/m, 'sin import estático');
  assert.match(src, /if \(urlParams\.has\('protowasm'\)\) prepareWasmProto\(\);/);
  // El informe dice el modo pedido aunque wasmProto.js no cargue: con `js` no se revisarían sus tablas
  assert.match(src, /^const protoWasmMode = protoWasmModeFromUrl\(urlParams\);/m);
  assert.match(src, /^ {4}proto: protoWasmMode \?\? 'js',/m);
});
