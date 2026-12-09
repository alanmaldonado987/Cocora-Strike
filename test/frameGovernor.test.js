// Gobernador de fotograma (client/js/core/frameGovernor.js): límite de CPU o de GPU, p75 con histéresis, espera tras
// cada cambio, prueba de subida que dobla la espera si falla, objetivo automático y tope de FPS
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameGovernor, gpuLeversFor, gpuLevelCount } from '../client/js/core/frameGovernor.js';

/** Simula `seconds` s de fotogramas de `frameMs` con `cpuMs` de CPU; devuelve los cambios pedidos. */
function run(gov, clock, seconds, frameMs, cpuMs, spikeEvery = 0) {
  const out = [];
  const end = clock.t + seconds * 1000;
  let i = 0;
  while (clock.t < end) {
    const f = spikeEvery && ++i % spikeEvery === 0 ? 180 : frameMs;
    clock.t += f;
    const r = gov.sample(f, cpuMs, clock.t);
    if (r) out.push(r);
  }
  return out;
}

test('limitado por CPU: baja la palanca de CPU, no la resolución', () => {
  const gov = createFrameGovernor({ gpuMax: 5, cpuMax: 3, capFps: 30 });
  const clock = { t: 0 };
  const r = run(gov, clock, 4, 45, 40);
  assert.ok(r.length >= 1);
  assert.deepEqual(r[0], { dir: 'down', lever: 'cpu', limit: 'cpu' });
  assert.equal(gov.level.gpu, 0);
});

test('limitado por GPU: baja la resolución y el detalle primero; luego la CPU', () => {
  const gov = createFrameGovernor({ gpuMax: 2, cpuMax: 3, capFps: 30 });
  const clock = { t: 0 };
  const r = run(gov, clock, 30, 45, 10);
  assert.deepEqual(r.slice(0, 2).map((x) => x.lever), ['gpu', 'gpu']);
  assert.ok(r.slice(2).every((x) => x.lever === 'cpu'));
  assert.ok(gov.saturated, 'todo al máximo si nunca llega');
});

test('un pico aislado (recolector) no baja nada; y espera 3 s entre cambios', () => {
  const gov = createFrameGovernor({ gpuMax: 5, cpuMax: 3, capFps: 30 });
  const clock = { t: 0 };
  assert.equal(run(gov, clock, 20, 30, 10, 25).length, 0);
  const r = [];
  for (let s = 0; s < 6; s++) r.push(...run(gov, clock, 1, 45, 10));
  assert.ok(r.length <= 2, `${r.length} cambios en 6 s`);
});

test('sube cuando sobra (deshaciendo lo último) y si la prueba no aguanta espera el doble', () => {
  const gov = createFrameGovernor({ gpuMax: 5, cpuMax: 3, capFps: 30, probeEveryMs: 8000 });
  const clock = { t: 0 };
  run(gov, clock, 4, 45, 40); // baja la CPU
  run(gov, clock, 5, 45, 10); // y la GPU
  assert.ok(gov.level.cpu >= 1 && gov.level.gpu >= 1);
  // Sobra: sube (deshaciendo lo último que bajó)
  let up = null;
  while (!up && clock.t < 60000) {
    clock.t += 15;
    const r = gov.sample(15, 5, clock.t);
    if (r?.dir === 'up') up = r;
  }
  assert.ok(up, 'sube');
  assert.equal(up.lever, 'gpu', 'deshace lo último que bajó');
  // Vuelve a faltar enseguida (la prueba no aguantó): baja otra vez...
  let downAt = null;
  while (downAt === null) {
    clock.t += 45;
    if (gov.sample(45, 10, clock.t)?.dir === 'down') downAt = clock.t;
  }
  // ...y la próxima subida espera el doble (16 s en vez de 8)
  let upAt = null;
  while (clock.t - downAt < 40000 && upAt === null) {
    clock.t += 15;
    if (gov.sample(15, 5, clock.t)?.dir === 'up') upAt = clock.t - downAt;
  }
  assert.ok(upAt !== null && upAt >= 16000, `subió a los ${upAt} ms`);
});

test('objetivo automático: 60 FPS; si no baja de 25 ms en 10 s, 30; con tope elegido, el tope', () => {
  const gov = createFrameGovernor({ gpuMax: 5, cpuMax: 3 });
  assert.ok(Math.abs(gov.targetMs - 16.67) < 0.01);
  const clock = { t: 0 };
  run(gov, clock, 12, 30, 10);
  assert.ok(Math.abs(gov.targetMs - 33.33) < 0.01);
  gov.setCap(45);
  assert.ok(Math.abs(gov.targetMs - 22.22) < 0.01);
  gov.reset();
  assert.equal(gov.level.gpu + gov.level.cpu, 0);
});

test('escalones de GPU: primero la escala interna y luego el detalle', () => {
  const o = { min: 0.5, max: 0.6, detailLevels: [1, 0.75, 0.5, 0.25] };
  assert.equal(gpuLevelCount(o), 5);
  assert.deepEqual(gpuLeversFor(0, o), { scale: 0.6, detail: 1 });
  assert.deepEqual(gpuLeversFor(1, o), { scale: 0.55, detail: 1 });
  assert.deepEqual(gpuLeversFor(2, o), { scale: 0.5, detail: 1 });
  assert.deepEqual(gpuLeversFor(3, o), { scale: 0.5, detail: 0.75 });
  assert.deepEqual(gpuLeversFor(9, o), { scale: 0.5, detail: 0.25 });
});

test('Ajustes: tope de FPS (0, 30, 45, 60) y gobernador encendido por defecto', async () => {
  const { getSettings, updateSettings, DEFAULT_SETTINGS } = await import('../client/js/core/settings.js');
  assert.equal(DEFAULT_SETTINGS.fpsCap, 0);
  assert.equal(DEFAULT_SETTINGS.autoPerf, true);
  updateSettings({ fpsCap: 45 });
  assert.equal(getSettings().fpsCap, 45);
  updateSettings({ fpsCap: 37 });
  assert.equal(getSettings().fpsCap, 0, 'valores raros: sin tope');
  updateSettings({ autoPerf: false });
  assert.equal(getSettings().autoPerf, false);
});

test('main.js: el gobernador sustituye a la resolución y el detalle dinámicos y no recompila', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('createResolutionScaler') && !src.includes('createDetailScaler'));
  const fn = src.slice(src.indexOf('function applyGovernorLevels('), src.indexOf('\n}', src.indexOf('function applyGovernorLevels(')));
  for (const bad of ['shadowMap.enabled', 'applyQualityPreset', 'setLowDetail', 'castShadow']) assert.ok(!fn.includes(bad), bad);
});
