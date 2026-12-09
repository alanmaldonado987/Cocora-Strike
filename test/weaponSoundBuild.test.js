// test/weaponSoundBuild.test.js
// Piezas puras de tools/build_weapon_sounds.mjs: igualar el nivel de las variantes de una misma perspectiva (una
// sola ganancia de mezcla por nombre), limitar las colas que se estancan (ecos que cuelgan) y el recorte final.

import test from 'node:test';
import assert from 'node:assert/strict';
import { equalizeVariants, limitDecay, finish } from '../tools/build_weapon_sounds.mjs';
import { loudness, rng, gainToDb } from '../tools/sound/dsp.mjs';

const RATE = 48000;
const lufs = (x) => loudness(x, RATE).momentaryMax;
const noiseBurst = (amp, seed, secs = 0.6) => {
  const r = rng(seed);
  return Float32Array.from({ length: RATE * secs }, (_, i) => amp * (r() * 2 - 1) * Math.exp(-i / (0.1 * RATE)));
};

test('variantes: las más fuertes bajan hasta la más floja y la ganancia común es el mayor faltante', () => {
  // Tres variantes con objetivo -20: dos llegaron (faltante 0) y una se quedó 3,5 dB corta por su pico
  const target = -20;
  const clips = [noiseBurst(0.3, 1), noiseBurst(0.1, 2), noiseBurst(0.2, 3)].map((y) => ({ y }));
  for (const c of clips) c.shortfall = Math.max(0, target - lufs(c.y));
  const before = clips.map((c) => lufs(c.y));
  const { gainDb } = equalizeVariants(clips, target);
  const after = clips.map((c) => lufs(c.y));
  assert.ok(Math.max(...after) - Math.min(...after) < 0.2, `dispersión ${after.map((v) => v.toFixed(1))}`);
  assert.ok(Math.abs(gainDb - (target - Math.min(...before))) < 0.15, `ganancia ${gainDb}`);
  // La más floja no se toca (no se sube: no tiene margen de pico)
  const weakest = before.indexOf(Math.min(...before));
  assert.ok(Math.abs(after[weakest] - before[weakest]) < 1e-6);
});

test('cola: un eco que se estanca a 0,5-1 s se baja a la caída esperada; una caída normal no se toca', () => {
  const r = rng(7);
  const n = RATE * 1.5;
  const decay = Float32Array.from({ length: n }, (_, i) => (r() * 2 - 1) * Math.exp((-6.9 * i) / (1.0 * RATE)));
  const hang = Float32Array.from(decay, (v, i) => (i > 0.5 * RATE && i < RATE ? v + (r() * 2 - 1) * 0.08 : v));
  const rms = (x, a, b) => Math.sqrt(x.subarray(a * RATE, b * RATE).reduce((s, v) => s + v * v, 0) / ((b - a) * RATE));
  const fixed = limitDecay(hang, RATE, 1.0);
  const same = limitDecay(decay, RATE, 1.0);
  assert.ok(gainToDb(rms(fixed, 0.7, 0.95) / rms(hang, 0.7, 0.95)) < -6, 'el eco colgado baja');
  assert.ok(Math.abs(gainToDb(rms(same, 0.2, 1.4) / rms(decay, 0.2, 1.4))) < 0.5, 'la caída normal queda igual');
  assert.ok(Math.abs(gainToDb(rms(fixed, 0, 0.12) / rms(hang, 0, 0.12))) < 0.01, 'el ataque no se toca');
});

test('recorte final: corta donde la cola cae 45 dB bajo el tramo más fuerte', () => {
  const x = Float32Array.from({ length: RATE * 2 }, (_, i) => Math.sin(i / 3) * Math.exp((-6.9 * i) / RATE)); // -60 dB/s
  const y = finish(x, 2, 0.2);
  // -45 dB a 0,75 s (+80 ms de margen)
  assert.ok(y.length / RATE > 0.78 && y.length / RATE < 0.9, `${(y.length / RATE).toFixed(2)} s`);
});
