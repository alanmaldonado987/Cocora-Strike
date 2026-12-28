// Registro de errores: lo que avisa el navegador (client/js/core/errorLog.js) y lo que guarda el servidor (rust/cocora-server/src/registro.rs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createErrorLog, shortStack, BEAT_MS, FREEZE_MS, LEAVING_MS } from '../client/js/core/errorLog.js';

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

test('errorLog: al salir de la página no avisa de las cargas que corta el navegador; si no se sale, vuelve a avisar', () => {
  // Recargar a mitad de carga: beforeunload y, en el acto, una textura por cada descarga cortada
  const { win, sent, clock, fire } = fakePage();
  fire('beforeunload');
  for (let i = 0; i < 19; i++) win.console.error(`THREE.GLTFLoader: Couldn't load texture blob:http://localhost:3000/${i}`);
  fire('unhandledrejection', { reason: new TypeError('Failed to fetch') });
  fire('pagehide');
  win.console.error("THREE.GLTFLoader: Couldn't load texture blob:http://localhost:3000/tarde");
  assert.equal(sent.length, 0);
  // Se canceló la salida: pasado el margen, los errores vuelven a contar
  clock.t += LEAVING_MS + 1;
  win.console.error('THREE.WebGLProgram: Shader Error');
  assert.deepEqual(sent.map((s) => s.kind), ['error']);
  // Volver por la caché de páginas del navegador también lo reanuda en el acto
  fire('pagehide');
  fire('pageshow');
  win.console.error('otro fallo');
  assert.equal(sent.length, 2);
  // Un congelamiento o un cierre de golpe no son «error»: no se callan
  const page = fakePage();
  page.fire('beforeunload');
  page.log.report('congelado', 'El juego dejó de responder');
  assert.deepEqual(page.sent.map((s) => s.kind), ['congelado']);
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
