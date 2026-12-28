// Informe automático de cada jugador para la sesión en la LAN (client/js/net/wasmReport.js) y la medida cruda del ping
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createWasmReport, percentile } from '../client/js/net/wasmReport.js';
import { createPingMeter, PING_EVERY_MS } from '../client/js/net/pingMeter.js';

const INFO = { modo: 'sombra', proto: 'js', mapa: 'cocora', calidad: 'alta', jugador: 'Ana' };
const SIM = { id: 'sim' };
const totals = (more = {}) => ({ sim: SIM, steps: 0, fallbacks: 0, failures: 0, mismatches: 0, corrections: 0, ...more });

function rig() {
  let now = 0;
  const sent = [];
  const report = createWasmReport({ send: (fields) => sent.push(fields), now: () => now });
  return { report, sent, pass: (s) => { now += s * 1000; } };
}

test('informe: percentil por rango más cercano, y null sin valores', () => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  assert.equal(percentile(values, 0.99), 99);
  assert.equal(percentile(values, 0.5), 50);
  assert.equal(percentile(values, 0.05), 5);
  assert.equal(percentile([7], 0.05), 7);
  assert.equal(percentile([], 0.5), null);
  assert.equal(values[0], 100, 'no ordena el arreglo del que llama');
});

test('informe: dos minutos con 6 correcciones dan 3 por minuto, con la resta de las cuentas y los percentiles', () => {
  const r = rig();
  r.report.begin(totals({ steps: 100, fallbacks: 1, corrections: 4, protoTables: 10, protoMismatches: 1, protoFallbacks: 2 }));
  for (const v of [60, 58, 30]) r.report.fps(v);
  for (const ms of [20.4, 22.6, 90.2]) r.report.ping(ms);
  r.pass(120);
  r.report.finish(totals({ steps: 7300, fallbacks: 3, corrections: 10, protoTables: 4010, protoMismatches: 1, protoFallbacks: 5 }), { ...INFO, proto: 'sombra' });
  assert.deepEqual(r.sent, [{
    ...INFO, proto: 'sombra',
    minutos: 2, pasos: 7200, fallbacks: 2, fallas: 0, distintos: 0, protoTablas: 4000, protoDistintos: 0, protoFallbacks: 3,
    correcciones: 6, correccionesMin: 3, pingP50: 23, pingP99: 90, fpsP50: 58, fpsP5: 30
  }]);
});

test('informe: cuenta los cambios de camino de esa partida, no los de la página', () => {
  const r = rig();
  r.report.begin(totals({ channelSwitches: 3 }));
  r.pass(90);
  r.report.finish(totals({ channelSwitches: 5 }), { ...INFO, transporte: 'udp' });
  assert.equal(r.sent[0].cambiosTransporte, 2);
  assert.equal(r.sent[0].transporte, 'udp');
});

test('informe al salir: a los 90 s manda uno, y el fin de partida no manda otro', () => {
  const r = rig();
  r.report.begin(totals());
  r.pass(90);
  r.report.finish(totals({ steps: 5400 }), INFO);
  r.pass(30);
  r.report.finish(totals({ steps: 7200 }), INFO);
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].minutos, 1.5);
});

test('informe: con menos de un minuto no se manda, y la partida siguiente empieza de cero', () => {
  const r = rig();
  r.report.begin(totals());
  r.pass(59);
  r.report.finish(totals(), INFO);
  assert.equal(r.sent.length, 0);
  r.report.begin(totals({ corrections: 5 }));
  r.pass(60);
  r.report.finish(totals({ corrections: 6 }), INFO);
  assert.equal(r.sent[0].correcciones, 1);
});

test('informe: otra ronda no reinicia el informe en curso', () => {
  const r = rig();
  r.report.begin(totals());
  r.pass(40);
  r.report.begin(totals({ steps: 2400, corrections: 2 }));
  r.pass(40);
  r.report.finish(totals({ steps: 4800, corrections: 4 }), INFO);
  assert.equal(r.sent[0].pasos, 4800);
  assert.equal(r.sent[0].correcciones, 4);
});

test('informe: con otro simulador las cuentas van desde cero', () => {
  const r = rig();
  r.report.begin(totals({ steps: 100, mismatches: 1, corrections: 3 }));
  r.pass(60);
  r.report.finish(totals({ sim: { id: 'otro' }, steps: 3600, mismatches: 2, corrections: 5 }), INFO);
  assert.equal(r.sent[0].pasos, 3600);
  assert.equal(r.sent[0].distintos, 2);
  assert.equal(r.sent[0].correcciones, 2, 'las correcciones son de la página: siempre la resta');
  r.report.begin(totals({ steps: 500 }));
  r.pass(60);
  r.report.finish(totals({ steps: 20 }), INFO);
  assert.equal(r.sent[1].pasos, 20, 'una cuenta menor que la del principio también es otro simulador');
});

test('informe: lo que no se midió no aparece, en vez de salir en 0', () => {
  const r = rig();
  r.report.begin({ corrections: 0 });
  r.pass(60);
  r.report.finish({ sim: null, steps: undefined, corrections: 0 }, INFO);
  assert.deepEqual(r.sent[0], { ...INFO, minutos: 1, correcciones: 0, correccionesMin: 0 });
});

