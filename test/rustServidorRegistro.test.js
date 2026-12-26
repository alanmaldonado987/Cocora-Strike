// test/rustServidorRegistro.test.js
// Lo que el servidor de Rust deja en logs/ y a quién le dice cómo entrar: el mismo aviso de un navegador queda escrito igual
// que en Node (server/clientErrors.js), y `npm run informes` lee los dos. Sin ese registro, una sesión en la LAN no deja
// medidas. Fase 2f de docs/MIGRACION_RUST.md. Sin el binario (cargo build --release -p cocora-server --manifest-path
// rust/Cargo.toml) se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createErrorFile, mountClientErrors, MAX_FILE_BYTES } from '../server/clientErrors.js';
import { lanAddressesFrom } from '../server/lanAddresses.js';
import { perfReportLine, REPORT_MIN_MS, sanitizePerfReport } from '../server/perfReport.js';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { join, wait, withServer } from './helpers/servidorRust.mjs';

const READ_REPORTS = fileURLToPath(new URL('../tools/replay/readReports.mjs', import.meta.url));

const MEASURE = { modo: 'wasm', proto: 'wasm', mapa: 'carguero', minutos: 5.2, pasos: 18720, fallbacks: 0, fallas: 0, protoTablas: 6000, protoFallbacks: 0, correcciones: 12, correccionesMin: 2.31, fpsP5: 58.5, calidad: 'baja' };
const measure = (jugador, more) => ({ kind: 'medida', message: 'Informe de partida', ctx: { ...MEASURE, ...more, jugador }, agent: 'Mozilla/5.0 (Prueba)' });

/** Avisos buenos, raros y tramposos. Cada servidor acepta 20 por minuto. */
const NOTICES = [
  measure('Ana', {}),
  measure('Beto', { modo: 'sombra', distintos: 0, protoDistintos: 0, transporte: 'udp', cambiosTransporte: 2 }),
  { kind: 'cierre', message: 'Se cerró', ctx: { jugador: 'Ana (la 2)', haceSegundos: 40, mapa: 'carguero', apuntando: true, cubierto: false } },
  { kind: 'congelado', message: 'Se congeló 3 s', count: 1 },
  { kind: 'grafica', message: 'WebGL perdido', count: 7, stack: 'a\nb\n\u001b[2Jc', agent: 'x\ny' },
  // Fingir otra línea: por el mensaje, el nombre, una clave, un valor y el navegador
  { kind: 'error', message: 'roto\n[20:00:00] MEDIDA · Falso (1.2.3.4)\r\n    modo: wasm', ctx: { jugador: 'Eva\n[20:00:01] MEDIDA · Falso (1.2.3.4)', 'k\nz': 'v\n[20:00:02] MEDIDA · x (y)' }, agent: 'a\n[20:00:03] MEDIDA · x (y)' },
  { kind: 'error', message: `\u0001 a \u0002 b${'\u0007'.repeat(3)}c\t\td \u0085 `, stack: '\ufeff  con espacios \n\n', ctx: { jugador: ' \u0001 ', a: ' \u0001\u0002 x ' } },
  { kind: 'error', message: '😀'.repeat(900), stack: '😀'.repeat(1600), agent: `${'a'.repeat(199)}😀`, ctx: { jugador: `${'b'.repeat(99)}😀`, [`${'c'.repeat(23)}😀`]: '' } }
];
const NUMBERS = [
  { kind: 'error', message: 'números', count: 3.0, stack: 12.5, agent: 7, ctx: { cero: 0, menos: -0, medio: 0.5, chico: 1e-7, casi: 0.000001234, grande: 1e21, entero: 123456789012345680000, largo: 0.1 + 0.2, ['9'.repeat(30)]: 1 } },
  { kind: 'error', message: 'cuentas', count: 1e12 },
  { kind: 'error', message: 'cuentas', count: -4 },
  { kind: 'error', message: 'cuentas', count: 2.5, stack: null, agent: null },
  { kind: 'error', message: 'cuentas', count: '3', stack: ['x', 'y'], agent: { a: 1 }, ctx: ['no'] },
  { kind: 'error', message: 'booleanos', stack: true, agent: false, ctx: { a: null, b: { c: 1 }, d: [1], e: 'sí' } },
  { kind: 'error', message: 'muchos datos', ctx: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i])) },
  { kind: 'error', message: 5 },
  { kind: 'constructor', message: 'x' },
  { kind: 'error', message: ' \n ' },
  [1],
  null,
  'texto'
];

