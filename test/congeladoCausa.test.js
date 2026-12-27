// test/congeladoCausa.test.js
// El aviso de congelamiento dice qué funciones tuvieron parado el juego (client/js/core/freezeProbe.js): resumen de las
// muestras del perfilador y de los fotogramas largos, y su paso por el registro de errores hasta el servidor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeTrace, summarizeLongFrames, createFreezeProbe, SAMPLE_MS } from '../client/js/core/freezeProbe.js';
import { createErrorLog, BEAT_MS, FREEZE_MS } from '../client/js/core/errorLog.js';
import { sanitizeClientError } from '../server/clientErrors.js';

const BASE = 'http://192.168.1.5:3000/v/abc123/';
/** Traza como la de Profiler.stop(): cada pila va de la función de fuera a la de dentro. */
function makeTrace(stacksOuterToInner, samples) {
  const resources = [];
  const frames = [];
  const stacks = [];
  const stackIds = stacksOuterToInner.map((chain) => {
    let parent;
    for (const [name, file, line] of chain) {
      let resourceId;
      if (file) {
        resourceId = resources.indexOf(BASE + file);
        if (resourceId < 0) resourceId = resources.push(BASE + file) - 1;
      }
      const frameId = frames.push({ name, resourceId, line }) - 1;
      parent = stacks.push({ frameId, parentId: parent }) - 1;
    }
    return parent;
  });
  return { resources, frames, stacks, samples: samples.map(([timestamp, i]) => ({ timestamp, stackId: i == null ? undefined : stackIds[i] })) };
}

test('causa: el resumen dice la función interna y las del juego que la llamaron, con su parte del tiempo', () => {
  const link = [['animate', 'js/core/loop.js', 67], ['renderFrame', 'js/main.js', 4150], ['render', 'js/core/upscaler.js', 237],
    ['renderScene', 'vendor/three/three.module.js', 17814], ['onFirstUse', 'vendor/three/three.module.js', 6799], ['getProgramInfoLog']];
  const build = [['rebuild', 'js/ui/lobbyShowcase.js', 233], ['createSoldierAvatar', 'js/player/soldierAvatar.js', 939], ['mergeMeshGeometries', 'js/world/modelMerge.js', 80]];
  const samples = [];
  for (let i = 0; i < 30; i++) samples.push([1000 + i * SAMPLE_MS, 0]);
  for (let i = 0; i < 10; i++) samples.push([1600 + i * SAMPLE_MS, 1]);
  samples.push([5000, 1]); // fuera de la ventana: no cuenta
  const lines = summarizeTrace(makeTrace([link, build], samples), 900, 1900);
  assert.equal(lines.length, 2);
  assert.equal(lines[0], '75 % getProgramInfoLog < onFirstUse vendor/three/three.module.js:6799 < render js/core/upscaler.js:237 < renderFrame js/main.js:4150 < animate js/core/loop.js:67');
  assert.equal(lines[1], '25 % mergeMeshGeometries js/world/modelMerge.js:80 < createSoldierAvatar js/player/soldierAvatar.js:939 < rebuild js/ui/lobbyShowcase.js:233');
});

