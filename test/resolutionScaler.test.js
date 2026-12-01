// Resolución dinámica: baja si faltan fotogramas, sube con margen y no oscila a 60 Hz
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResolutionScaler } from '../client/js/core/resolution.js';

/** Alimenta `seconds` de fotogramas de `ms` y devuelve los cambios pedidos. */
function run(scaler, ms, seconds, start = 0) {
  const changes = [];
  let t = start;
  const end = start + seconds * 1000;
  while (t < end) {
    t += ms;
    const r = scaler.sample(ms, t);
    if (r !== null) changes.push(r);
  }
  return { changes, t };
}

test('resolution: baja la resolución cuando el juego va por debajo de 50 FPS y respeta el mínimo', () => {
  const s = createResolutionScaler({ min: 0.75, max: 1.5 });
  const { changes } = run(s, 33, 20);
  assert.ok(changes.length > 0);
  assert.ok(changes.every((r, i) => i === 0 || r < changes[i - 1]), 'solo baja');
  assert.equal(s.ratio, 0.75);
});

test('resolution: a 60 Hz estables no cambia nada si ya está al máximo', () => {
  const s = createResolutionScaler({ min: 0.75, max: 1.5 });
  const { changes } = run(s, 16.7, 60);
  assert.deepEqual(changes, []);
  assert.equal(s.ratio, 1.5);
});

test('resolution: con margen real (144 Hz) recupera la resolución', () => {
  const s = createResolutionScaler({ min: 0.75, max: 1.5 });
  const { t } = run(s, 30, 10);
  assert.ok(s.ratio < 1.5);
  run(s, 7, 60, t);
  assert.equal(s.ratio, 1.5);
});

test('resolution: si un intento de subir a 60 Hz no aguanta, espera el doble antes de reintentar', () => {
  const s = createResolutionScaler({ min: 0.5, max: 1.5, probeEveryMs: 10000 });
  let { t } = run(s, 30, 7); // baja
  ({ t } = run(s, 16.7, 2.5, t)); // una ventana para asentar
  const low = s.ratio;
  // 60 Hz estables: a los ~10 s del último cambio prueba subir un escalón
  ({ t } = run(s, 16.7, 12, t));
  assert.ok(s.ratio > low, 'intentó subir');
  // vuelve a ir lento: baja, y la próxima prueba tarda el doble (~20 s)
  ({ t } = run(s, 30, 4, t));
  ({ t } = run(s, 16.7, 2.5, t)); // una ventana para asentar
  const afterFail = s.ratio;
  assert.ok(afterFail < low + 0.05, 'bajó tras el intento fallido');
  ({ t } = run(s, 16.7, 12, t));
  assert.equal(s.ratio, afterFail, 'no reintenta a los 10 s');
  run(s, 16.7, 12, t);
  assert.ok(s.ratio > afterFail, 'reintenta tras la espera doble');
});

test('resolution: ignora fotogramas absurdos (pestaña en segundo plano)', () => {
  const s = createResolutionScaler({ min: 0.75, max: 1.5 });
  for (let i = 1; i <= 20; i++) s.sample(5000, i * 5000);
  assert.equal(s.ratio, 1.5);
});