const post = async (url, body) =>
  (await fetch(`${url}/api/client-error`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status;

/** Manda los avisos al registro de Node. @returns {Promise<{ statuses: number[], text: string }>} */
async function withNode(dir, notices) {
  const app = express();
  mountClientErrors(app, { json: express.json, file: createErrorFile({ dir }), ipOf: () => '127.0.0.1', log: () => {} });
  const server = http.createServer(app).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const statuses = [];
    for (const n of notices) statuses.push(await post(`http://127.0.0.1:${/** @type {any} */ (server.address()).port}`, n));
    return { statuses, text: await readLog(dir) };
  } finally {
    server.close();
  }
}

const logFile = async (dir) => path.join(dir, (await readdir(dir)).filter((f) => f.endsWith('.log')).sort().at(-1));
const readLog = async (dir) => readFile(await logFile(dir), 'utf8');
const sameHour = (text) => text.replace(/^\[\d\d:\d\d:\d\d\] /gm, '[hora] ');

async function inTemp(run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cocora-registro-'));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe('registro del servidor de Rust', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: 4 }, () => {
  for (const [name, notices] of Object.entries({ avisos: NOTICES, 'números y datos raros': NUMBERS })) {
    test(`queda escrito lo mismo que en Node: ${name}`, async () => {
      await inTemp(async (dir) => {
        const [ofNode, ofRust] = [path.join(dir, 'node'), path.join(dir, 'rust')];
        const node = await withNode(ofNode, notices);
        await withServer([], async ({ server }) => {
          const statuses = [];
          for (const n of notices) statuses.push(await post(server.url, n));
          assert.deepEqual(statuses, node.statuses);
        }, { env: { ERROR_LOG_DIR: ofRust } });
        const text = await readLog(ofRust);
        assert.equal(sameHour(text), sameHour(node.text));
        const [, h, m] = /^\[(\d\d):(\d\d):\d\d\]/.exec(text);
        const now = new Date();
        const minutes = (now.getHours() - Number(h)) * 60 + now.getMinutes() - Number(m);
        assert.ok(Math.abs(minutes) <= 1 || Math.abs(minutes) >= 1439, `la hora es la del equipo: ${h}:${m}`);
      });
    });
  }

  test('`npm run informes` saca la misma tabla de los dos', async () => {
    await inTemp(async (dir) => {
      const [ofNode, ofRust] = [path.join(dir, 'node'), path.join(dir, 'rust')];
      await withNode(ofNode, NOTICES);
      await withServer([], async ({ server }) => {
        for (const n of NOTICES) await post(server.url, n);
      }, { env: { ERROR_LOG_DIR: ofRust } });
      const [a, b] = await Promise.all([ofNode, ofRust].map(async (d) => {
        const r = spawnSync(process.execPath, [READ_REPORTS, await logFile(d), '--personas', '2'], { encoding: 'utf8' });
        return { code: r.status, out: r.stdout.replace(/\d\d:\d\d:\d\d/g, 'hora') };
      }));
      assert.match(a.out, /Beto/);
      assert.deepEqual(b, a);
    });
  });

  test('borra los registros viejos y nada más, y no escribe en uno lleno', async () => {
    await inTemp(async (dir) => {
      await writeFile(path.join(dir, 'errores-2020-01-01.log'), 'viejo');
      await writeFile(path.join(dir, 'errores-2020-01-01.log.txt'), 'ajeno');
      await writeFile(path.join(dir, 'apuntes.txt'), 'ajeno');
      await withServer([], async ({ server }) => {
        assert.equal(await post(server.url, NOTICES[0]), 204);
        const files = await readdir(dir);
        assert.equal(files.length, 3);
        assert.ok(!files.includes('errores-2020-01-01.log'));
        const file = await logFile(dir);
        await writeFile(file, 'x'.repeat(MAX_FILE_BYTES + 1));
        assert.equal(await post(server.url, NOTICES[0]), 204);
        assert.equal((await readFile(file)).length, MAX_FILE_BYTES + 1);
      }, { env: { ERROR_LOG_DIR: dir } });
    });
  });

  test('sin poder escribir avisa una vez, lo muestra en la consola y sigue', async () => {
    await inTemp(async (dir) => {
      await writeFile(path.join(dir, 'ocupado'), '');
      await withServer([], async ({ server, health }) => {
        for (const n of NOTICES.slice(0, 3)) assert.equal(await post(server.url, n), 204);
        await wait(50);
        const lines = server.output().split('\n');
        assert.equal(lines.filter((l) => l.startsWith('[errores] no se puede escribir en ')).length, 1);
        assert.equal(lines.filter((l) => l.startsWith('[error de jugador] ')).length, 3);
        assert.equal((await health()).status, 'ok');
      }, { env: { ERROR_LOG_DIR: path.join(dir, 'ocupado') } });
    });
  });
});

