// test/readReports.test.js
// tools/replay/readReports.mjs (npm run informes): lee las líneas MEDIDA y los avisos del registro y decide Predicción,
// Correcciones y FPS de la tabla de la fase 1 (docs/MIGRACION_RUST.md). Las líneas las escribe aquí server/clientErrors.js,
// no a mano: si cambia el formato del registro, estas pruebas fallan.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MAX_FILE_BYTES, createErrorFile, mountClientErrors } from '../server/clientErrors.js';
import { createErrorLog } from '../client/js/core/errorLog.js';
import { createWasmReport } from '../client/js/net/wasmReport.js';
import { parseReports, runReports } from '../tools/replay/readReports.mjs';

const CLI = fileURLToPath(new URL('../tools/replay/readReports.mjs', import.meta.url));
/** Nombres inventados, con lo que puede confundir al lector: paréntesis, « · », «: » y «@». */
const ANA = 'Ana (la 2) · x: y';
const BETO = 'Beto@casa';

/** Un registro de verdad: el servidor de errores escribe en una carpeta temporal y se lee lo que quedó. */
function serverLog() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'informes-'));
  let at = new Date(2026, 11, 28, 20, 0, 0);
  const file = createErrorFile({ dir, now: () => at });
  let handler;
  const app = { post: (_path, ...chain) => { handler = chain.at(-1); }, use() {} };
  mountClientErrors(app, { json: () => null, file, ipOf: () => '192.168.1.7', log() {} });
  const res = { status: () => res, end: () => res };
  const clock = (time) => {
    const [h, m, s] = time.split(':').map(Number);
    at = new Date(2026, 11, 28, h, m, s);
  };
  const post = (body) => handler({ body }, res);
  return {
    file,
    post,
    clock,
    /** Una línea MEDIDA como la que manda core/errorLog.js. */
    report(time, jugador, fields) {
      clock(time);
      const { modo, ...rest } = fields;
      post({ kind: 'medida', message: 'Informe de partida', ctx: { modo, jugador, ...rest }, agent: 'Mozilla/5.0 (Windows NT 10.0)' });
    },
    text: () => fs.readFileSync(path.join(dir, 'errores-2026-12-28.log'), 'utf8')
  };
}

const COMMON = { mapa: 'cocora', calidad: 'alta', minutos: 10, fpsP5: 50 };
const WASM = { modo: 'wasm', proto: 'wasm', ...COMMON, pasos: 30000, fallbacks: 3, fallas: 0, protoTablas: 9000, protoFallbacks: 0, correcciones: 12 };
const SOMBRA = { modo: 'sombra', proto: 'sombra', ...COMMON, pasos: 30000, fallbacks: 0, fallas: 0, distintos: 0, protoTablas: 9000, protoDistintos: 0, protoFallbacks: 0, correcciones: 10 };
/** Las dos corridas de la prueba de FPS: la de referencia no tiene simulador de Rust, así que no trae pasos. */
const FPS_JS = { modo: 'js', proto: 'wasm', mapa: 'cocora', calidad: 'baja', minutos: 2, protoTablas: 900, protoFallbacks: 0, correcciones: 0, fpsP5: 60 };
const FPS_WASM = { ...FPS_JS, modo: 'wasm', pasos: 7000, fallbacks: 0, fallas: 0, fpsP5: 58 };
const without = (fields, ...keys) => Object.fromEntries(Object.entries(fields).filter(([k]) => !keys.includes(k)));

/** Las líneas con las que todo pasa: dos personas, cada una en wasm y en sombra. */
const LINES = {
  anaWasm: ['20:10:00', ANA, WASM],
  betoSombra: ['20:10:00', BETO, SOMBRA],
  anaSombra: ['20:30:00', ANA, SOMBRA],
  betoWasm: ['20:30:00', BETO, WASM]
};

/** Una sesión en la que todo pasa: LINES en cada mapa. `change` altera las del Valle; con null, quita esa de todos. */
function writeSession(log, change = {}) {
  ['malecon_rio', 'pueblo_atomico', 'carguero'].forEach((mapa, i) => {
    for (const [key, [, name, fields]] of Object.entries(LINES)) if (change[key] !== null) log.report(`20:0${i + 1}:00`, name, { ...fields, mapa });
  });
  for (const line of Object.values({ ...LINES, ...change })) if (line) log.report(...line);
}

function session(change) {
  const log = serverLog();
  writeSession(log, change);
  return log.text();
}

const run = (text, ...args) => runReports(['registro.log', ...args], () => text);
const people = (text, ...args) => run(text, '--personas', '2', ...args);

