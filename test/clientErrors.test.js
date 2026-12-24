// Registro de errores: lo que avisa el navegador (client/js/core/errorLog.js) y lo que guarda el servidor (server/clientErrors.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createErrorLog, shortStack, BEAT_MS, FREEZE_MS } from '../client/js/core/errorLog.js';
import { captureServerErrors, createErrorFile, mountClientErrors, sanitizeClientError, MAX_PER_MINUTE } from '../server/clientErrors.js';

function fakeStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

/** Página de mentira: guarda lo que se envía y deja lanzar eventos. */
function fakePage({ localStorage = fakeStorage(), sessionStorage = fakeStorage() } = {}) {
  const on = {};
  const listen = (name, fn) => (on[name] ??= []).push(fn);
  const sent = [];
  const win = {
    document: { hidden: false, addEventListener: listen },
    addEventListener: listen,
    localStorage,
    sessionStorage,
    console: { error() {} },
    navigator: { userAgent: 'Prueba' },
    setInterval() {},
    fetch: (url, o) => {
      sent.push(JSON.parse(o.body));
      return Promise.resolve();
    }
  };
  const clock = { t: 1_000_000 };
  const log = createErrorLog(win, { now: () => clock.t });
  return { win, sent, clock, log, fire: (name, e = {}) => on[name].forEach((f) => f(e)) };
}

test('errorLog: avisa excepciones, promesas y console.error con lo que se estaba haciendo', () => {
  const { win, sent, log, fire } = fakePage();
  log.setContext(() => ({ jugador: 'Ana', arma: 'sniper', apuntando: true }));
  const err = new TypeError('x no existe');
  err.stack = 'TypeError: x no existe\n    at aim (http://192.168.1.5:3000/v/abc123/client/js/player/weapons.js:10:5)';
  fire('error', { message: 'Uncaught TypeError: x no existe', error: err });
  fire('unhandledrejection', { reason: new Error('sin red') });
  win.console.error('THREE.WebGLProgram: Shader Error');
  assert.deepEqual(sent.map((s) => s.kind), ['error', 'error', 'error']);
  assert.match(sent[0].stack, /at aim \(client\/js\/player\/weapons\.js:10:5\)/);
  assert.equal(sent[0].ctx.apuntando, true);
  assert.match(sent[1].message, /Promesa rechazada.*sin red/);
  assert.match(sent[2].message, /Shader Error/);
});

test('errorLog: un error en cada fotograma no inunda: se manda otra vez cada 30 s, con la cuenta', () => {
  const { sent, clock, fire } = fakePage();
  const err = new Error('roto');
  for (let i = 0; i < 100; i++) fire('error', { message: 'roto', error: err });
  assert.equal(sent.length, 1);
  clock.t += 31000;
  fire('error', { message: 'roto', error: err });
  assert.equal(sent.length, 2);
  assert.equal(sent[1].count, 101);
});

test('errorLog: avisa si el juego se congela, pero no en segundo plano', () => {
  const { win, sent, clock, log, fire } = fakePage();
  clock.t += BEAT_MS;
  log.beat();
  assert.equal(sent.length, 0);
  clock.t += BEAT_MS + FREEZE_MS;
  log.beat();
  assert.equal(sent[0].kind, 'congelado');
  win.document.hidden = true;
  fire('visibilitychange');
  clock.t += 60000;
  log.beat();
  win.document.hidden = false;
  fire('visibilitychange');
  clock.t += BEAT_MS;
  log.beat();
  assert.equal(sent.length, 1);
});

test('errorLog: al volver a entrar avisa del cierre de golpe, y no si se salió bien ni si hay otra pestaña abierta', () => {
  const localStorage = fakeStorage();
  const sessionStorage = fakeStorage();
  const a = fakePage({ localStorage, sessionStorage });
  a.log.setContext(() => ({ arma: 'rifle', apuntando: true }));
  a.log.beat();
  const other = fakePage({ localStorage }); // otra pestaña, con la primera viva
  assert.equal(other.sent.length, 0);
  const back = fakePage({ localStorage, sessionStorage }); // la primera se cayó y se recargó
  assert.equal(back.sent.length, 1);
  assert.equal(back.sent[0].kind, 'cierre');
  assert.equal(back.sent[0].ctx.arma, 'rifle');
  back.log.beat();
  back.fire('pagehide');
  assert.equal(fakePage({ localStorage, sessionStorage }).sent.length, 0);
});

test('shortStack: quita el servidor, la versión y la consulta', () => {
  assert.equal(shortStack('at f (http://localhost:3100/v/a1/client/js/main.js?x=1:3:4)'), 'at f (client/js/main.js:3:4)');
});

