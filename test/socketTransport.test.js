// test/socketTransport.test.js
// Red (auditoría A4): el cliente entra directo por WebSocket; solo si no conecta varias veces seguidas prueba con sondeo
// HTTP, y en cuanto vuelve a ir por WebSocket los reintentos vuelven a ser directos. Y la medida del intervalo entre
// instantáneas recibidas (?perf).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { Server } from 'socket.io';
// Cliente del navegador que sirve el propio servidor (/socket.io/socket.io.js); en Node usa el WebSocket global
// (el paquete no es ESM para Node: se carga su texto como módulo)
const clientSrc = fs.readFileSync(new URL('../node_modules/socket.io/client-dist/socket.io.esm.min.js', import.meta.url));
const { io: ioClient } = await import(`data:text/javascript;base64,${clientSrc.toString('base64')}`);
import {
  initialSocketOptions,
  createTransportFallback,
  createArrivalStats,
  WEBSOCKET_ONLY,
  POLLING_FALLBACK,
  WEBSOCKET_FAILURES_BEFORE_POLLING,
  WEBSOCKET_CONNECT_TIMEOUT_MS,
  POLLING_CONNECT_TIMEOUT_MS
} from '../client/js/net/socketTransport.js';

test('primer intento: solo WebSocket, sin sondeo previo ni subida', () => {
  const o = initialSocketOptions();
  assert.deepEqual(o.transports, ['websocket']);
  assert.equal(o.upgrade, false);
  o.transports.push('x'); // copia: no toca la constante
  assert.deepEqual(WEBSOCKET_ONLY, ['websocket']);
});

test('respaldo: sondeo solo tras varios fallos seguidos; vuelve a WebSocket directo al conseguirlo', () => {
  const opts = initialSocketOptions();
  const fb = createTransportFallback(opts);
  for (let i = 1; i < WEBSOCKET_FAILURES_BEFORE_POLLING; i++) {
    assert.equal(fb.onConnectError(), false, 'un fallo suelto (servidor reiniciándose) no cambia nada');
  }
  assert.deepEqual(opts.transports, ['websocket']);
  assert.equal(fb.onConnectError(), true);
  assert.deepEqual(opts.transports, [...POLLING_FALLBACK]);
  assert.equal(opts.upgrade, true, 'con sondeo, sube a WebSocket en cuanto pueda');
  assert.equal(fb.usingPolling, true);
  assert.equal(fb.onConnectError(), false, 'ya en sondeo');

  fb.onTransport('polling'); // conectó por sondeo: se queda así
  assert.equal(fb.usingPolling, true);
  fb.onTransport('websocket'); // subió a WebSocket: las reconexiones vuelven a ir directas
  assert.deepEqual(opts.transports, ['websocket']);
  assert.equal(opts.upgrade, false);
  assert.equal(fb.onConnectError(), false, 'la cuenta de fallos empieza de nuevo');
});

test('intervalo entre instantáneas: p50/p95/máximo y llegadas a ráfaga', () => {
  const st = createArrivalStats(8);
  assert.equal(st.stats(), null);
  let t = 1000;
  for (let i = 0; i < 6; i++) st.record((t += 50));
  st.record(t); // ráfaga: dos a la vez
  st.record((t += 150)); // hueco
  const s = st.stats();
  assert.equal(s.count, 7);
  assert.equal(s.p50, 50);
  assert.equal(s.max, 150);
  assert.equal(s.under10, 1);
  for (let i = 0; i < 20; i++) st.record((t += 50)); // anillo: solo los últimos 8
  assert.equal(st.stats().count, 8);
  assert.equal(st.stats().max, 50);
  st.reset();
  assert.equal(st.stats(), null);
});