test('informes: lee las líneas que escribe el servidor, entre avisos de otras clases y con nombres raros', () => {
  const log = serverLog();
  log.report('20:10:00', ANA, WASM);
  log.clock('20:11:00');
  log.post({ kind: 'error', message: 'roto\n[20:11:00] MEDIDA · Falso (1.1.1.1)\nmodo: wasm', stack: 'en\nalgo', count: 3, ctx: { jugador: ANA, modo: 'wasm' } });
  log.file.write('SERVIDOR\n    [grabación] algo');
  log.report('20:12:00', BETO, SOMBRA);
  const reports = parseReports(log.text());
  assert.deepEqual(reports.map((r) => [r.time, r.name]), [['20:10:00', ANA], ['20:12:00', BETO]]);
  assert.equal(reports[0].fields.modo, 'wasm');
  assert.equal(reports[0].fields.pasos, '30000');
  assert.equal(reports[0].fields.fpsP5, '50');
  // Con la marca de orden de bytes y fines de línea de Windows se lee igual
  assert.deepEqual(parseReports(`\uFEFF${log.text().replace(/\n/g, '\r\n')}`), reports);
});

test('informes: las cuentas que arma net/wasmReport.js pasan por el servidor y se leen', () => {
  const log = serverLog();
  let t = 0;
  const report = createWasmReport({ now: () => t, send: (fields) => log.report('20:10:00', ANA, fields) });
  const sim = {};
  const zero = { sim, steps: 0, fallbacks: 0, failures: 0, mismatches: 0, corrections: 0, protoTables: 0, protoMismatches: 0, protoFallbacks: 0 };
  report.begin(zero, 1);
  report.fps(60);
  t = 120_000;
  report.finish({ ...zero, steps: 7000, corrections: 4, protoTables: 2000 }, { modo: 'sombra', proto: 'sombra', mapa: 'cocora', calidad: 'baja' });
  const [{ fields }] = parseReports(log.text());
  assert.deepEqual(
    [fields.minutos, fields.pasos, fields.fallbacks, fields.fallas, fields.distintos, fields.protoTablas, fields.protoDistintos, fields.protoFallbacks, fields.correcciones, fields.fpsP5],
    ['2', '7000', '0', '0', '0', '2000', '0', '0', '4', '60']
  );
});

test('informes: con todo en orden pasa, muestra la tabla y cuántas líneas dejó cada persona', () => {
  const r = people(session());
  assert.equal(r.code, 0, r.output);
  assert.match(r.output, /Predicción: PASA/);
  assert.match(r.output, /Correcciones: PASA/);
  assert.match(r.output, /hora +persona +modo +mapa +minutos +pasos +fallbacks +fallas +distintos +protoTablas +protoDistintos +correcciones +pingP50 +pingP99 +fpsP5/);
  assert.ok(r.output.includes(`${ANA}: 4 en wasm, 4 en sombra`), r.output);
});

test('informes: el ping y las correcciones de cada mapa, para comparar los dos servidores; sin ping lo dice', () => {
  const pings = (a, b) => ({ pingP50: a, pingP99: b });
  const r = people(session({
    anaWasm: ['20:10:00', ANA, { ...WASM, ...pings(4, 30) }],
    betoSombra: ['20:10:00', BETO, { ...SOMBRA, ...pings(8, 90) }],
    anaSombra: ['20:30:00', ANA, { ...SOMBRA, ...pings(5, 40) }],
    betoWasm: ['20:30:00', BETO, WASM]
  }));
  const lines = r.output.slice(r.output.indexOf('Por mapa')).split('\n');
  assert.deepEqual(lines.slice(1).sort(), [
    '  carguero: sin ping; 1,10 correcciones por minuto (2 personas, 40 min)',
    '  cocora: ping 5 ms, p99 40 ms; 1,10 correcciones por minuto (2 personas, 40 min)',
    '  malecon_rio: sin ping; 1,10 correcciones por minuto (2 personas, 40 min)',
    '  pueblo_atomico: sin ping; 1,10 correcciones por minuto (2 personas, 40 min)'
  ]);
});

test('informes: en un mapa jugado por los dos caminos, el ping y las correcciones van aparte', () => {
  const line = (transporte, pingP50, correcciones, cambiosTransporte = 0) => ({ transporte, pingP50, pingP99: pingP50 * 10, correcciones, cambiosTransporte });
  const r = people(session({
    anaWasm: ['20:10:00', ANA, { ...WASM, ...line('udp', 4, 12) }],
    betoSombra: ['20:10:00', BETO, { ...SOMBRA, ...line('udp', 8, 14, 2) }],
    anaSombra: ['20:30:00', ANA, { ...SOMBRA, ...line('ws', 9, 20) }],
    betoWasm: ['20:30:00', BETO, { ...WASM, pingP50: 11, pingP99: 90 }] // de antes de que hubiera canal: no trae el campo
  }));
  const lines = r.output.slice(r.output.indexOf('Por mapa')).split('\n').filter((l) => l.includes('cocora'));
  assert.deepEqual(lines, [
    '  cocora por UDP: ping 6 ms, p99 60 ms; 1,30 correcciones por minuto (2 personas, 20 min; 2 cambios de camino)',
    '  cocora por WebSocket: ping 10 ms, p99 90 ms; 1,60 correcciones por minuto (2 personas, 20 min)'
  ]);
  assert.match(r.output, /fpsP5 +transporte/);
});

