// test/rustServidorAdmin.test.js
// El panel de administración del servidor de Rust: a las mismas peticiones contesta lo mismo que server/adminWeb.js, limita los
// intentos, solo cree en X-Forwarded-For con TRUST_PROXY=1 y enseña la partida de verdad. La contraseña se inventa en cada
// corrida y no debe salir en la consola. Fase 3g de docs/MIGRACION_RUST.md. Sin el binario (cargo build --release -p
// cocora-server --manifest-path rust/Cargo.toml) se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { adminConfigFromEnv, mountAdmin } from '../server/adminWeb.js';
import { LogBuffer } from '../server/logBuffer.js';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { join, wait, withServer } from './helpers/servidorRust.mjs';

const STATIC_DIR = path.resolve(import.meta.dirname, '..', 'server', 'admin');
const PASSWORD = randomBytes(12).toString('hex');
/** Las variables de quien corre la prueba no cuentan. */
const CLEAN = { ADMIN_PASSWORD: '', ADMIN_USER: '', ADMIN_ALLOWED_IPS: '', ADMIN_SESSION_HOURS: '', TRUST_PROXY: '', PUBLIC_URL: '', HOST: '127.0.0.1' };
const FORM = 'application/x-www-form-urlencoded';
const JSON_TYPE = 'application/json';

/** Una petición tal cual. from: desde qué dirección de este equipo. */
function request(base, url, { method = 'GET', type, body, cookie, headers = {}, from } = {}) {
  const more = { ...(type && { 'content-type': type }), ...(cookie && { cookie }), ...(body != null && { 'content-length': Buffer.byteLength(body) }) };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: new URL(base).port, path: url, method, headers: { ...more, ...headers }, localAddress: from }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => resolve({ status: res.statusCode, h: res.headers, body: Buffer.concat(parts).toString() }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const login = (base, password = PASSWORD, more = {}) =>
  request(base, '/admin/login', { method: 'POST', type: FORM, body: new URLSearchParams({ user: 'admin', password }).toString(), ...more });

/** @returns {Promise<string>} la cookie de una sesión nueva */
const enter = async (base, more) => (await login(base, PASSWORD, more)).h['set-cookie'][0].split(';')[0];

/** El panel de Node, sin partida detrás. */
async function withNodeAdmin(env, run) {
  const app = express();
  if (env.TRUST_PROXY === '1') app.set('trust proxy', true);
  mountAdmin(app, { config: adminConfigFromEnv(env), staticDir: STATIC_DIR, logBuffer: new LogBuffer(), setLogConnections: () => {}, getState: () => ({}) });
  const server = http.createServer(app).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    await run(`http://127.0.0.1:${/** @type {any} */ (server.address()).port}`);
  } finally {
    server.close();
  }
}

/** El de Rust. La contraseña no debe quedar en la consola. */
const withAdmin = (env, run, args = []) => withServer(args, async (ctx) => {
  await run(ctx);
  assert.ok(!ctx.server.output().includes(PASSWORD), 'la contraseña salió en la consola');
}, { env: { ...CLEAN, ...env } });

const HEADERS = ['cache-control', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'content-security-policy', 'location', 'content-type'];
const secretless = (text) => text.replace(/cocora_admin=[\w-]{43}/, 'cocora_admin=FICHA').replace(/Expires=(?!Thu, 01 Jan 1970)[^;]+GMT/, 'Expires=FECHA');
/** Lo que se compara de una respuesta. De los errores que arma Express, solo su estado; de una redirección no se lee el cuerpo. */
function essence({ status, h, body }, own = true) {
  const cookie = h['set-cookie']?.map(secretless);
  if (!own) return { status, cookie };
  const seen = Object.fromEntries(HEADERS.map((k) => [k, h[k]?.replace('UTF-8', 'utf-8').replace('json; charset=utf-8', 'json')]));
  return h.location ? { status, cookie, ...seen, 'content-type': null } : { status, cookie, ...seen, body };
}

