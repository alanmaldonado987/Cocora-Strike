// Detalle dinámico (client/js/core/detailScaler.js): baja solo con la resolución ya al mínimo y sube con ella al máximo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDetailScaler, DETAIL_LEVELS, msaaSamplesFor } from '../client/js/core/detailScaler.js';

function run(scaler, frameMs, seconds, res, t0 = 0) {
  let last = null;
  let t = t0;
  for (; t < t0 + seconds * 1000; t += frameMs) {
    const r = scaler.sample(frameMs, t, res);
    if (r !== null) last = r;
  }
  return { last, t };
}

test('a ~30 FPS con la resolución al mínimo baja el detalle por pasos; sin estar al mínimo no lo toca', () => {
  const s = createDetailScaler();
  assert.equal(run(s, 33, 10, { resolutionAtMin: false, resolutionAtMax: false }).last, null);
  assert.equal(s.scale, 1);
  const { last } = run(s, 33, 30, { resolutionAtMin: true, resolutionAtMax: false });
  assert.equal(last, DETAIL_LEVELS[DETAIL_LEVELS.length - 1]);
});

test('con rendimiento de sobra y la resolución al máximo recupera el detalle, sin oscilar', () => {
  const s = createDetailScaler();
  let { t } = run(s, 33, 6, { resolutionAtMin: true, resolutionAtMax: false });
  assert.ok(s.scale < 1);
  const before = s.scale;
  ({ t } = run(s, 10, 25, { resolutionAtMin: false, resolutionAtMax: true }, t));
  assert.ok(s.scale > before, 'sube');
  // Si al subir vuelve a faltar, baja y la siguiente prueba tarda el doble
  const up = s.scale;
  ({ t } = run(s, 33, 6, { resolutionAtMin: true, resolutionAtMax: false }, t));
  assert.ok(s.scale < up);
  const after = s.scale;
  run(s, 10, 25, { resolutionAtMin: false, resolutionAtMax: true }, t);
  assert.equal(s.scale, after, 'espera más antes de volver a probar');
});

test('el antialiasing es lo primero que se recorta', () => {
  assert.equal(msaaSamplesFor(1, 4), 4);
  assert.equal(msaaSamplesFor(0.75, 4), 2);
  assert.equal(msaaSamplesFor(0.5, 4), 0);
  assert.equal(msaaSamplesFor(0.75, 0), 0, 'sin MSAA en el preset no se añade');
});