test('informes: cada regla de Predicción, y un campo que falta nunca vale 0', () => {
  const cases = [
    [{ ...WASM, pasos: 0, fallbacks: 0 }, /pasos/],
    [without(WASM, 'pasos'), /falta pasos/],
    [{ ...WASM, fallbacks: 31 }, /fallbacks 31/],
    [without(WASM, 'fallbacks'), /falta fallbacks/],
    [{ ...WASM, fallas: 1 }, /fallas 1/],
    [without(WASM, 'fallas'), /falta fallas/],
    [without(WASM, 'protoTablas'), /falta protoTablas/],
    [{ ...WASM, protoTablas: 0 }, /protoTablas 0/],
    [{ ...WASM, protoFallbacks: 2 }, /protoFallbacks 2/],
    [without(WASM, 'protoFallbacks'), /falta protoFallbacks/],
    [without(WASM, 'proto'), /falta proto\b/],
    [without(SOMBRA, 'distintos'), /falta distintos/],
    [{ ...SOMBRA, distintos: 1 }, /distintos 1/],
    [without(SOMBRA, 'protoDistintos'), /falta protoDistintos/],
    [{ ...SOMBRA, protoDistintos: 4 }, /protoDistintos 4/],
    [without(WASM, 'modo'), /falta modo/]
  ];
  for (const [fields, problem] of cases) {
    const r = people(session({ extra: ['20:40:05', ANA, fields] }));
    assert.equal(r.code, 1, r.output);
    assert.match(r.output, /Predicción: NO PASA/);
    const line = r.output.split('\n').find((l) => l.startsWith(`  20:40:05 ${ANA}: `));
    assert.ok(line, r.output);
    assert.match(line, problem);
  }
  // El límite de fallbacks es el 0,1 % justo; con proto js no se piden sus cuentas
  assert.equal(people(session({ extra: ['20:40:05', ANA, { ...WASM, fallbacks: 30 }] })).code, 0);
  assert.equal(people(session({ extra: ['20:40:05', ANA, { ...without(WASM, 'protoTablas', 'protoFallbacks'), proto: 'js' }] })).code, 0);
});

test('informes: sin líneas, o con alguien sin informe en un modo, no pasa', () => {
  const none = people('');
  assert.equal(none.code, 1);
  assert.match(none.output, /Predicción: NO PASA/);
  assert.match(none.output, /Correcciones: sin datos/);

  const noSombra = people(session({ anaSombra: null }));
  assert.equal(noSombra.code, 1);
  assert.ok(noSombra.output.includes(`${ANA}: sin ninguna línea en sombra`), noSombra.output);

  const missing = run(session(), '--personas', '3');
  assert.equal(missing.code, 1);
  assert.match(missing.output, /2 de 3 personas/);
});

test('informes: las líneas js de la prueba de FPS no cuentan en nada y se dice cuántas hubo', () => {
  const js = { modo: 'js', proto: 'wasm', ...COMMON, protoTablas: 900, protoFallbacks: 0, correcciones: 500 };
  const r = people(session({ extra: ['20:40:00', ANA, js] }));
  assert.equal(r.code, 0, r.output);
  assert.match(r.output, /1 línea en js/);
});

test('informes: Correcciones suma por persona y modo en cada mapa, y resta las medianas', () => {
  // Ana en wasm: (12 + 48) / 20 = 3 por minuto; Beto: 1,2. Mediana 2,1 frente a 1 en sombra; en los otros tres mapas, 0,2
  const some = people(session({ extra: ['20:40:00', ANA, { ...WASM, correcciones: 48 }] }));
  assert.match(some.output, /cocora: wasm 2,10 \(2 personas, 30 min\), sombra 1,00 \(2 personas, 20 min\), diferencia 1,10/);
  assert.match(some.output, /Correcciones: PASA: 0,4[23]/);
  // Un mapa que pasa de 1 se avisa, sin bloquear
  assert.match(some.output, /AVISO: cocora: 1,10 de más por minuto/);
  assert.equal(some.output.match(/AVISO: /g).length, 1, some.output);
  assert.equal(some.code, 0, some.output);

  const bad = people(session({ extra: ['20:40:00', ANA, { ...WASM, correcciones: 228 }] }));
  assert.equal(bad.code, 1, bad.output);
  assert.match(bad.output, /Correcciones: NO PASA: 1,55/);
  assert.match(bad.output, /Predicción: PASA/);

  for (const key of ['correcciones', 'minutos', 'mapa']) {
    const lacking = people(session({ extra: ['20:40:00', ANA, without(WASM, key)] }));
    assert.equal(lacking.code, 1);
    assert.match(lacking.output, /Correcciones: sin datos/);
  }
});

