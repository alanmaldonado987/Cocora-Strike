// Ajuste «Campo de visión»: grados reales en el menú, lo guardado de antes y el zoom de las miras.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const stored = new Map();
globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => void stored.set(k, String(v)), removeItem: (k) => void stored.delete(k) };
stored.set('cocora.settings.v1', JSON.stringify({ fov: 20, v: 2 })); // el tope de antes

const { getSettings, updateSettings, resetSettings, fovDegrees, thirdPersonFov, THIRD_FOV_SHARE, DEFAULT_SETTINGS, FOV_FIRST_MIN, FOV_FIRST_MAX, FOV_OFFSET_MIN, FOV_OFFSET_MAX } = await import('../client/js/core/settings.js');
const { adsFovForSight, SIGHTS, SIGHT_BASE_FOV } = await import('../shared/sights.js');

test('campo de visión: de fábrica es el de siempre (78° en 1.ª persona, 70° en 3.ª)', () => {
  assert.equal(DEFAULT_SETTINGS.fov, 0);
  assert.deepEqual(fovDegrees(0), { first: 78, third: 70 });
  assert.equal(fovDegrees(FOV_OFFSET_MIN).first, FOV_FIRST_MIN);
  assert.equal(fovDegrees(FOV_OFFSET_MAX).first, FOV_FIRST_MAX);
  // La 3.ª persona se mueve solo una parte: con el campo alto la cámara del hombro se alejaba mucho
  assert.equal(thirdPersonFov(10) - thirdPersonFov(0), 10 * THIRD_FOV_SHARE);
  assert.ok(THIRD_FOV_SHARE > 0 && THIRD_FOV_SHARE < 1);
  assert.ok(fovDegrees(FOV_OFFSET_MAX).third <= 85, `3.ª persona con el máximo: ${fovDegrees(FOV_OFFSET_MAX).third}°`);
  assert.ok(fovDegrees(FOV_OFFSET_MIN).third >= 60, `3.ª persona con el mínimo: ${fovDegrees(FOV_OFFSET_MIN).third}°`);
});

test('campo de visión: lo guardado de antes (−15 … +20) sigue valiendo y lo demás se acota', () => {
  assert.equal(getSettings().fov, 20);
  updateSettings({ fov: -15 });
  assert.equal(getSettings().fov, -15);
  updateSettings({ fov: 500 });
  assert.equal(getSettings().fov, FOV_OFFSET_MAX);
  updateSettings({ fov: -500 });
  assert.equal(getSettings().fov, FOV_OFFSET_MIN);
  resetSettings();
  assert.equal(getSettings().fov, 0);
});

test('campo de visión: el zoom de las miras no depende del ajuste', () => {
  assert.equal(SIGHT_BASE_FOV, 78);
  for (const fov of [FOV_OFFSET_MIN, 0, FOV_OFFSET_MAX]) {
    updateSettings({ fov });
    assert.ok(Math.abs(adsFovForSight('x4', 58) - 22.9) < 0.2, `4x con ${fov}: ${adsFovForSight('x4', 58)}`);
  }
  assert.ok(SIGHTS.x4);
});
