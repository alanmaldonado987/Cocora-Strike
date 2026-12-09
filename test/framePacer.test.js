// Tope de FPS con una hora límite (client/js/core/framePacer.js): la media sale en el tope con pantallas de 60, 75 y 144 Hz
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFramePacer } from '../client/js/core/framePacer.js';

/** FPS dibujados en `seconds` s de rAF a `hz` con un tope de `cap` (con un poco de ruido en las marcas). */
function rate(hz, cap, seconds = 10) {
  const pacer = createFramePacer();
  const dt = 1000 / hz;
  let drawn = 0;
  for (let i = 0; i < hz * seconds; i++) {
    const t = i * dt + ((i * 7919) % 13) / 13 * 0.4 - 0.2;
    if (pacer.due(t, cap > 0 ? 1000 / cap : 0)) drawn++;
  }
  return drawn / seconds;
}

test('la media de fotogramas dibujados es el tope (o la pantalla si es más lenta)', () => {
  for (const [hz, cap, want] of [[60, 30, 30], [60, 45, 45], [60, 60, 60], [75, 30, 30], [75, 45, 45], [75, 60, 60], [144, 30, 30], [144, 45, 45], [144, 60, 60], [60, 0, 60], [144, 0, 144]]) {
    const got = rate(hz, cap);
    assert.ok(Math.abs(got - want) <= 1, `${hz} Hz, tope ${cap}: ${got} FPS (esperado ${want})`);
  }
});

test('tras un tirón se vuelve a sincronizar sin dibujar de golpe los atrasados', () => {
  const pacer = createFramePacer();
  const cap = 1000 / 30;
  let t = 0;
  for (let i = 0; i < 60; i++) pacer.due((t += 1000 / 60), cap);
  t += 500; // medio segundo sin rAF
  let burst = 0;
  for (let i = 0; i < 4; i++) if (pacer.due((t += 1000 / 60), cap)) burst++;
  assert.ok(burst <= 2, `${burst} dibujos seguidos tras el tirón`);
});