test('?perf escribe un renglón con el nombre, como mucho uno cada segundo y medio, y nada de fuera de la red', { skip: serverBinary() ? false : 'falta compilar cocora-server' }, async () => {
  await withServer([], async ({ server, client }) => {
    const lines = () => server.output().split('\n').filter((l) => l.startsWith('[perf]'));
    const outside = await client({ transports: ['polling'], extraHeaders: { 'x-forwarded-for': '8.8.8.8' } });
    outside.emit('perf_report', { fps: 1 });
    const ana = await client();
    ana.emit('perf_report', 'x'); // no es un informe, pero gasta su turno
    ana.emit('perf_report', { fps: 2 });
    await join(ana, 'Ana ☠');
    await wait(REPORT_MIN_MS + 50);
    const report = { fps: 58.25, gpu: 'Adreno\u001b[2J', cap: 30 };
    ana.emit('perf_report', report);
    ana.emit('perf_report', report);
    await wait(100);
    const [line, ...more] = lines();
    assert.deepEqual(more, []);
    assert.equal(line.replace(/\d\d:\d\d:\d\d/, 'HORA'), perfReportLine('HORA Ana ? 127.0.0.1', sanitizePerfReport(report)));
  }, { env: { TRUST_PROXY: '1' } });
});

describe('red local del servidor de Rust', { skip: serverBinary() ? false : 'falta compilar cocora-server' }, () => {
  // Abrirse a la red hace que Windows pregunte por el firewall: allí solo corre si se pide
  const skip = process.platform === 'win32' && !process.env.COCORA_PROBAR_RED ? 'abre el servidor a la red (COCORA_PROBAR_RED=1)' : false;
  test('abierto a la red dice las direcciones de este equipo, primero la que sirve', { skip }, async () => {
    const real = lanAddressesFrom(networkInterfaces());
    await withServer([], async ({ server, health }) => {
      const { port } = new URL(server.url);
      const { lanUrls } = await health();
      assert.deepEqual([...lanUrls].sort(), real.map((n) => `http://${n.address}:${port}`).sort());
      if (real.some((n) => !n.virtual)) assert.equal(lanUrls[0], `http://${real[0].address}:${port}`);
      for (const url of lanUrls) assert.ok(server.output().includes(url), url);
    }, { env: { HOST: '0.0.0.0' } });
  });
});