test('sanitizeClientError: limpia lo que va a la terminal y descarta lo desconocido', () => {
  assert.equal(sanitizeClientError(null), null);
  assert.equal(sanitizeClientError({ kind: 'constructor', message: 'x' }), null);
  const e = sanitizeClientError({ kind: 'error', message: 'a\u001b[31mb', stack: 'x\ny', ctx: { jugador: 'A\nERROR falso', apuntando: true, o: {} }, count: 1e12 });
  assert.equal(e.message, 'a [31mb');
  assert.equal(e.stack, 'x\ny');
  assert.deepEqual(e.ctx, [['jugador', 'A ERROR falso'], ['apuntando', 'sí']]);
  assert.equal(e.count, 1e6);
});

test('servidor: guarda el aviso en logs/, con tope por dirección, y también sus propios errores', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cocora-err-')), 'logs');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'errores-2020-01-01.log'), 'viejo');
  fs.writeFileSync(path.join(dir, 'apuntes.txt'), 'ajeno');
  const file = createErrorFile({ dir });
  const lines = [];
  const app = express();
  mountClientErrors(app, { json: express.json, file, ipOf: () => '192.168.1.9', log: (l) => lines.push(l) });
  const server = http.createServer(app).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/api/client-error`;
  const post = (body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then((r) => r.status);
  try {
    assert.equal(await post(JSON.stringify({ kind: 'cierre', message: 'Se cerró', ctx: { jugador: 'Ana', mapa: 'carguero', apuntando: true } })), 204);
    assert.equal(await post('{mal'), 400);
    assert.equal(await post(JSON.stringify({ kind: 'error', message: 'x'.repeat(20000) })), 413);
    for (let i = 3; i < MAX_PER_MINUTE; i++) await post('{}');
    assert.equal(await post(JSON.stringify({ kind: 'error', message: 'de más' })), 429);
    const con = { error() {} };
    const handlers = {};
    captureServerErrors(file, { con, proc: { on: (n, f) => { handlers[n] = f; } } });
    con.error('falló el tick', new Error('interno'));
    handlers.uncaughtExceptionMonitor(new Error('adiós'));
    const files = fs.readdirSync(dir).sort();
    assert.equal(files.length, 2, 'se quita el registro viejo y no lo ajeno');
    const text = fs.readFileSync(path.join(dir, files[1]), 'utf8');
    assert.match(text, /CIERRE DE GOLPE · Ana \(192\.168\.1\.9\)\n {4}Se cerró\n {4}mapa: carguero · apuntando: sí/);
    assert.match(text, /SERVIDOR\n {4}falló el tick Error: interno/);
    assert.match(text, /SERVIDOR CAÍDO\n {4}Error: adiós/);
    assert.equal(lines.length, 1);
  } finally {
    server.close();
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});

test('errorLog: el informe de partida no se descarta por repetido ni por el tope de avisos de la página', () => {
  const { sent, fire, log } = fakePage();
  log.report('medida', 'Informe de partida', { ctx: { minutos: 2 } });
  log.report('medida', 'Informe de partida', { ctx: { minutos: 3 } });
  assert.deepEqual(sent.map((s) => [s.kind, s.count, s.ctx.minutos]), [['medida', 1, 2], ['medida', 1, 3]]);
  for (let i = 0; i < 60; i++) fire('error', { message: `fallo ${i}`, error: new Error(`fallo ${i}`) });
  assert.equal(sent.length, 42, '40 errores como mucho, sin contar los informes');
  log.report('medida', 'Informe de partida', { ctx: { minutos: 4 } });
  assert.equal(sent.at(-1).ctx.minutos, 4);
});

test('servidor: el informe de partida sale como MEDIDA y las clases desconocidas se siguen rechazando', async () => {
  const written = [];
  const app = express();
  mountClientErrors(app, { json: express.json, file: { write: (t) => written.push(t) }, ipOf: () => '192.168.1.9', log: () => {} });
  const server = http.createServer(app).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/api/client-error`;
  const post = (body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.status);
  try {
    assert.equal(await post({ kind: 'medida', message: 'Informe de partida', ctx: { jugador: 'Ana', modo: 'sombra', minutos: 2, distintos: 0 } }), 204);
    assert.equal(await post({ kind: 'medidas', message: 'x' }), 400);
    assert.equal(written.length, 1);
    assert.match(written[0], /^MEDIDA · Ana \(192\.168\.1\.9\)\n {4}Informe de partida\n {4}modo: sombra · minutos: 2 · distintos: 0$/);
  } finally {
    server.close();
  }
});