/** Las 5 partidas de la guía: el mapa y las correcciones por minuto que hay en ese tipo de partida, con o sin WASM. */
const MATCHES = [['cocora', 6], ['malecon_rio', 6], ['pueblo_atomico', 3], ['pueblo_atomico', 3], ['carguero', 3]];
/** En qué partidas juega con wasm el grupo A (el B, en las demás): el de la guía y el que tuvo antes. */
const ALTERNATE = [1, 3, 5];
const BY_MODE = [1, 2];

/** Una sesión de 7 personas. `excess`: correcciones por minuto de más que da el WASM; `change` altera cada línea. */
function lanSession({ sizeA, wasmOfA, excess, change = (fields) => fields }) {
  const log = serverLog();
  MATCHES.forEach(([mapa, rate], i) => {
    for (let person = 1; person <= 7; person++) {
      const isWasm = (person <= sizeA) === wasmOfA.includes(i + 1);
      const fields = { ...(isWasm ? WASM : SOMBRA), mapa, correcciones: 10 * (rate + (isWasm ? excess : 0)) };
      const line = change(fields, person, i + 1);
      if (line) log.report(`20:${i}0:0${person}`, `P${person}`, line);
    }
  });
  return log.text();
}
const lan = (options, ...args) => run(lanSession(options), '--personas', '7', ...args);

test('informes: Correcciones mide el WASM y no el tipo de partida, con grupos de 3 y 4', () => {
  for (const wasmOfA of [ALTERNATE, BY_MODE]) {
    for (const sizeA of [3, 4]) {
      const same = lan({ sizeA, wasmOfA, excess: 0 });
      assert.equal(same.code, 0, `A = ${sizeA}\n${same.output}`);
      assert.match(same.output, /Correcciones: PASA.* 0,00/);
      const worse = lan({ sizeA, wasmOfA, excess: 3 });
      assert.equal(worse.code, 1, `A = ${sizeA}\n${worse.output}`);
      assert.match(worse.output, /Correcciones: NO PASA.* 3,00/);
      assert.match(worse.output, /Predicción: PASA/);
      const limit = lan({ sizeA, wasmOfA, excess: 1 });
      assert.match(limit.output, /Correcciones: PASA.* 1,00/);
    }
  }
});

test('informes: un mapa medido en un solo modo deja Correcciones sin datos, aunque lo haya vaciado --corte', () => {
  const options = { sizeA: 3, wasmOfA: ALTERNATE, excess: 0 };
  const noShadow = lan({ ...options, change: (fields, _person, match) => (match === 5 && fields.modo === 'sombra' ? null : fields) });
  assert.equal(noShadow.code, 1, noShadow.output);
  assert.match(noShadow.output, /Predicción: PASA/);
  assert.match(noShadow.output, /Correcciones: sin datos/);
  assert.match(noShadow.output, /carguero: .*sin datos en sombra/);

  const cuts = [1, 2, 3, 4, 5, 6, 7].flatMap((person) => ['--corte', `P${person}@20:40:0${person}`]);
  const emptied = lan(options, ...cuts);
  assert.match(emptied.output, /Correcciones: sin datos/);
  assert.match(emptied.output, /7 líneas apartadas/);
});

test('informes: con pocos datos en un mapa, o ninguno, Correcciones no decide', () => {
  /** En el Carguero (partida 5), de un modo solo queda la primera persona, con 1 minuto y 8 correcciones. */
  const scarce = (mode) => {
    let isFirst = true;
    return (fields, _person, match) => {
      if (match !== 5 || fields.modo !== mode) return fields;
      if (!isFirst) return null;
      isFirst = false;
      return { ...fields, minutos: 1, correcciones: 8 };
    };
  };
  for (const sizeA of [3, 4]) {
    const options = { sizeA, wasmOfA: ALTERNATE };
    // Una sola línea en sombra tapaba un exceso de 2 en todos los mapas (daba 0,75)
    const hidden = lan({ ...options, excess: 2, change: scarce('sombra') });
    assert.equal(hidden.code, 1, hidden.output);
    assert.match(hidden.output, /Correcciones: pocos datos \(no pasa\)/);
    assert.match(hidden.output, /carguero: .*pocos datos en sombra: 1 persona, 1 min \(mínimo 2 personas y 5 min\)/);
    // Y una sola en wasm inventaba uno (daba 1,25)
    const invented = lan({ ...options, excess: 0, change: scarce('wasm') });
    assert.equal(invented.code, 1, invented.output);
    assert.match(invented.output, /Correcciones: pocos datos/);
    assert.match(invented.output, /carguero: pocos datos en wasm: 1 persona, 1 min/);
    // Nadie dejó líneas del Carguero
    const absent = lan({ ...options, excess: 0, change: (fields, _person, match) => (match === 5 ? null : fields) });
    assert.equal(absent.code, 1, absent.output);
    assert.match(absent.output, /Correcciones: sin datos/);
    assert.match(absent.output, /carguero: sin datos en wasm, sin datos en sombra/);
  }
  // Los minutos se suman entre personas: 2 de 2,5 alcanzan; 2 de 2, no
  const minutes = (minutos) => lan({ sizeA: 3, wasmOfA: ALTERNATE, excess: 0, change: (fields, person, match) => (match !== 5 ? fields : person === 1 ? null : { ...fields, minutos, correcciones: 3 * minutos }) });
  assert.equal(minutes(2.5).code, 0, minutes(2.5).output);
  assert.match(minutes(2).output, /pocos datos en wasm: 2 personas, 4 min/);
});

