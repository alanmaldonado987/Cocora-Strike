// test/rustServidorRegistro.test.js
// Lo que el servidor de Rust deja en logs/ y a quién le dice cómo entrar: el mismo aviso de un navegador queda escrito igual
// que lo dejaba Node, y `npm run informes` lee lo de los dos. Sin ese registro, una sesión en la LAN no deja
// medidas. Fase 2f de docs/MIGRACION_RUST.md. Sin el binario (cargo build --release -p cocora-server --manifest-path
// rust/Cargo.toml) se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lanAddressesFrom } from '../desktop/common/lanAddresses.js';
import { MAX_FILE_BYTES } from '../tools/replay/readReports.mjs';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { nodeAnswers, NOTICES, NUMBERS, postNotices, sameHour } from './helpers/casosRed.mjs';
import { join, wait, withServer } from './helpers/servidorRust.mjs';

const READ_REPORTS = fileURLToPath(new URL('../tools/replay/readReports.mjs', import.meta.url));

const NODE = nodeAnswers().registro;
/** La línea que escribía Node con el informe de la prueba de ?perf. */
const NODE_PERF_LINE = '[perf] HORA Ana ? 127.0.0.1 · 58.3 FPS (?/? ms, peor ?) · CPU ?/? · GPU ? · ? Hz tope 30 · ? llamadas ?k tri ? jug · escena  lienzo  pantalla  ×? ·  gob  · Adreno?[2J ?n ?GB · tex ? js ?MB · red  ·  · en: ';
/** `REPORT_MIN_MS`: entre un informe y otro. */
const REPORT_MIN_MS = 1500;

const logFile = async (dir) => path.join(dir, (await readdir(dir)).filter((f) => f.endsWith('.log')).sort().at(-1));
const readLog = async (dir) => readFile(await logFile(dir), 'utf8');
const post = async (url, body) => (await postNotices(url, [body]))[0];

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
        await withServer([], async ({ server }) => {
          assert.deepEqual(await postNotices(server.url, notices), NODE[name].statuses);
        }, { env: { ERROR_LOG_DIR: dir } });
        const text = await readLog(dir);
        assert.equal(sameHour(text), NODE[name].text);
        const [, h, m] = /^\[(\d\d):(\d\d):\d\d\]/.exec(text);
        const now = new Date();
        const minutes = (now.getHours() - Number(h)) * 60 + now.getMinutes() - Number(m);
        assert.ok(Math.abs(minutes) <= 1 || Math.abs(minutes) >= 1439, `la hora es la del equipo: ${h}:${m}`);
      });
    });
  }

  test('`npm run informes` saca la misma tabla de los dos', async () => {
    await inTemp(async (dir) => {
      const [ofNode, logs] = [path.join(dir, 'errores-2026-12-24.log'), path.join(dir, 'rust')];
      await writeFile(ofNode, NODE.avisos.text);
      await withServer([], async ({ server }) => { await postNotices(server.url, NOTICES); }, { env: { ERROR_LOG_DIR: logs } });
      const [a, b] = [ofNode, await logFile(logs)].map((file) => {
        const r = spawnSync(process.execPath, [READ_REPORTS, file, '--personas', '2'], { encoding: 'utf8' });
        return { code: r.status, out: r.stdout.replace(/\d\d:\d\d:\d\d/g, 'hora') };
      });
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
    assert.equal(line.replace(/\d\d:\d\d:\d\d/, 'HORA'), NODE_PERF_LINE);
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
