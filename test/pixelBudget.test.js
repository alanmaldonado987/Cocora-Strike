// Presupuesto de píxeles de la resolución interna (client/js/core/quality.js → budgetedPreset)
import test from 'node:test';
import assert from 'node:assert/strict';
import { QUALITY_PRESETS, PIXEL_BUDGET_MP, budgetedPreset } from '../client/js/core/quality.js';

const internalPx = (q, w, h, dpr) => {
  const ratio = Math.min(dpr, q.maxPixelRatio);
  return w * h * ratio * ratio * q.renderScaleMax * q.renderScaleMax;
};

test('presupuesto de píxeles: en 1080p no cambia nada en calidad alta y media', () => {
  for (const id of ['media', 'alta']) {
    const p = QUALITY_PRESETS[id];
    const b = budgetedPreset(p, 1920, 1080, 1);
    assert.equal(b.renderScaleMax, p.renderScaleMax, id);
    assert.equal(b.renderScaleMin, p.renderScaleMin, id);
  }
});

test('presupuesto de píxeles: 1440p y 4K dibujan lo mismo que el presupuesto (no 2-4 veces más)', () => {
  for (const id of Object.keys(QUALITY_PRESETS)) {
    const p = QUALITY_PRESETS[id];
    for (const [w, h, dpr] of [[2560, 1440, 1], [3840, 2160, 1], [2560, 1440, 1.5], [1920, 1080, 2]]) {
      const b = budgetedPreset(p, w, h, dpr);
      const px = internalPx(b, w, h, dpr);
      assert.ok(px <= PIXEL_BUDGET_MP[id] * 1e6 * 1.001 || b.renderScaleMax === 0.3, `${id} ${w}x${h}@${dpr}: ${px}`);
      assert.ok(b.renderScaleMin <= b.renderScaleMax && b.renderScaleMin >= 0.3, `${id} mínimo`);
      assert.ok(b.minPixelRatio <= b.maxPixelRatio, `${id} ratio`);
    }
  }
});