test('informes: un mapa con menos correcciones en wasm no descuenta el exceso de otro', () => {
  const extra = { malecon_rio: 5, carguero: -2 };
  for (const sizeA of [3, 4]) {
    const r = lan({ sizeA, wasmOfA: ALTERNATE, excess: 0, change: (fields) => (fields.modo === 'wasm' ? { ...fields, correcciones: fields.correcciones + 10 * (extra[fields.mapa] ?? 0) } : fields) });
    assert.equal(r.code, 1, r.output);
    assert.match(r.output, /Correcciones: NO PASA: 1,25/);
    assert.match(r.output, /carguero: .*diferencia -2,00 \(cuenta como 0\)/);
  }
});

test('informes: dice cuántas líneas dejó cada persona en cada mapa y a quién le falta alguno, sin bloquear', () => {
  const r = lan({ sizeA: 3, wasmOfA: ALTERNATE, excess: 0, change: (fields, person, match) => (person === 2 && match === 5 ? null : fields) });
  assert.equal(r.code, 0, r.output);
  const lineOf = (name) => r.output.split('\n').find((l) => l.startsWith(`  ${name}: `));
  assert.equal(lineOf('P1'), '  P1: 3 en wasm, 2 en sombra; cocora 1, malecon_rio 1, pueblo_atomico 2, carguero 1');
  assert.equal(lineOf('P2'), '  P2: 2 en wasm, 2 en sombra; cocora 1, malecon_rio 1, pueblo_atomico 2, carguero 0 (AVISO: le falta carguero)');
});

/** Un CIERRE DE GOLPE como el que manda core/errorLog.js: sale al volver a entrar, `ago` segundos después. */
function crash(log, time, jugador, ago) {
  log.clock(time);
  log.post({
    kind: 'cierre',
    message: 'La pestaña se cerró de golpe (o se apagó el equipo)',
    ctx: { jugador, mapa: 'carguero', estado: 'a pie', haceSegundos: ago },
    agent: 'Mozilla/5.0 (Windows NT 10.0)'
  });
}

/** La sesión en la que todo pasa, con los avisos que agregue `add`. */
function sessionWith(add) {
  const log = serverLog();
  writeSession(log);
  add(log);
  return log.text();
}

test('informes: un CIERRE DE GOLPE no deja pasar Predicción, salvo que se declare con --explicado', () => {
  const text = sessionWith((log) => {
    crash(log, '20:15:00', ANA, 40);
    crash(log, '20:16:00', BETO, 12);
    crash(log, '20:17:00', '', 30); // se cayó antes de escribir su nombre
  });
  const r = people(text);
  assert.equal(r.code, 1, r.output);
  assert.match(r.output, /Predicción: NO PASA/);
  assert.ok(r.output.includes(`  20:15:00 ${ANA}: CIERRE DE GOLPE hacia las 20:14:20`), r.output);
  assert.ok(r.output.includes(`  20:16:00 ${BETO}: CIERRE DE GOLPE hacia las 20:15:48`), r.output);
  assert.ok(r.output.includes('  20:17:00 sin nombre: CIERRE DE GOLPE hacia las 20:16:30'), r.output);

  const two = ['--explicado', `${ANA}@20:15:00`, '--explicado', `${BETO}@20:16:00`];
  assert.equal(people(text, ...two).code, 1, 'queda el que no tiene nombre');
  const all = people(text, ...two, '--explicado', 'sin nombre@20:17:00');
  assert.equal(all.code, 0, all.output);
  assert.ok(all.output.includes(`3 cierres de golpe explicados:\n    20:15:00 ${ANA}, carguero\n    20:16:00 ${BETO}, carguero\n    20:17:00 sin nombre, carguero\n`), all.output);

  // La hora es la de la línea; un MEDIDA no se explica, y con --fps no va
  for (const wrong of [`${ANA}@20:14:20`, `${ANA}@20:10:00`, 'Nadie@20:15:00', ANA]) {
    const bad = people(text, '--explicado', wrong);
    assert.equal(bad.code, 2, bad.output);
    assert.match(bad.output, /--explicado/);
  }
  assert.equal(run(text, '--fps', ANA, '--explicado', `${ANA}@20:15:00`).code, 2);
});

