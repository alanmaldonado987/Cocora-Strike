// test/rustServidorHttp.test.js
// Lo que el servidor de Rust da por HTTP: los archivos del juego en las mismas direcciones que server/index.js, nada fuera de
// sus carpetas (los casos de test/staticFiles.test.js), /health, la semilla que viene y los errores de los navegadores.
// Fase 2e de docs/MIGRACION_RUST.md. Sin el binario (cargo build --release -p cocora-server --manifest-path rust/Cargo.toml)
// se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeBuildId } from '../server/buildId.js';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { wait, withServer } from './helpers/servidorRust.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Una petición con la dirección tal cual (fetch arreglaría los «..»). */
function request(server, url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const { port } = new URL(server.url);
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => resolve({ status: res.statusCode, h: res.headers, body: Buffer.concat(parts) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

/** De cada carpeta que monta server/index.js, un archivo: [dirección, archivo, tipo]. */
const JS = 'text/javascript; charset=utf-8';
const FILES = [
  ['/', 'client/index.html', 'text/html; charset=utf-8'],
  ['/index.html', 'client/index.html', 'text/html; charset=utf-8'],
  ['/style.css', 'client/style.css', 'text/css; charset=utf-8'],
  ['/js/main.js', 'client/js/main.js', JS],
  ['/shared/config.js?x=1', 'shared/config.js', JS],
  ['/assets/ui/splash.jpg', 'client/assets/ui/splash.jpg', 'image/jpeg'],
  ['/vendor/three/three.module.js', 'node_modules/three/build/three.module.js', JS],
  ['/vendor/three-addons/loaders/GLTFLoader.js', 'node_modules/three/examples/jsm/loaders/GLTFLoader.js', JS],
  ['/vendor/robust-predicates/package.json', 'node_modules/robust-predicates/package.json', 'application/json; charset=utf-8'],
  ['/socket.io/socket.io.js', 'node_modules/socket.io/client-dist/socket.io.js', JS]
];

describe('HTTP del servidor de Rust', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: 4 }, () => {
  test('el juego en las mismas direcciones que Node, y lo que no cambió no se vuelve a mandar', async () => {
    await withServer([], async ({ server }) => {
      for (const [url, file, type] of FILES) {
        const r = await request(server, url);
        assert.equal(r.status, 200, url);
        assert.equal(r.h['content-type'], type, url);
        assert.equal(r.h['cache-control'], 'no-cache', url);
        assert.ok(r.body.equals(await readFile(path.join(ROOT, file))), url);
        const again = await request(server, url, { headers: { 'if-none-match': r.h.etag } });
        assert.deepEqual([again.status, again.body.length], [304, 0], url);
      }
      const head = await request(server, '/style.css', { method: 'HEAD' });
      assert.deepEqual([head.status, head.body.length], [200, 0]);
      // Un trozo: el archivo entero
      const part = await request(server, '/style.css', { headers: { range: 'bytes=0-3' } });
      assert.equal(part.status, 200);
      assert.ok(part.body.length > 4);
    });
  });

  test('cada librería del importmap y cada módulo del juego se encuentran', async () => {
    await withServer([], async ({ server }) => {
      const html = (await request(server, '/')).body.toString();
      const { imports } = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1]);
      for (const [name, url] of Object.entries(imports)) {
        if (!url.endsWith('/')) assert.equal((await request(server, url)).status, 200, name);
      }
    });
  });

  test('nada fuera de las carpetas servidas', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cocora-http-'));
    try {
      const put = async (file, text) => {
        await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
        await writeFile(path.join(dir, file), text);
      };
      await put('client/index.html', 'página');
      await put('client/.env', 'secreto');
      await put('client/.git/config', 'secreto');
      await put('client/con espacio/ñ.js', '1;');
      await put('Modelos 3D/a.glb', 'x');
      await put('fuera.txt', 'secreto');
      await withServer(['--raiz', dir], async ({ server }) => {
        assert.equal((await request(server, '/con%20espacio/%C3%B1.js')).status, 200);
        const glb = await request(server, '/Modelos%203D/a.glb');
        assert.deepEqual([glb.status, glb.h['content-type']], [200, 'model/gltf-binary']);
        for (const url of [
          '/.env', '/js/../.env', '/.git/config', '/../fuera.txt', '/shared/../../fuera.txt', '/%2e%2e/fuera.txt', '/..%2ffuera.txt',
          '/..%5cfuera.txt', '/shared/..%5c..%5cfuera.txt', '/%2eenv', '/%', '/a%00.js', '/no-existe.js', '/js', '/shared',
          '/C:/Windows/win.ini', '/shared/C:%5cWindows%5cwin.ini', '//fuera.txt', '/index.html:nombre', '/index.html::$DATA', '/NUL', '/index.html.'
        ]) {
          const r = await request(server, url);
          assert.equal(r.status, 404, url);
          assert.ok(!r.body.includes('secreto'), url);
        }
        assert.equal((await request(server, '/index.html', { method: 'POST' })).status, 405);
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('/health, la semilla de la próxima partida y el icono', async () => {
    await withServer([], async ({ server, client, health }) => {
      const { status, phase, players, botDifficulty, lanUrls, publicUrl, buildId } = await health();
      assert.deepEqual({ status, phase, players, botDifficulty, lanUrls, publicUrl }, { status: 'ok', phase: 'lobby', players: 0, botDifficulty: 'easy', lanUrls: [], publicUrl: null });
      assert.equal(buildId, computeBuildId(ROOT), 'la misma versión que da Node: la página no se recarga sola');
      const s = await client();
      if (!s.log.some((e) => e.ev === 'lobby_state')) await s.next('lobby_state');
      assert.equal(s.all('network_info')[0].buildId, buildId);
      const [state] = s.all('lobby_state');
      const next = JSON.parse((await request(server, '/api/next-seed')).body);
      assert.deepEqual(next, { seed: state.nextSeed, mapId: state.nextMapId, timeOfDay: state.timeOfDay, cloudiness: state.cloudiness });
      assert.equal((await request(server, '/favicon.ico')).status, 204);
    }, { env: { PUBLIC_URL: '' } });
  });

  test('el error de un navegador sale limpio en la consola, con tope de tamaño y por minuto', async () => {
    await withServer([], async ({ server }) => {
      const send = async (body, headers = { 'content-type': 'application/json' }) =>
        (await request(server, '/api/client-error', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })).status;
      assert.equal(await send({ kind: 'error', message: 'se rompió\u001b[2J algo\nsegunda línea', count: 3, ctx: { jugador: 'Ana\u0007' } }), 204);
      assert.equal(await send({ kind: 'medida', message: 'x'.repeat(400) }), 204);
      assert.equal(await send({ kind: 'otro', message: 'x' }), 400);
      assert.equal(await send({ kind: 'error', message: ' ' }), 400);
      assert.equal(await send('{'), 400);
      assert.equal(await send({ kind: 'error', message: 'x' }, { 'content-type': 'text/plain' }), 400);
      assert.equal(await send({ kind: 'error', message: 'x'.repeat(17000) }), 413);
      await wait(50);
      const out = server.output().split('\n').filter((l) => l.startsWith('[error de jugador]'));
      assert.deepEqual(out.map((l) => l.trimEnd()), [
        '[error de jugador] ERROR · Ana (127.0.0.1) · 3 veces · se rompió [2J algo',
        `[error de jugador] MEDIDA · sin nombre (127.0.0.1) · ${'x'.repeat(160)}`
      ]);
      for (let i = 7; i < 20; i++) await send('{');
      assert.equal(await send('{'), 429);
    });
  });
});
