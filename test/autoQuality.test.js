// Calidad automática según la GPU y vigilante de FPS (client/js/core/autoQuality.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyGpu, createPerfGuard } from '../client/js/core/autoQuality.js';

test('classifyGpu: software y equipos muy justos van a mínima', () => {
  assert.equal(classifyGpu('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'), 'minima');
  assert.equal(classifyGpu('llvmpipe (LLVM 15.0.7, 256 bits)'), 'minima');
  assert.equal(classifyGpu('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 4, 4), 'minima');
  assert.equal(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 2, 8), 'minima');
});

test('classifyGpu: integradas con RAM suficiente y dedicadas de entrada van a baja', () => {
  assert.equal(classifyGpu('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 8, 8), 'baja');
  assert.equal(classifyGpu('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 8, 12), 'baja');
  assert.equal(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce GT 730 Direct3D11 vs_5_0 ps_5_0, D3D11)', 8, 4), 'baja');
  assert.equal(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce MX150 Direct3D11 vs_5_0 ps_5_0, D3D11)', 8, 8), 'baja');
});

test('classifyGpu: dedicadas modernas mantienen la calidad alta (se ve bien)', () => {
  assert.equal(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 8, 8), 'alta');
  assert.equal(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)', 8, 6), 'alta');
  assert.equal(classifyGpu('ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)', 8, 6), 'alta');
  assert.equal(classifyGpu('ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)', 8, 8), 'media');
  assert.equal(classifyGpu('Mesa Intel(R) Arc(tm) A750 Graphics (DG2)', 8, 8), 'alta');
});

test('createPerfGuard: solo degrada con FPS bajos sostenidos y la resolución ya al mínimo, y una sola vez', () => {
  const g = createPerfGuard({ minFps: 28, windowMs: 1000, graceMs: 2000 });
  let t = 0;
  let fired = 0;
  // 40 ms/fotograma = 25 FPS, pero la resolución aún puede bajar: no degrada
  for (; t < 6000; t += 40) if (g.sample(40, t, false)) fired++;
  assert.equal(fired, 0);
  // Ya al mínimo: degrada una vez
  for (; t < 12000; t += 40) if (g.sample(40, t, true)) fired++;
  assert.equal(fired, 1);
  const ok = createPerfGuard({ minFps: 28, windowMs: 1000, graceMs: 0 });
  let f2 = 0;
  for (let u = 0; u < 8000; u += 16) if (ok.sample(16, u, true)) f2++;
  assert.equal(f2, 0, 'a 60 FPS nunca degrada');
});