test('informes: dos líneas de la misma persona y hora piden la opción dos veces', () => {
  const twins = sessionWith((log) => {
    crash(log, '20:17:00', '', 30);
    crash(log, '20:17:00', '', 5);
    log.report('20:50:00', ANA, WASM);
    log.report('20:50:00', ANA, SOMBRA);
  });
  const explain = ['--explicado', 'sin nombre@20:17:00'];
  const cut = ['--corte', `${ANA}@20:50:00`];
  for (const once of [explain, cut]) {
    const r = people(twins, ...once);
    assert.equal(r.code, 2, r.output);
    assert.ok(r.output.startsWith(`${once[0]} "${once[1]}": hay 2 líneas con esa persona y hora`), r.output);
    assert.equal(people(twins, ...once, ...once, ...once).code, 2, 'de más tampoco');
  }
  const both = people(twins, ...explain, ...explain, ...cut, ...cut);
  assert.equal(both.code, 0, both.output);
  assert.match(both.output, /2 cierres de golpe explicados/);
  assert.match(both.output, /2 líneas apartadas/);
});

test('informes: el aviso que manda el navegador al volver a entrar trae el nombre y la hora de la caída', () => {
  const text = sessionWith((log) => {
    const items = new Map();
    const localStorage = { get length() { return items.size; }, key: (i) => [...items.keys()][i] ?? null, getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: (k) => items.delete(k) };
    let now = 1_000_000;
    const page = () => createErrorLog({
      document: { hidden: false, addEventListener() {} },
      addEventListener() {},
      setInterval() {},
      localStorage,
      fetch: (_url, { body }) => { log.clock('20:20:00'); log.post(JSON.parse(body)); }
    }, { now: () => now });
    const lost = page();
    lost.setContext(() => ({ jugador: BETO, mapa: 'cocora' }));
    lost.beat();
    now += 90_000;
    page();
  });
  const r = people(text);
  assert.equal(r.code, 1, r.output);
  assert.ok(r.output.includes(`  20:20:00 ${BETO}: CIERRE DE GOLPE hacia las 20:18:30`), r.output);
});

test('informes: el CIERRE DE GOLPE cuenta si la caída o el aviso están en el rango', () => {
  const at = (time, ago) => people(sessionWith((log) => crash(log, time, ANA, ago)), '--desde', '20:00', '--hasta', '21:00');
  assert.equal(at('21:05:00', 600).code, 1, 'se cayó en la última partida y volvió después');
  assert.equal(at('20:01:00', 600).code, 1, 'avisó dentro del rango');
  assert.equal(at('21:05:00', 60).code, 0, 'todo después');
  assert.equal(at('19:59:00', 60).code, 0, 'todo antes');
  // Se puede declarar aunque la línea quede después de --hasta
  const late = people(sessionWith((log) => crash(log, '21:05:00', ANA, 600)), '--hasta', '21:00', '--explicado', `${ANA}@21:05:00`);
  assert.equal(late.code, 0, late.output);
});

test('informes: CONGELADO, GRÁFICA y ERROR se muestran por persona y no bloquean', () => {
  const text = sessionWith((log) => {
    log.clock('20:12:00');
    log.post({ kind: 'congelado', message: 'El juego dejó de responder', ctx: { jugador: ANA, segundos: 4 } });
    log.post({ kind: 'grafica', message: 'Se perdió WebGL', ctx: { jugador: ANA } });
    log.post({ kind: 'error', message: 'roto\nmodo: wasm', stack: 'en algo', count: 3, ctx: { jugador: BETO } });
    log.clock('22:00:00');
    log.post({ kind: 'error', message: 'después de la sesión', ctx: { jugador: BETO } });
  });
  const r = people(text, '--hasta', '21:00');
  assert.equal(r.code, 0, r.output);
  assert.ok(r.output.includes(`  ${ANA}\n    20:12:00 CONGELADO: El juego dejó de responder\n    20:12:00 GRÁFICA: Se perdió WebGL\n  ${BETO}\n    20:12:00 ERROR (3 veces): roto\n`), r.output);
  assert.ok(!r.output.includes('después de la sesión'));
});

test('informes: una cabecera CIERRE DE GOLPE que no se entiende tampoco deja aprobar', () => {
  const r = people(`${session()}[20:45:00] CIERRE DE GOLPE · sin dirección\n    La pestaña se cerró\n`);
  assert.equal(r.code, 1, r.output);
  assert.match(r.output, /línea CIERRE DE GOLPE que no se entiende.*20:45:00/);
});