test('informe: muerto o con la pestaña oculta el tiempo y los FPS no cuentan', () => {
  const r = rig();
  r.report.begin(totals());
  r.report.fps(60);
  r.pass(60);
  r.report.playing(false, 2);
  r.report.fps(3);
  r.pass(600);
  r.report.playing(true, 50); // las 48 de la pausa no cuentan
  r.report.fps(1); // la ventana que abarca la pausa
  r.report.fps(50);
  r.pass(60);
  r.report.finish(totals({ corrections: 52 }), INFO);
  assert.equal(r.sent[0].minutos, 2);
  assert.equal(r.sent[0].correcciones, 4);
  assert.equal(r.sent[0].correccionesMin, 2);
  assert.equal(r.sent[0].fpsP5, 50);
});

test('ping: onSample recibe la medida cruda de cada respuesta', () => {
  let now = 0;
  const asked = [];
  const samples = [];
  const meter = createPingMeter({ clock: () => now, send: (reply) => asked.push(reply) > 0, onUpdate() {}, onSample: (ms) => samples.push(ms) });
  for (const ms of [20.5, 300]) {
    now += PING_EVERY_MS;
    meter.tick();
    now += ms;
    asked.at(-1)();
  }
  assert.deepEqual(samples, [20.5, 300]);
});

test('informe: en modo wasm no hay distintos ni protoDistintos, porque no se compara nada', () => {
  const r = rig();
  r.report.begin(totals({ protoTables: 0, protoMismatches: 0, protoFallbacks: 0 }));
  r.pass(60);
  r.report.finish(totals({ steps: 100, protoTables: 50, protoMismatches: 0, protoFallbacks: 0 }), { ...INFO, modo: 'wasm', proto: 'wasm' });
  assert.equal('distintos' in r.sent[0], false);
  assert.equal('protoDistintos' in r.sent[0], false);
  assert.equal(r.sent[0].protoTablas, 50);
});

test('informe: en sombra sin ningún paso ni tabla comparados no hay distintos', () => {
  const r = rig();
  r.report.begin(totals({ protoTables: 0, protoMismatches: 0, protoFallbacks: 0 }));
  r.pass(60);
  r.report.finish(totals({ steps: 100, fallbacks: 100, protoTables: 50, protoMismatches: 0, protoFallbacks: 50 }), { ...INFO, proto: 'sombra' });
  assert.equal('distintos' in r.sent[0], false);
  assert.equal('protoDistintos' in r.sent[0], false);
  r.report.begin(totals());
  r.pass(60);
  r.report.finish(totals(), INFO);
  assert.equal('distintos' in r.sent[1], false, 'cero pasos');
  assert.equal('protoTablas' in r.sent[1], false, 'sin decodificador');
});

test('informe: una falla se manda aunque se haya jugado menos de un minuto', () => {
  const casos = [
    [{ steps: 10, failures: 1, fallbacks: 1 }, INFO],
    [{ steps: 10, mismatches: 1 }, INFO],
    [{ steps: 10, protoTables: 5, protoMismatches: 1, protoFallbacks: 0 }, { ...INFO, proto: 'sombra' }]
  ];
  for (const [more, info] of casos) {
    const r = rig();
    r.report.begin(totals({ protoTables: 0, protoMismatches: 0, protoFallbacks: 0 }));
    r.pass(5);
    r.report.finish(totals(more), info);
    assert.equal(r.sent.length, 1, JSON.stringify(more));
  }
  const r = rig(); // sin haber jugado nada: sale, sin correcciones por minuto
  r.report.begin(totals());
  r.report.playing(false, 0);
  r.report.finish(totals({ steps: 1, failures: 1 }), INFO);
  assert.equal(r.sent[0].minutos, 0);
  assert.equal('correccionesMin' in r.sent[0], false);
});

test('informe: otra partida cierra la anterior con sus datos; otra ronda no', () => {
  const r = rig();
  r.report.begin(totals(), 4);
  r.pass(90);
  r.report.closeIfOther(4, totals({ steps: 10 }), INFO);
  assert.equal(r.sent.length, 0, 'la misma partida (otra ronda)');
  r.report.closeIfOther(7, totals({ steps: 5400 }), { ...INFO, mapa: 'carguero' });
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].mapa, 'carguero');
  r.report.begin(totals({ steps: 5400 }), 7);
  r.pass(60);
  r.report.finish(totals({ steps: 9000 }), INFO);
  assert.equal(r.sent[1].pasos, 3600);
});

test('informe: main.js cierra al salir de la página y al llegar otra partida, y pasa las correcciones', async () => {
  const main = await readFile(new URL('../client/js/main.js', import.meta.url), 'utf8');
  const block = main.slice(main.indexOf('if (simWasmMode || urlParams.has(\'protowasm\'))'), main.indexOf('function reportTotals'));
  assert.match(block, /addEventListener\('pagehide', finishReport\)/);
  assert.match(main, /matchId - \(data\.teams\?\.round \?\? 1\)/, 'la partida, sin contar rondas');
  assert.equal(main.match(/^ {4}noteReportMatch\(data\);/gm)?.length, 2, 'al empezar y al entrar a mitad');
  assert.match(main, /wasmReport\.begin\(reportTotals\(\), reportMatch\)/);
  assert.match(main, /playing\([^;]*localPlayer\.predStats\.corrections\)/);
});