test('causa: muestras sin JavaScript (el navegador o la GPU) también se cuentan; sin muestras no hay resumen', () => {
  const trace = makeTrace([[['f', 'js/a.js', 1]]], [[10, null], [20, null], [30, 0]]);
  const lines = summarizeTrace(trace, 0, 100);
  assert.match(lines[0], /^67 % \(sin pila a la vista/);
  assert.deepEqual(summarizeTrace(trace, 500, 600), []);
  assert.deepEqual(summarizeTrace(null, 0, 1), []);
});

test('causa: los fotogramas largos dicen qué tarea los ocupó', () => {
  const frames = [
    { start: 100, ms: 300, scripts: [] },
    { start: 2000, ms: 4300, scripts: [
      { fn: 'onReturnedToLobby', src: 'js/main.js', ms: 4100, how: 'WebSocket.onmessage' },
      { fn: 'tick', src: 'js/core/loop.js', ms: 90, how: '' }
    ] }
  ];
  const lines = summarizeLongFrames(frames, 2500, 6400);
  assert.deepEqual(lines, ['fotograma de 4300 ms: 4100 ms onReturnedToLobby js/main.js [WebSocket.onmessage]; 90 ms tick js/core/loop.js']);
  assert.deepEqual(summarizeLongFrames(frames, 7000, 8000), []);
});

/** Ventana de mentira con perfilador y observador de fotogramas largos. */
function fakeWin({ profiler = true } = {}) {
  let t = 10_000;
  const made = [];
  const trace = makeTrace([[['rebuild', 'js/ui/lobbyShowcase.js', 233], ['createSoldierAvatar', 'js/player/soldierAvatar.js', 939]]],
    Array.from({ length: 40 }, (_, i) => [6000 + i * 100, 0]));
  class Profiler {
    constructor(opts) {
      this.opts = opts;
      made.push(this);
    }
    addEventListener() {}
    stop() {
      return Promise.resolve(made.indexOf(this) === 0 ? trace : { frames: [], stacks: [], resources: [], samples: [] });
    }
  }
  let onFrames = null;
  class PerformanceObserver {
    static supportedEntryTypes = ['long-animation-frame'];
    constructor(cb) {
      onFrames = cb;
    }
    observe() {}
    takeRecords() {
      return [{ startTime: 6000, duration: 4000, scripts: [{ sourceFunctionName: 'setMates', sourceURL: `${BASE}js/ui/lobbyShowcase.js`, duration: 3900, invoker: 'Socket.onmessage' }] }];
    }
    disconnect() {}
  }
  const win = {
    performance: { now: () => t },
    setTimeout: (fn) => { fn(); return 0; },
    PerformanceObserver,
    ...(profiler ? { Profiler } : {})
  };
  return { win, made, advance: (ms) => { t += ms; }, get onFrames() { return onFrames; } };
}

test('causa: el explicador junta las muestras y los fotogramas del congelamiento, y deja otro perfilador corriendo', async () => {
  const { win, made } = fakeWin();
  const probe = createFreezeProbe(win);
  assert.equal(made.length, 1);
  assert.equal(made[0].opts.sampleInterval, SAMPLE_MS);
  const text = await probe.explain(4000); // de 5950 a 10000
  assert.match(text, /Dónde estuvo parado/);
  assert.match(text, /100 % createSoldierAvatar js\/player\/soldierAvatar\.js:939 < rebuild js\/ui\/lobbyShowcase\.js:233/);
  assert.match(text, /fotograma de 4000 ms: 3900 ms setMates js\/ui\/lobbyShowcase\.js \[Socket\.onmessage\]/);
  assert.equal(made.length, 2, 'sigue midiendo para el siguiente');
});

test('causa: sin perfilador (navegador viejo o sin la cabecera) quedan los fotogramas largos, y sin nada, texto vacío', async () => {
  const a = fakeWin({ profiler: false });
  const text = await createFreezeProbe(a.win).explain(4000);
  assert.doesNotMatch(text, /Dónde estuvo parado/);
  assert.match(text, /fotograma de 4000 ms/);
  const bare = { performance: { now: () => 0 }, setTimeout: (fn) => { fn(); return 0; } };
  assert.equal(await createFreezeProbe(bare).explain(3000), '');
});

test('causa: el aviso de congelado llega al servidor con la explicación y la situación', async () => {
  const storage = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const page = () => {
    const out = [];
    const listen = () => {};
    return { out, win: {
      document: { hidden: false, addEventListener: listen }, addEventListener: listen, localStorage: storage(), sessionStorage: storage(),
      console: { error() {} }, navigator: { userAgent: 'Prueba' }, setInterval() {},
      fetch: (url, o) => { out.push(JSON.parse(o.body)); return Promise.resolve(); }
    } };
  };
  const { out: sent, win } = page();
  const clock = { t: 1_000_000 };
  const asked = [];
  const probe = { explain: (gap) => { asked.push(gap); return Promise.resolve('Dónde estuvo parado (muestras de la pila):\n  80 % rebuild js/ui/lobbyShowcase.js:233'); } };
  const log = createErrorLog(win, { now: () => clock.t, probe });
  log.setContext(() => ({ jugador: 'bien_HP', estado: 'en la sala' }));
  clock.t += BEAT_MS + FREEZE_MS + 1800;
  log.beat();
  assert.equal(sent.length, 0, 'espera la explicación');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].kind, 'congelado');
  assert.equal(sent[0].ctx.estado, 'en la sala');
  assert.equal(sent[0].ctx.segundos, 5.3);
  assert.match(sent[0].stack, /80 % rebuild js\/ui\/lobbyShowcase\.js:233/);
  assert.deepEqual(asked, [BEAT_MS + FREEZE_MS + 1800]);
  // Lo que guarda el servidor conserva las líneas de la explicación
  const clean = sanitizeClientError(sent[0]);
  assert.match(clean.stack, /Dónde estuvo parado[^\n]*\n\s*80 % rebuild/);

  // Si el explicador falla, el aviso sale igual
  const other = page();
  const log2 = createErrorLog(other.win, { now: () => clock.t, probe: { explain: () => Promise.reject(new Error('x')) } });
  clock.t += BEAT_MS + FREEZE_MS + 500;
  log2.beat();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(other.out.length, 1);
  assert.equal(other.out[0].kind, 'congelado');
  assert.equal(other.out[0].stack, '');
});
