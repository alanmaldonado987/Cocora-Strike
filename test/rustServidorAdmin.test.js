// test/rustServidorAdmin.test.js
// El panel de administración del servidor de Rust: a las mismas peticiones contesta lo mismo que el de Node, limita los
// intentos, solo cree en X-Forwarded-For con TRUST_PROXY=1 y enseña la partida de verdad. La contraseña se inventa en cada
// corrida y no debe salir en la consola. Fase 3g de docs/MIGRACION_RUST.md. Sin el binario (cargo build --release -p
// cocora-server --manifest-path rust/Cargo.toml) se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { askBehindProxy, askDisabled, askPanel, enter, JSON_TYPE, login, nodeAnswers, PROXY_IPS, request, via } from './helpers/casosRed.mjs';
import { join, wait, withServer } from './helpers/servidorRust.mjs';

const NODE = nodeAnswers();
const PASSWORD = randomBytes(12).toString('hex');
/** Las variables de quien corre la prueba no cuentan. */
const CLEAN = { ADMIN_PASSWORD: '', ADMIN_USER: '', ADMIN_ALLOWED_IPS: '', ADMIN_SESSION_HOURS: '', TRUST_PROXY: '', PUBLIC_URL: '', HOST: '127.0.0.1' };
/** El de Rust. La contraseña no debe quedar en la consola. */
const withAdmin = (env, run, args = []) => withServer(args, async (ctx) => {
  await run(ctx);
  assert.ok(!ctx.server.output().includes(PASSWORD), 'la contraseña salió en la consola');
}, { env: { ...CLEAN, ...env } });

/** Una por una, para que se vea cuál cambió. */
function sameAsNode(got, expected) {
  got.forEach((row, i) => assert.deepEqual(row, expected[i]));
  assert.equal(got.length, expected.length);
}

describe('panel del servidor de Rust', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: 4 }, () => {
  test('contesta lo mismo que el de Node, con sesión y sin ella', async () => {
    await withAdmin({ ADMIN_PASSWORD: PASSWORD }, async ({ server }) => sameAsNode(await askPanel(server.url, PASSWORD), NODE.panel));
  });

  test('sin ADMIN_PASSWORD no existe', async () => {
    await withAdmin({}, async ({ server }) => {
      sameAsNode(await askDisabled(server.url), NODE.apagado);
      assert.equal((await request(server.url, '/admin/')).status, 404);
    });
  });

  test('ocho intentos fallidos bloquean esa dirección, y una cabecera inventada no la libra', async () => {
    await withAdmin({ ADMIN_PASSWORD: PASSWORD }, async ({ server }) => {
      const spoof = (i) => ({ headers: { 'x-forwarded-for': `10.1.1.${i}` } });
      for (let i = 0; i < 8; i++) assert.equal((await login(server.url, 'otra', spoof(i))).h.location, 'login?error=1');
      const blocked = await login(server.url, PASSWORD, spoof(99));
      assert.deepEqual([blocked.status, blocked.h.location, blocked.h['set-cookie']], [303, 'login?error=2', undefined]);
      const cookie = await enter(server.url, PASSWORD, { from: '127.0.0.2' }); // las demás entran
      const log = (await request(server.url, '/admin/api/log?since=0', { cookie })).body;
      assert.equal(log.split('[admin] intento de acceso fallido desde 127.0.0.1').length, 9);
      assert.ok(log.includes('[admin] sesión iniciada desde 127.0.0.2') && !log.includes(PASSWORD));
    });
  });

  test('con TRUST_PROXY=1 valen la dirección y el HTTPS que dice el proxy', async () => {
    await withAdmin({ ADMIN_PASSWORD: PASSWORD, ADMIN_ALLOWED_IPS: PROXY_IPS, TRUST_PROXY: '1' }, async ({ server }) => {
      sameAsNode(await askBehindProxy(server.url, PASSWORD), NODE.proxy);
      assert.match((await login(server.url, PASSWORD, via('10.0.0.1', 'https'))).h['set-cookie'][0], /; Secure/);
      for (let i = 0; i < 9; i++) await login(server.url, 'otra', via('10.0.0.5'));
      assert.equal((await login(server.url, PASSWORD, via('10.0.0.5'))).h.location, 'login?error=2');
      assert.equal((await login(server.url, PASSWORD, via('10.0.0.6'))).h.location, './');
    });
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
      const cookie = await enter(server.url, PASSWORD);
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
      const cookie = await enter(server.url, PASSWORD);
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