test('NetworkManager: entra solo por WebSocket con espera corta, pasa al sondeo tras dos fallos y vuelve al conectar', async () => {
  const { register } = await import('node:module');
  register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
  const { NetworkManager } = await import('../client/js/net/network.js');
  const handlers = {};
  const timeouts = [];
  let ioOpts = null;
  const engine = { transport: { name: 'websocket' }, once() {} };
  const manager = { opts: null, engine, timeout: (ms) => timeouts.push(ms) };
  const hadWindow = 'window' in globalThis;
  globalThis.window = {
    io(opts) {
      ioOpts = opts;
      manager.opts = { ...opts };
      return { io: manager, on: (ev, fn) => (handlers[ev] = fn), emit() {} };
    }
  };
  try {
    const net = new NetworkManager({ add() {}, remove() {} });
    assert.deepEqual(ioOpts.transports, ['websocket']);
    assert.equal(ioOpts.upgrade, false);
    assert.equal(ioOpts.timeout, WEBSOCKET_CONNECT_TIMEOUT_MS, 'un proxy que se traga la conexión no tiene 20 s esperando');
    const warn = console.warn;
    console.warn = () => {};
    try {
      handlers.connect_error();
      handlers.connect_error();
    } finally {
      console.warn = warn;
    }
    assert.deepEqual(manager.opts.transports, [...POLLING_FALLBACK]);
    assert.deepEqual(timeouts, [POLLING_CONNECT_TIMEOUT_MS]);
    handlers.connect(); // conectó (o subió) por WebSocket
    assert.deepEqual(manager.opts.transports, ['websocket']);
    assert.equal(timeouts.at(-1), WEBSOCKET_CONNECT_TIMEOUT_MS);
    assert.equal(net.transportName, 'websocket');
  } finally {
    if (hadWindow) delete globalThis.window.io;
    else delete globalThis.window;
  }
});

test('el servidor deja el sondeo de respaldo', () => {
  // server/index.js arranca el servidor al cargarse: se comprueba la opción en el código
  const srv = fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(srv, /transports: \['websocket', 'polling'\]/);
});

test('Socket.IO real: un proxy que acepta y no contesta da error en ~5 s (no en 20)', { skip: typeof WebSocket === 'undefined' }, async (t) => {
  const net = await import('node:net');
  const held = [];
  const silent = net.createServer((sock) => held.push(sock)); // acepta y nunca responde
  await new Promise((r) => silent.listen(0, '127.0.0.1', r));
  t.after(() => {
    for (const s of held) s.destroy();
    silent.close();
  });
  const sock = ioClient(`http://127.0.0.1:${silent.address().port}`, { ...initialSocketOptions(), reconnection: false });
  const t0 = Date.now();
  await new Promise((resolve) => sock.on('connect_error', resolve));
  const ms = Date.now() - t0;
  sock.close();
  assert.ok(ms < WEBSOCKET_CONNECT_TIMEOUT_MS + 2500, `error a los ${ms} ms`);
});

test('Socket.IO real: conecta directo por WebSocket y, con WebSocket bloqueado, pasa al sondeo', { skip: typeof WebSocket === 'undefined' }, async (t) => {
  const httpServer = http.createServer();
  const io = new Server(httpServer, { transports: ['websocket', 'polling'], perMessageDeflate: false });
  io.on('connection', (s) => s.emit('hola', s.conn.transport.name));
  await new Promise((r) => httpServer.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => io.close(() => r())));
  const direct = ioClient(`http://127.0.0.1:${httpServer.address().port}`, { ...initialSocketOptions(), reconnection: false });
  const first = await new Promise((resolve, reject) => {
    direct.on('hola', resolve);
    direct.on('connect_error', reject);
  });
  assert.equal(first, 'websocket', 'la primera conexión ya es WebSocket');
  assert.equal(direct.io.engine.transport.name, 'websocket');
  direct.close();

  // Red sin WebSocket: el servidor corta la subida HTTP (como un proxy que no la deja pasar). En Node el cliente del
  // navegador no tiene XMLHttpRequest para el sondeo: se comprueba que los reintentos pasan a pedirlo
  const blocked = http.createServer();
  const io2 = new Server(blocked, { transports: ['websocket', 'polling'] });
  blocked.prependListener('upgrade', (req, socket) => socket.destroy());
  await new Promise((r) => blocked.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => io2.close(() => r())));
  const sock = ioClient(`http://127.0.0.1:${blocked.address().port}`, { ...initialSocketOptions(), reconnectionDelay: 10, reconnectionDelayMax: 20 });
  const fb = createTransportFallback(sock.io.opts, (ms) => sock.io.timeout(ms));
  await new Promise((resolve) => sock.on('connect_error', () => {
    if (fb.onConnectError()) resolve();
  }));
  assert.deepEqual(sock.io.opts.transports, [...POLLING_FALLBACK]);
  assert.equal(sock.io.timeout(), POLLING_CONNECT_TIMEOUT_MS, 'el sondeo espera lo de siempre');
  sock.close();
});
