// test/rustServidorHttp.test.js
// Lo que el servidor de Rust da por HTTP: los archivos del juego en las mismas direcciones que el de Node, nada fuera de
// sus carpetas, /health, la semilla que viene y los errores de los navegadores.
// Fases 2e y 3g de docs/MIGRACION_RUST.md. Sin el binario (cargo build --release -p cocora-server --manifest-path rust/Cargo.toml)
// se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { wait, withServer } from './helpers/servidorRust.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Otra dirección de este mismo equipo: el servidor la ve como la de otro. */
const OTHER_MACHINE = '127.0.0.2';

/** Una petición con la dirección tal cual (fetch arreglaría los «..»). from: desde qué dirección de este equipo. */
function request(server, url, { method = 'GET', headers = {}, body, from } = {}) {
  return new Promise((resolve, reject) => {
    const { port } = new URL(server.url);
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers, localAddress: from }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => resolve({ status: res.statusCode, h: res.headers, body: Buffer.concat(parts) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

/** De cada carpeta que se sirve, un archivo: [dirección, archivo, tipo]. */
const JS = 'text/javascript; charset=utf-8';
const FILES = [
  ['/client/index.html', 'client/index.html', 'text/html; charset=utf-8'],
  ['/style.css', 'client/style.css', 'text/css; charset=utf-8'],
  ['/js/main.js', 'client/js/main.js', JS],
  ['/shared/config.js?x=1', 'shared/config.js', JS],
  ['/assets/ui/splash.jpg', 'client/assets/ui/splash.jpg', 'image/jpeg'],
  ['/vendor/three/three.module.js', 'node_modules/three/build/three.module.js', JS],
  ['/vendor/three-addons/loaders/GLTFLoader.js', 'node_modules/three/examples/jsm/loaders/GLTFLoader.js', JS],
  ['/vendor/robust-predicates/package.json', 'node_modules/robust-predicates/package.json', 'application/json; charset=utf-8'],
  ['/socket.io/socket.io.js', 'node_modules/socket.io/client-dist/socket.io.js', JS]
];

/** Un import escrito a trozos: test/importGraph.test.js revisa los de verdad, también en las pruebas. */
const imp = (names, from) => `import ${names}'${from}';\n`;

/** La versión y la página que daba Node con el juego de mentira de withSite, con /v/VERSION en las direcciones. */
const NODE_BUILD_ID = '368c09e323be';
const NODE_FOLDERS = [
  '/vendor/robust-predicates/', '/vendor/three-mesh-bvh/', '/vendor/postprocessing/', '/vendor/three-addons/', '/vendor/three.quarks/',
  '/vendor/quarks.core/', '/vendor/delaunator/', '/vendor/animouse/', '/vendor/ferrsign/', '/vendor/rapier/', '/vendor/three/',
  '/shared/'
];
const NODE_PAGE = '<link rel="stylesheet" href="/v/VERSION/client/style.css" /><script>window.__assetBase="/v/VERSION"</script>\n' +
  `  <script type="importmap">${JSON.stringify({
    imports: {
      lib: '/v/VERSION/vendor/three/lib.js',
      'mas/': '/v/VERSION/vendor/three/',
      ...Object.fromEntries(NODE_FOLDERS.map((url) => [url, `/v/VERSION${url}`])),
      '/js/': '/v/VERSION/client/js/'
    }
  })}</script>\n  ` +
  ['client/js/a.js', 'client/js/deep/c.js', 'client/js/main.js', 'shared/b.js', 'vendor/three/d.js', 'vendor/three/lib.js'].map((f) => `<link rel="modulepreload" href="/v/VERSION/${f}">`).join('') +
  '<script type="module" src="/v/VERSION/client/js/main.js"></script>';

/** Un juego de mentira, con archivos de hace un minuto. put(archivo, texto, hace): cambiar uno. */
async function withSite(run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cocora-sitio-'));
  const put = async (file, text, agoMs = 60_000) => {
    const f = path.join(dir, file);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, text);
    const at = new Date(Date.now() - agoMs);
    await utimes(f, at, at);
  };
  await put('client/index.html', '<link rel="stylesheet" href="./style.css" /><script type="importmap">{"imports":{"lib":"/vendor/three/lib.js","mas/":"/vendor/three/"}}</script><script type="module" src="./js/main.js"></script>');
  await put('client/js/main.js', `${imp('', './a.js')}${imp('{ x } from ', '/shared/b.js')}${imp('', 'lib')}${imp('', 'mas/d.js')}${imp('', './falta.js')}${'// relleno\n'.repeat(400)}`);
  await put('client/js/a.js', imp('{ y } from ', './deep/c.js').replace('import', 'export') + imp('', '../../shared/b.js'));
  await put('client/js/deep/c.js', 'export const y = 1;\n');
  await put('client/assets/m.glb', Buffer.alloc(9000));
  await put('client/assets/foto.jpg', Buffer.alloc(9000));
  await put('client/assets/enorme.bin', Buffer.alloc(24 * 1024 * 1024 + 1));
  await put('shared/b.js', 'export const x = 1;\n');
  await put('node_modules/three/build/lib.js', 'export {};\n');
  await put('node_modules/three/build/d.js', 'export {};\n');
  await put('node_modules/three/package.json', '{"version":"1.0.0"}');
  const temp = path.join(dir, 'temporal');
  await mkdir(temp);
  try {
    await withServer(['--raiz', dir], async ({ server }) => {
      const get = (url, headers, from) => request(server, url, { headers, from });
      const version = async () => /__assetBase="\/v\/([\w-]{12})"/.exec(String((await get('/')).body))[1];
      await run({ get, put, version, server, cacheDir: path.join(temp, 'cocora-comprimidos-rust') });
    }, { env: { TEMP: temp, TMP: temp, TMPDIR: temp } });
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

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

  test('la página y la versión son las que armaba Node, con todo en direcciones con versión', async () => {
    const plain = (html) => String(html).replaceAll(/\/v\/[\w-]{12}/g, '/v/VERSION');
    await withSite(async ({ get }) => {
      for (const url of ['/', '/index.html']) {
        const r = await get(url);
        assert.deepEqual([r.status, r.h['cache-control'], r.h['content-type']], [200, 'no-cache', 'text/html; charset=utf-8']);
        assert.equal(plain(r.body), NODE_PAGE);
        assert.equal((await get(url, { 'if-none-match': r.h.etag })).status, 304);
      }
      assert.equal(JSON.parse(String((await get('/health')).body)).buildId, NODE_BUILD_ID);
    });
  });

  test('la página del juego pide por adelantado sus módulos, y todos están', async () => {
    await withServer([], async ({ server }) => {
      const html = String((await request(server, '/')).body);
      const modules = [...html.matchAll(/modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
      assert.ok(modules.length > 200, `${modules.length} módulos`);
      for (const url of modules) assert.equal((await request(server, url, { method: 'HEAD' })).status, 200, url);
    });
  });

  test('con la versión de ahora vale un año; con otra, o si cambió después, se sirve sin guardarlo', async () => {
    await withSite(async ({ get, put, version }) => {
      const html = String((await get('/')).body);
      const v = await version();
      const preload = [...html.matchAll(/modulepreload" href="([^"]+)"/g)].map((m) => m[1].replace(`/v/${v}`, ''));
      assert.deepEqual(preload, ['/client/js/a.js', '/client/js/deep/c.js', '/client/js/main.js', '/shared/b.js', '/vendor/three/d.js', '/vendor/three/lib.js']);
      const kept = 'public, max-age=31536000, immutable';
      for (const url of [...preload, '/client/assets/m.glb', '/js/a.js']) {
        const r = await get(`/v/${v}${url}`);
        assert.deepEqual([r.status, r.h['cache-control']], [200, kept], url);
      }
      assert.equal((await get('/v/aaaaaaaaaaaa/js/a.js')).h['cache-control'], 'no-cache');
      assert.equal((await get('/js/a.js')).h['cache-control'], 'no-cache');
      for (const url of [`/v/${v}/..%2f..%2fnode_modules/three/package.json`, `/v/${v}/../temporal`, `/v/${v}/`, '/v/corta/js/a.js']) assert.equal((await get(url)).status, 404, url);
      // Se edita con el servidor abierto: con la versión vieja no se guarda, y la página siguiente trae otra
      await put('client/js/a.js', 'export const y = 2222;\n', -2000);
      const edited = await get(`/v/${v}/js/a.js`);
      assert.deepEqual([edited.h['cache-control'], String(edited.body)], ['no-cache', 'export const y = 2222;\n']);
      await wait(1700);
      const next = await version();
      assert.notEqual(next, v);
      assert.equal((await get(`/v/${next}/shared/b.js`)).h['cache-control'], kept);
    });
  });

  test('texto y GLB comprimidos para otras máquinas, sin comprimir en la propia, y el contenido es el mismo', async () => {
    await withSite(async ({ get, cacheDir }) => {
      const raw = await get('/js/main.js', {}, OTHER_MACHINE);
      assert.equal(raw.h['content-encoding'], undefined, 'sin Accept-Encoding');
      // Ocho a la vez, como el navegador: uno solo comprime y todos reciben lo mismo
      const all = await Promise.all(Array.from({ length: 8 }, () => get('/js/main.js', { 'accept-encoding': 'gzip, br' }, OTHER_MACHINE)));
      for (const br of all) {
        assert.deepEqual([br.h['content-encoding'], br.h.vary?.toLowerCase(), Number(br.h['content-length'])], ['br', 'accept-encoding', br.body.length]);
        assert.ok(br.body.length < raw.body.length / 2);
        assert.deepEqual(zlib.brotliDecompressSync(br.body), raw.body);
      }
      assert.equal((await readdir(cacheDir)).length, 1);
      assert.equal((await get('/js/main.js', { 'accept-encoding': 'br', 'if-none-match': all[0].h.etag }, OTHER_MACHINE)).status, 304);
      assert.notEqual(all[0].h.etag, raw.h.etag, 'cada forma, con su etiqueta');
      const gz = await get('/assets/m.glb', { 'accept-encoding': 'gzip' }, OTHER_MACHINE);
      assert.equal(gz.h['content-encoding'], 'gzip');
      assert.equal(zlib.gunzipSync(gz.body).length, 9000);
      const page = await get('/', { 'accept-encoding': 'br' }, OTHER_MACHINE);
      assert.deepEqual(zlib.brotliDecompressSync(page.body), (await get('/')).body);
      for (const [url, why] of [['/js/deep/c.js', 'tan pequeño no gana nada'], ['/assets/foto.jpg', 'ya viene comprimida'], ['/assets/enorme.bin', 'demasiado grande']]) {
        assert.equal((await get(url, { 'accept-encoding': 'br' }, OTHER_MACHINE)).h['content-encoding'], undefined, why);
      }
      assert.equal((await get('/js/main.js', { 'accept-encoding': 'br' })).h['content-encoding'], undefined, 'este mismo equipo');
      assert.equal((await get('/', { 'accept-encoding': 'br' })).h['content-encoding'], undefined);
    });
  });

  test('si algo borra los comprimidos del disco, se sirve el archivo y se vuelven a hacer', async () => {
    await withSite(async ({ get, cacheDir }) => {
      const br = () => get('/js/main.js', { 'accept-encoding': 'br' }, OTHER_MACHINE);
      const raw = await get('/js/main.js');
      assert.equal((await br()).h['content-encoding'], 'br');
      await rm(cacheDir, { recursive: true });
      const r = await br();
      assert.deepEqual([r.status, r.h['content-encoding'], r.h.etag], [200, undefined, raw.h.etag]);
      assert.deepEqual(r.body, raw.body);
      const again = await br();
      assert.equal(again.h['content-encoding'], 'br');
      assert.deepEqual(zlib.brotliDecompressSync(again.body), raw.body);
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
      await put('client/assets/con espacio/a.glb', 'x');
      await put('Modelos 3D/b.glb', 'secreto');
      await put('fuera.txt', 'secreto');
      await withServer(['--raiz', dir], async ({ server }) => {
        assert.equal((await request(server, '/con%20espacio/%C3%B1.js')).status, 200);
        const glb = await request(server, '/assets/con%20espacio/a.glb');
        assert.deepEqual([glb.status, glb.h['content-type']], [200, 'model/gltf-binary']);
        for (const url of [
          '/.env', '/Modelos%203D/b.glb', '/js/../.env', '/.git/config', '/../fuera.txt', '/shared/../../fuera.txt', '/%2e%2e/fuera.txt', '/..%2ffuera.txt',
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
      const { status, phase, players, botDifficulty, lanUrls, publicUrl, buildId, staleCode } = await health();
      assert.equal(staleCode, false);
      assert.deepEqual({ status, phase, players, botDifficulty, lanUrls, publicUrl }, { status: 'ok', phase: 'lobby', players: 0, botDifficulty: 'easy', lanUrls: [], publicUrl: null });
      assert.match(buildId, /^[0-9a-f]{12}$/);
      const s = await client();
      if (!s.log.some((e) => e.ev === 'lobby_state')) await s.next('lobby_state');
      assert.equal(s.all('network_info')[0].buildId, buildId);
      assert.equal(s.all('network_info')[0].staleCode, false);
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

  test('video mp4 y webm se sirven con su MIME y soporte HTTP Range (206 y 416)', async () => {
    await withSite(async ({ get, put }) => {
      const payload = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz');
      await put('client/assets/video/demo.mp4', payload);
      await put('client/assets/video/demo.webm', payload);

      const full = await get('/assets/video/demo.mp4');
      assert.equal(full.status, 200);
      assert.equal(full.h['content-type'], 'video/mp4');
      assert.equal(full.h['accept-ranges'], 'bytes');
      assert.ok(full.body.equals(payload));

      const webm = await get('/assets/video/demo.webm', { range: 'bytes=10-15' });
      assert.equal(webm.status, 206);
      assert.equal(webm.h['content-type'], 'video/webm');
      assert.equal(webm.h['content-range'], `bytes 10-15/${payload.length}`);
      assert.equal(webm.h['content-length'], '6');
      assert.equal(String(webm.body), 'abcdef');

      const suffix = await get('/assets/video/demo.mp4', { range: 'bytes=-4' });
      assert.equal(suffix.status, 206);
      assert.equal(suffix.h['content-range'], `bytes ${payload.length - 4}-${payload.length - 1}/${payload.length}`);
      assert.equal(String(suffix.body), 'wxyz');

      const oob = await get('/assets/video/demo.mp4', { range: 'bytes=999-1000' });
      assert.equal(oob.status, 416);
      assert.equal(oob.h['content-range'], `bytes */${payload.length}`);
    });
  });
});