test('informes: --corte aparta solo la línea de esa persona y hora, y solo de Correcciones', () => {
  const text = session({
    anaCut: ['20:50:00', ANA, { ...WASM, correcciones: 900, fallas: 1 }],
    betoSame: ['20:50:00', BETO, { ...WASM, correcciones: 12 }]
  });
  const r = people(text, '--corte', `${ANA}@20:50:00`);
  assert.ok(r.output.includes(`1 línea apartada por corte de conexión:\n    20:50:00 ${ANA}, cocora`), r.output);
  assert.match(r.output, /Correcciones: PASA/);
  assert.match(r.output, /Predicción: NO PASA/); // la falla de la línea apartada sigue contando
  assert.equal(r.code, 1);
  // La del compañero en el mismo segundo sigue dentro: apartando las dos cambia la cuenta
  assert.match(people(text, '--corte', `${ANA}@20:50:00`, '--corte', `${BETO}@20:50:00`).output, /2 líneas apartadas/);

  assert.equal(people(text, '--corte', `${ANA}@20:50:01`).code, 2);
  assert.equal(people(text, '--corte', 'Nadie@20:50:00').code, 2);
  assert.equal(people(text, '--corte', ANA).code, 2);
});

test('informes: --desde y --hasta recortan la sesión, con el minuto final entero', () => {
  const text = session({
    before: ['19:59:59', ANA, { ...WASM, fallas: 7 }],
    last: ['21:00:59', ANA, WASM],
    after: ['21:01:00', ANA, { ...WASM, fallas: 7 }]
  });
  const r = people(text, '--desde', '20:00', '--hasta', '21:00');
  assert.equal(r.code, 0, r.output);
  assert.ok(r.output.includes('21:00:59'));
  assert.ok(!r.output.includes('19:59:59') && !r.output.includes('21:01:00'));
  assert.equal(people(text).code, 1);
});

test('informes: --fps compara la última línea js con la última wasm de esa persona, en calidad baja', () => {
  const fps = (jsFps, wasmFps, extra = {}) => session({
    old: ['21:00:00', ANA, { ...FPS_JS, fpsP5: 200 }],
    js: ['21:10:00', ANA, { ...FPS_JS, fpsP5: jsFps }],
    wasm: ['21:20:00', ANA, { ...FPS_WASM, fpsP5: wasmFps, ...extra }],
    other: ['21:30:00', BETO, { ...FPS_WASM, fpsP5: 1 }],
    high: ['21:40:00', ANA, { ...FPS_WASM, calidad: 'alta', fpsP5: 1 }]
  });
  const ok = run(fps(60, 57), '--fps', ANA);
  assert.equal(ok.code, 0, ok.output);
  assert.match(ok.output, /FPS: PASA/);
  assert.match(ok.output, /21:10:00.*60/);
  const slow = run(fps(60, 56), '--fps', ANA);
  assert.equal(slow.code, 1);
  assert.match(slow.output, /FPS: NO PASA/);

  const otherMap = run(fps(60, 57, { mapa: 'carguero' }), '--fps', ANA);
  assert.equal(otherMap.code, 1);
  assert.match(otherMap.output, /FPS: sin datos/);
  for (const args of [['--fps', BETO], ['--fps', ANA, '--desde', '21:15']]) {
    const r = run(fps(60, 57), ...args);
    assert.equal(r.code, 1, r.output);
    assert.match(r.output, /FPS: sin datos/);
  }
  assert.match(run(fps(60, 57), '--fps', BETO).output, /js/);
});

test('informes: uso incorrecto o archivo que no existe salen con 2', () => {
  const text = session();
  const wrong = [
    [],
    ['registro.log'],
    ['registro.log', '--personas', '0'],
    ['registro.log', '--personas', 'siete'],
    ['registro.log', '--personas', '2', '--persona', 'x'],
    ['registro.log', '--personas', '2', 'otro.log'],
    ['registro.log', '--personas', '2', '--desde', '25:00'],
    ['registro.log', '--personas', '2', '--desde', '21:00', '--hasta', '20:00'],
    ['registro.log', '--fps', 'Ana', '--personas', '2'],
    ['registro.log', '--fps', 'Ana', '--corte', 'Ana@20:00:00']
  ];
  for (const args of wrong) assert.equal(runReports(args, () => text).code, 2, args.join(' '));
  const missing = spawnSync(process.execPath, [CLI, path.join(os.tmpdir(), 'no-existe.log'), '--personas', '2'], { encoding: 'utf8' });
  assert.equal(missing.status, 2, missing.stderr);
  assert.match(missing.stdout + missing.stderr, /No existe/);
});

