// test/adsView.test.js
// Apuntando y disparando (client/js/player/adsView.js): el retroceso por código se queda corto al apuntar y el plano
// cercano de la cámara del arma retrocede con el arma, así nunca corta la mira ni deja ver el interior del arma (texturas
// que desaparecían en fusiles, subfusiles y pesadas al disparar con la mira de hierro). Con el rig del pack y su clip de
// disparo: test/fpPackOptics.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADS_KICK, adsRecoil, adsNearPlane } from '../client/js/player/adsView.js';

const NEAR = 0.01;

test('retroceso: en cadera el de siempre; apuntando más corto hacia atrás y con tope', () => {
  const out = [0, 0];
  assert.deepEqual(adsRecoil(0.1, 0.2, 0, out), [0.1, 0.2]);
  adsRecoil(0.1, 0.2, 1, out);
  assert.ok(out[0] <= ADS_KICK.maxZ + 1e-12 && out[0] < 0.1 * ADS_KICK.z + 1e-12, `z ${out[0]}`);
  assert.ok(Math.abs(out[1] - 0.2 * ADS_KICK.pitch) < 1e-12);
  // Poco retroceso: escalado, sin tope
  adsRecoil(0.01, 0.02, 1, out);
  assert.ok(Math.abs(out[0] - 0.01 * ADS_KICK.z) < 1e-12);
  // A medio apuntar, entre los dos
  adsRecoil(0.1, 0.2, 0.5, out);
  assert.ok(out[0] < 0.1 && out[0] > ADS_KICK.maxZ);
  // Devuelve el mismo array (sin asignar)
  assert.equal(adsRecoil(0, 0, 1, out), out);
});

test('plano cercano: el de siempre en cadera, el de la mira al apuntar quieto y retrocede con el arma', () => {
  const relief = 0.18;
  const nearAds = relief - 0.035;
  assert.equal(adsNearPlane(NEAR, nearAds, 0, relief, 0.5), NEAR);
  assert.ok(Math.abs(adsNearPlane(NEAR, nearAds, 1, relief, relief) - nearAds) < 1e-12);
  // El arma viene 4 cm hacia el ojo: el plano también, la misma sección del arma sigue a la vista
  assert.ok(Math.abs(adsNearPlane(NEAR, nearAds, 1, relief, relief - 0.04) - (nearAds - 0.04)) < 1e-12);
  // Más lejos que en reposo (subiendo a la mira desde la cadera): nunca más allá del de reposo
  assert.ok(Math.abs(adsNearPlane(NEAR, nearAds, 1, relief, relief + 0.3) - nearAds) < 1e-12);
  // Nunca por debajo del mínimo
  assert.equal(adsNearPlane(NEAR, nearAds, 1, relief, 0.02), NEAR);
});
