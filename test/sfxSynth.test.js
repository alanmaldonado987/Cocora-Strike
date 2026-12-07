// test/sfxSynth.test.js
// Primitivas de síntesis de tools/sound/sfxSynth.mjs: bucles sin costura, onda de Friedlander, modos amortiguados,
// colas por bandas y granos deterministas.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../tools/sound/sfxSynth.mjs';
import * as D from '../tools/sound/dsp.mjs';

const R = S.RATE;

test('bucle sin costura: el salto del final al principio no es mayor que el de cualquier otra muestra', () => {
  const n = Math.round(0.5 * R);
  const loop = S.seamlessLoop(n, (m) => S.engineExcitation(m, { rpm: 1200, cylinders: 4, seed: 3 }), (x) => S.lp(S.bp(x, 120, 3), 900));
  assert.equal(loop.length, n);
  let maxStep = 0;
  for (let i = 1; i < loop.length; i++) maxStep = Math.max(maxStep, Math.abs(loop[i] - loop[i - 1]));
  const seam = Math.abs(loop[0] - loop[loop.length - 1]);
  assert.ok(seam <= maxStep * 1.01, `costura ${seam} vs paso máximo ${maxStep}`);
  // Sin el truco (filtrar una sola vuelta) la costura salta: la prueba distingue
  const naive = S.lp(S.bp(S.engineExcitation(n, { rpm: 1200, cylinders: 4, seed: 3 }), 120, 3), 900);
  const naiveSeam = Math.abs(naive[0] - naive[naive.length - 1]);
  let naiveMax = 0;
  for (let i = 1; i < naive.length; i++) naiveMax = Math.max(naiveMax, Math.abs(naive[i] - naive[i - 1]));
  assert.ok(naiveSeam > naiveMax * 0.1 || naive[0] === 0, 'el filtrado de una vuelta empieza en reposo');
});

test('Friedlander: fase positiva de T ms y luego succión negativa; la reflexión llega después', () => {
  const y = S.friedlander(3, { ground: 0, sec: 0.05 });
  const T = Math.round(0.003 * R);
  assert.ok(y[Math.round(T * 0.5)] > 0.2);
  assert.ok(y[T + 20] < 0, 'succión tras T');
  let peakI = 0;
  for (let i = 0; i < y.length; i++) if (y[i] > y[peakI]) peakI = i;
  assert.ok(peakI < Math.round(0.0005 * R), 'subida casi instantánea');
  const g = S.friedlander(3, { ground: 0.7, groundMs: 1.1, sec: 0.05 });
  assert.ok(g[Math.round(0.0011 * R) + 12] > y[Math.round(0.0011 * R) + 12] + 0.25, 'reflexión en el suelo a 1,1 ms');
});

test('modos: caen con su constante y los agudos se apagan antes', () => {
  const y = S.modal([{ f: 1000, decay: 0.05, amp: 1 }], 0.4, 1);
  const e1 = S.rms(y, 0.0, 0.01), e2 = S.rms(y, 0.05, 0.06);
  assert.ok(Math.abs(20 * Math.log10(e2 / e1) - -8.69) < 1.2, 'e^-1 en 50 ms ≈ -8,7 dB');
  const modes = S.metalModes(2000, { count: 5, decay: 0.1 });
  for (let k = 1; k < modes.length; k++) {
    assert.ok(modes[k].f > modes[k - 1].f);
    assert.ok(modes[k].decay < modes[k - 1].decay);
  }
});

test('cola difusa: los graves duran más que los agudos', () => {
  const t = S.diffuseTail(3, { rtLow: 2.5, rtHigh: 0.5, seed: 4 });
  const lowEarly = S.rms(S.lp(t, 200), 0.1, 0.3), lowLate = S.rms(S.lp(t, 200), 1.0, 1.2);
  const highEarly = S.rms(S.hp(t, 4000), 0.1, 0.3), highLate = S.rms(S.hp(t, 4000), 1.0, 1.2);
  assert.ok(20 * Math.log10(lowLate / lowEarly) > 20 * Math.log10(highLate / highEarly) + 10);
});

test('granos y ruido: deterministas con la misma semilla', () => {
  const g = (i, r) => S.click(1000 + r() * 3000, 4, 3, i + 1);
  const a = S.scatter(0.5, 30, 7, { grain: g });
  const b = S.scatter(0.5, 30, 7, { grain: g });
  assert.deepEqual(Array.from(a.subarray(0, 4000)), Array.from(b.subarray(0, 4000)));
  assert.equal(a.length, Math.round(0.5 * R));
  assert.ok(D.peakAbs(a) > 0);
});