test('informes: --fps no aprueba si la corrida wasm no corrió en Rust', () => {
  const fps = (wasm, js = FPS_JS) => run(session({ js: ['21:10:00', ANA, js], wasm: ['21:20:00', ANA, wasm] }), '--fps', ANA);
  const cases = [
    [without(FPS_WASM, 'pasos', 'fallbacks', 'fallas'), /falta pasos/],
    [{ ...FPS_WASM, fallbacks: 7000, fallas: 1 }, /fallbacks 7000.*fallas 1/],
    [{ ...FPS_WASM, protoFallbacks: 3 }, /protoFallbacks 3/]
  ];
  for (const [wasm, problem] of cases) {
    const r = fps(wasm);
    assert.equal(r.code, 1, r.output);
    assert.match(r.output, /FPS: sin datos \(no pasa\)/);
    assert.match(r.output, problem);
  }
  assert.equal(fps(FPS_WASM).code, 0);
});

test('informes: --fps no aprueba si falta el mapa o el fpsP5 es negativo', () => {
  const fps = (js, wasm) => run(session({ js: ['21:10:00', ANA, js], wasm: ['21:20:00', ANA, wasm] }), '--fps', ANA);
  for (const [js, wasm] of [[without(FPS_JS, 'mapa'), without(FPS_WASM, 'mapa')], [{ ...FPS_JS, fpsP5: -60 }, FPS_WASM], [FPS_JS, { ...FPS_WASM, fpsP5: -1 }]]) {
    const r = fps(js, wasm);
    assert.equal(r.code, 1, r.output);
    assert.match(r.output, /FPS: sin datos/);
  }
});

test('informes: con el registro lleno no aprueba nada, desde donde el servidor deja de escribir', () => {
  const log = serverLog();
  writeSession(log, { js: ['21:10:00', ANA, FPS_JS], wasm: ['21:20:00', ANA, FPS_WASM] });
  const pad = (bytes) => log.file.write('x'.repeat(bytes - Buffer.byteLength(log.text()) - '[21:20:00] \n'.length));
  const normal = () => people(log.text(), '--hasta', '21:00');
  const fps = () => run(log.text(), '--fps', ANA, '--desde', '21:00');

  // Justo en el tope el servidor todavía escribe: no se ha perdido nada
  pad(MAX_FILE_BYTES);
  assert.equal(Buffer.byteLength(log.text()), MAX_FILE_BYTES);
  assert.equal(normal().code, 0);
  assert.equal(fps().code, 0);

  // La línea siguiente entra y deja el archivo por encima del tope; las de después ya se rechazan
  log.report('21:30:00', BETO, WASM);
  const full = log.text();
  log.report('21:31:00', BETO, { ...WASM, fallas: 9 });
  assert.equal(log.text(), full);
  for (const r of [normal(), fps()]) {
    assert.equal(r.code, 1, r.output.slice(-600));
    assert.match(r.output, /el registro se llenó: pueden faltar líneas/);
    if (r.output.includes('Correcciones')) assert.match(r.output, /Correcciones: sin datos \(no pasa\): el registro no sirve: mira Predicción/);
    assert.doesNotMatch(r.output, /: PASA/);
  }
});

test('informes: una cabecera MEDIDA rara se lee, y la que no se reconoce no deja aprobar', () => {
  const odd = 'Ana\u2028la otra';
  const read = parseReports(session({ extra: ['20:40:00', odd, { ...WASM, fallas: 2 }] }));
  assert.equal(read.at(-1).name, odd);
  assert.equal(read.at(-1).fields.fallas, '2');

  const broken = `${session()}[20:45:00] MEDIDA · sin dirección\n    Informe de partida\n`;
  const r = people(broken);
  assert.equal(r.code, 1, r.output);
  assert.match(r.output, /línea MEDIDA que no se entiende.*20:45:00/);
  assert.doesNotMatch(r.output, /: PASA/);
  assert.equal(run(broken, '--fps', ANA).code, 1);
  // Fuera del rango pedido no estorba
  assert.equal(people(broken, '--hasta', '20:40').code, 0);
});

test('informes: un número negativo cuenta como que falta', () => {
  for (const [key, problem] of [['fallbacks', /falta fallbacks/], ['fallas', /falta fallas/], ['pasos', /falta pasos/]]) {
    const r = people(session({ extra: ['20:40:05', ANA, { ...WASM, [key]: -5 }] }));
    assert.equal(r.code, 1, r.output);
    assert.match(r.output, problem);
  }
  for (const change of [{ correcciones: -9999 }, { minutos: -10 }]) {
    const r = people(session({ extra: ['20:40:05', ANA, { ...WASM, ...change }] }));
    assert.equal(r.code, 1, r.output);
    assert.match(r.output, /Correcciones: sin datos/);
  }
});

test('informes: --corte sobre una línea js es un error de uso, no aparta nada', () => {
  const text = session({ js: ['20:40:00', ANA, FPS_JS] });
  const r = people(text, '--corte', `${ANA}@20:40:00`);
  assert.equal(r.code, 2, r.output);
});