describe('panel del servidor de Rust', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: 4 }, () => {
  test('contesta lo mismo que el de Node, con sesión y sin ella', async () => {
    const env = { ...CLEAN, ADMIN_PASSWORD: PASSWORD };
    await withNodeAdmin(env, (node) => withAdmin(env, async ({ server }) => {
      const both = async (url, options = {}, own = true) => {
        const [a, b] = await Promise.all([[node, 0], [server.url, 1]].map(([base, i]) => request(base, url, { ...options, cookie: options.cookies?.[i] })));
        assert.deepEqual(essence(b, own), essence(a, own), `${options.method ?? 'GET'} ${url}`);
      };
      const change = { method: 'POST', type: JSON_TYPE, body: '{}' };
      for (const url of ['/admin', '/admin?x=1', '/admin/', '/admin/login', '/admin/login?error=1', '/admin/login?error=2', '/admin/login?error=7', '/admin/ui.css', '/admin/panel.js', '/admin/api/state', '/admin/api/nada', '/admin/nada']) await both(url);
      await both('/admin/api/logging', change);
      await both('/admin/login', { method: 'POST', type: FORM, body: 'user=admin' });
      await both('/admin/login', { method: 'POST', type: JSON_TYPE, body: '{"user":"admin"}' });
      await both('/admin/login', { method: 'POST', type: FORM, body: `user=${'a'.repeat(5000)}` }, false);
      const cookies = await Promise.all([enter(node), enter(server.url)]);
      const [a, b] = await Promise.all([login(node), login(server.url)]);
      assert.deepEqual(essence(b), essence(a), 'la entrada y su cookie');
      for (const url of ['/admin/', '/admin/index.html', '/admin/panel.js', '/admin/panel.css', '/admin/web.js', '/admin/ui.css', '/admin/login']) await both(url, { cookies });
      for (const url of ['/admin/nada', '/admin/..%2findex.js', '/admin/..%5cindex.js']) await both(url, { cookies }, false);
      await both('/admin/api/logging', { cookies, ...change });
      await both('/admin/api/clear-log', { cookies, ...change });
      await both('/admin/api/logging', { cookies, method: 'POST', type: FORM, body: 'logConnections=false' });
      await both('/admin/api/clear-log', { cookies, method: 'POST' });
      await both('/admin/api/logging', { cookies, ...change, body: '{' }, false);
      await both('/admin/api/logging', { cookies, ...change, body: `{"x":"${'a'.repeat(5000)}"}` }, false);
      await both('/admin/logout', { cookies, method: 'POST' });
      await both('/admin/api/state', { cookies });
    }));
  });

  test('sin ADMIN_PASSWORD no existe', async () => {
    await withNodeAdmin(CLEAN, (node) => withAdmin({}, async ({ server }) => {
      for (const url of ['/admin', '/admin/', '/admin/login', '/admin/api/state']) {
        assert.deepEqual(essence(await request(server.url, url)), essence(await request(node, url)), url);
      }
      assert.equal((await request(server.url, '/admin/')).status, 404);
    }));
  });

  test('ocho intentos fallidos bloquean esa dirección, y una cabecera inventada no la libra', async () => {
    await withAdmin({ ADMIN_PASSWORD: PASSWORD }, async ({ server }) => {
      const spoof = (i) => ({ headers: { 'x-forwarded-for': `10.1.1.${i}` } });
      for (let i = 0; i < 8; i++) assert.equal((await login(server.url, 'otra', spoof(i))).h.location, 'login?error=1');
      const blocked = await login(server.url, PASSWORD, spoof(99));
      assert.deepEqual([blocked.status, blocked.h.location, blocked.h['set-cookie']], [303, 'login?error=2', undefined]);
      const cookie = await enter(server.url, { from: '127.0.0.2' }); // las demás entran
      const log = (await request(server.url, '/admin/api/log?since=0', { cookie })).body;
      assert.equal(log.split('[admin] intento de acceso fallido desde 127.0.0.1').length, 9);
      assert.ok(log.includes('[admin] sesión iniciada desde 127.0.0.2') && !log.includes(PASSWORD));
    });
  });

  test('con TRUST_PROXY=1 valen la dirección y el HTTPS que dice el proxy', async () => {
    const env = { ...CLEAN, ADMIN_PASSWORD: PASSWORD, ADMIN_ALLOWED_IPS: '10.0.0.0/8, 203.0.113.7', TRUST_PROXY: '1' };
    await withNodeAdmin(env, (node) => withAdmin(env, async ({ server }) => {
      const via = (ip, proto = 'http') => ({ headers: { 'x-forwarded-for': `${ip}, 192.168.0.1`, 'x-forwarded-proto': proto } });
      for (const more of [{}, via('10.9.9.9'), via('203.0.113.7', 'https'), via('203.0.113.8', 'https')]) {
        const [a, b] = await Promise.all([login(node, PASSWORD, more), login(server.url, PASSWORD, more)]);
        assert.deepEqual(essence(b), essence(a), JSON.stringify(more));
      }
      assert.match((await login(server.url, PASSWORD, via('10.0.0.1', 'https'))).h['set-cookie'][0], /; Secure/);
      for (let i = 0; i < 9; i++) await login(server.url, 'otra', via('10.0.0.5'));
      assert.equal((await login(server.url, PASSWORD, via('10.0.0.5'))).h.location, 'login?error=2');
      assert.equal((await login(server.url, PASSWORD, via('10.0.0.6'))).h.location, './');
    }));
  });

  test('una dirección por fuera de la lista no entra, diga lo que diga', async () => {
    await withAdmin({ ADMIN_PASSWORD: PASSWORD, ADMIN_ALLOWED_IPS: '127.0.0.2,10.0.0.0/8' }, async ({ server }) => {
      const spoofed = await request(server.url, '/admin/login', { headers: { 'x-forwarded-for': '10.0.0.1' } });
      assert.deepEqual([spoofed.status, spoofed.body], [403, 'Acceso no permitido desde esta IP.']);
      assert.equal((await request(server.url, '/admin/login', { from: '127.0.0.2' })).status, 200);
    });
  });

  test('enseña quién juega y la consola, y apaga el registro de entradas', async () => {
    const t0 = Date.now();
    await withAdmin({ ADMIN_PASSWORD: PASSWORD, ADMIN_SESSION_HOURS: '1.5', TRUST_PROXY: '1' }, async ({ server, client }) => {
      const cookie = await enter(server.url);
      const get = async (url) => JSON.parse((await request(server.url, url, { cookie })).body);
      const post = async (url, body) => JSON.parse((await request(server.url, url, { cookie, method: 'POST', type: JSON_TYPE, body: JSON.stringify(body) })).body);
      const ana = await client({ transports: ['polling'], extraHeaders: { 'x-forwarded-for': '10.0.0.9' } });
      await join(ana, 'Ana');
      const beto = await client();
      await join(beto, 'Beto');
      const state = await get('/admin/api/state');
      const { live, env, now, startedAt, ...rest } = state;
      const port = Number(new URL(server.url).port);
      assert.deepEqual(rest, {
        mode: 'web', caps: { control: false, editSettings: false, logToFile: false, logout: true }, status: 'running', error: '', runningPort: port, runningAccess: 'local', pendingRestart: false,
        settings: { port, access: 'local', publicAddress: '', trustProxy: true, logToFile: false, logConnections: true, autoStart: true },
        addresses: [{ kind: 'Este equipo', address: 'localhost', port: String(port), note: '' }], publicIp: null
      });
      assert.ok(startedAt >= t0 - 1000 && startedAt <= now && now <= Date.now() + 1000);
      assert.deepEqual(Object.fromEntries(env.map((v) => [v.name, v.value])), {
        PORT: String(port), HOST: '127.0.0.1', PUBLIC_URL: '(vacía)', TRUST_PROXY: '1', LOG_CONNECTIONS: '1', ADMIN_USER: 'admin', ADMIN_PASSWORD: '(definida)', ADMIN_ALLOWED_IPS: '(cualquiera)', ADMIN_SESSION_HOURS: '1.5'
      });
      const { humans, ...numbers } = live;
      const bots = beto.all('lobby_state').at(-1).players.filter((p) => p.isBot).length;
      assert.deepEqual([numbers.type, numbers.phase, numbers.bots], ['status', 'lobby', bots]);
      assert.ok(numbers.rssMb > 0 && numbers.eventLoopP95Ms >= 0);
      const [one, two] = humans;
      assert.ok(one.since >= t0 - 1000 && one.since <= now);
      assert.deepEqual({ ...one, since: 0 }, { id: ana.id, name: 'Ana', ip: '10.0.0.9', since: 0, state: 'En la sala', host: true, connected: true });
      assert.deepEqual([two.name, two.ip, two.host], ['Beto', '127.0.0.1', false]);

      const log = await get('/admin/api/log?since=0');
      assert.ok(log.lines.some((l) => /^\[\d\d:\d\d:\d\d\] \[sala\] entra Ana \(10\.0\.0\.9\)$/.test(l)), log.lines.join('\n'));
      assert.deepEqual(await get(`/admin/api/log?since=${log.seq}`), { seq: log.seq, lines: [] });
      assert.deepEqual(await post('/admin/api/logging', { logConnections: false }), { ok: true });
      assert.deepEqual(await post('/admin/api/logging', { logConnections: 'sí' }), { ok: true });
      assert.equal((await get('/admin/api/state')).settings.logConnections, false);
      beto.disconnect();
      await wait(150);
      const after = await get(`/admin/api/log?since=${log.seq}`);
      assert.deepEqual(after.lines.map((l) => l.slice(11)), ['[admin] registro de entradas y salidas desactivado']);
      assert.equal((await get('/admin/api/state')).live.humans.length, 1);
      await post('/admin/api/clear-log', {});
      assert.deepEqual(await get('/admin/api/log?since=0'), { seq: after.seq, lines: [] });
    });
  });

  test('en la partida: quién juega, quién cayó por la red y cuántos bots hay', async () => {
    await withAdmin({ ADMIN_PASSWORD: PASSWORD }, async ({ server, client, drop }) => {
      const cookie = await enter(server.url);
      const live = async () => JSON.parse((await request(server.url, '/admin/api/state', { cookie })).body).live;
      const ana = await client();
      const beto = await client();
      await join(ana, 'Ana');
      await join(beto, 'Beto');
      const started = ana.next('game_started', undefined, 20_000);
      ana.emit('start_game', { mapId: 'carguero', autoFillBots: true, botCount: 3, resurgence: true });
      await started;
      const now = await live();
      assert.equal(now.phase, 'playing');
      assert.ok(now.bots > 0);
      assert.deepEqual(now.humans.map((h) => [h.name, h.state, h.connected]), [['Ana', 'Jugando', true], ['Beto', 'Jugando', true]]);
      await drop(beto);
      const { ip, since, connected } = (await live()).humans[1];
      assert.deepEqual([ip, since, connected], ['', null, false]);
    });
  });
});
