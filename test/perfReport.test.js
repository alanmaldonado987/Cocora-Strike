// Diagnóstico de ?perf: frecuencia de la pantalla, resumen legible y el informe que el servidor escribe en su consola
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refreshRateOf, perfLines } from '../client/js/ui/perfOverlay.js';

const sample = {
  fps: 22, p50: 44.1, p95: 66.7, worst: 120.4, cpuMs: 31.2, cpu95: 48, gpuMs: null, hz: 120, cap: 30, parts: 'dibujo 18.2 · soldados 6.1', calls: 410, tris: 620,
  players: 9, scene: '718×332', canvas: '844×390', css: '844×390', dpr: 3, quality: 'movil', level: '', governor: 'gpu 2/9 cpu 1/5', state: 'ground',
  gpu: 'Adreno (TM) 619', cores: 8, mem: 4, tex: 250, geo: 900, programs: 120, heap: 210, net: 'websocket 50/63 ms', foliage: '12/80'
};

test('frecuencia de la pantalla: la de los fotogramas cortos, aunque muchos se pierdan', () => {
  const gaps = (hz, lost) => Array.from({ length: 120 }, (_, i) => (1000 / hz) * (i % 10 < lost ? 3 : 1) + (i % 3) * 0.2);
  for (const hz of [60, 90, 120, 144, 165]) assert.equal(refreshRateOf(gaps(hz, 7)), hz);
  assert.equal(refreshRateOf([16, 16]), null, 'aún no se sabe');
});

test('el resumen cabe en líneas cortas y dice lo que hace falta', () => {
  const lines = perfLines(sample);
  assert.ok(lines.every((l) => l.length < 110));
  const all = lines.join('\n');
  for (const part of ['22 FPS', 'CPU 31.2', 'GPU sin dato', '120 Hz', '410 llamadas', '620k', '718×332', '×3', 'movil', 'Adreno (TM) 619', 'dibujo 18.2', 'tope 30']) assert.ok(all.includes(part), part);
});
