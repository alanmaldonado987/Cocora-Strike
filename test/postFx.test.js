// test/postFx.test.js
// Postproceso con pmndrs/postprocessing (client/js/core/postFx.js): solo en calidades media y alta, con el ajuste
// «Brillo» encendido (por defecto sí).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postFxConfig } from '../client/js/core/postFx.js';
import { sanitizeSettings } from '../client/js/core/settings.js';

test('postproceso: solo media y alta, con lo que esté encendido en Ajustes', () => {
  assert.deepEqual(postFxConfig('alta', { bloom: true, look: 'cine' }), { bloom: true, look: 'cine' });
  assert.deepEqual(postFxConfig('media', { bloom: false, look: 'suave' }), { bloom: false, look: 'suave' });
  assert.deepEqual(postFxConfig('media', { bloom: true, look: 'no' }), { bloom: true, look: 'no' });
  assert.equal(postFxConfig('alta', { bloom: false, look: 'no' }), null);
  assert.equal(postFxConfig('baja', { bloom: true, look: 'cine' }), null);
  assert.equal(postFxConfig('minima', { bloom: true, look: 'cine' }), null);
});

test('ajustes: el brillo viene encendido y se guarda apagado si se apaga', () => {
  assert.equal(sanitizeSettings({}).bloom, true);
  assert.equal(sanitizeSettings({ bloom: false }).bloom, false);
  assert.equal(sanitizeSettings({ bloom: 'x' }).bloom, true);
});

test('ajustes: el color de cine viene de fábrica, y quien había apagado el de antes sigue sin retoque', () => {
  assert.equal(sanitizeSettings({}).look, 'cine');
  assert.equal(sanitizeSettings({ look: 'suave' }).look, 'suave');
  assert.equal(sanitizeSettings({ look: 'sepia', colorGrade: true }).look, 'cine');
  assert.equal(sanitizeSettings({ colorGrade: false }).look, 'no');
});
