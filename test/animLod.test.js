// Nivel de detalle de la animación de soldados remotos y bots
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { animationStride, fovZoomScale, ANIM_LOD_HIDDEN_STRIDE, ANIM_LOD_BASE_FOV } from '../client/js/player/animLod.js';

test('animLod: cerca y visible cada fotograma, lejos cada 2/4/8, fuera de cámara cada 8', () => {
  assert.equal(animationStride(5, true), 1);
  assert.equal(animationStride(28, true), 1);
  assert.equal(animationStride(40, true), 2);
  assert.equal(animationStride(100, true), 4);
  assert.equal(animationStride(300, true), 8);
  assert.equal(animationStride(3, false), ANIM_LOD_HIDDEN_STRIDE);
  assert.equal(animationStride(NaN, true), 1, 'distancia inválida = la más segura');
});

test('animLod: con mira el enemigo lejano cuenta como cercano', () => {
  assert.equal(fovZoomScale(ANIM_LOD_BASE_FOV), 1);
  assert.equal(fovZoomScale(90), 1, 'nunca alarga la distancia');
  const scope4x = fovZoomScale(20);
  assert.ok(scope4x > 0.2 && scope4x < 0.3, `zoom ${scope4x}`);
  assert.equal(animationStride(110, true, scope4x), 1, 'a 110 m con mira x4 se anima cada fotograma');
});
