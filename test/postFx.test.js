// test/postFx.test.js
// Postproceso con pmndrs/postprocessing (client/js/core/postFx.js): solo en calidades media y alta, con el ajuste
// «Brillo» encendido (por defecto sí).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postFxEnabled } from '../client/js/core/postFx.js';
import { sanitizeSettings } from '../client/js/core/settings.js';

test('postproceso: solo media y alta, y si el ajuste está encendido', () => {
  assert.equal(postFxEnabled('alta', true), true);
  assert.equal(postFxEnabled('media', true), true);
  assert.equal(postFxEnabled('baja', true), false);
  assert.equal(postFxEnabled('minima', true), false);
  assert.equal(postFxEnabled('alta', false), false);
});

test('ajustes: el brillo viene encendido y se guarda apagado si se apaga', () => {
  assert.equal(sanitizeSettings({}).bloom, true);
  assert.equal(sanitizeSettings({ bloom: false }).bloom, false);
  assert.equal(sanitizeSettings({ bloom: 'x' }).bloom, true);
});
