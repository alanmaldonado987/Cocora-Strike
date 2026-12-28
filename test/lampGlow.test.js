// Resplandor de noche de las farolas del Cocora (client/js/world/lampGlow.js): un elipsoide por cabeza de luz, girado con
// la farola, y de un color que el brillo del postproceso toma.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LAMP_HEADS, LAMP_GLOW_COLOR, lampGlowSpots, buildLampGlow } from '../client/js/world/lampGlow.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('un resplandor por cabeza de luz de cada farola', () => {
  const props = {
    streetlightsMountain: [{ x: 0, y: 10, z: 0 }],
    streetlightsTwin: [{ x: 5, y: 10, z: 5 }, { x: 9, y: 11, z: 9 }],
    streetlightsLantern: [{ x: -5, y: 12, z: 2 }]
  };
  assert.equal(lampGlowSpots(props).length, 1 + 2 * 2 + 1);
  assert.equal(lampGlowSpots({}).length, 0);
  assert.equal(lampGlowSpots(undefined).length, 0);
});

test('la cabeza gira con la farola igual que su malla', () => {
  const [hx, hy, hz] = LAMP_HEADS.streetlightsMountain[0];
  for (const rotY of [0, Math.PI / 2, 2.1, -0.7]) {
    const [spot] = lampGlowSpots({ streetlightsMountain: [{ x: 3, y: 20, z: -4, rotY, scale: 1 }] });
    const expected = new THREE.Vector3(hx, hy, hz).applyEuler(new THREE.Euler(0, rotY, 0)).add(new THREE.Vector3(3, 20, -4));
    near(spot.x, expected.x);
    near(spot.y, expected.y);
    near(spot.z, expected.z);
  }
});

test('la malla lleva una instancia por resplandor y no tapa ni escribe profundidad', () => {
  assert.equal(buildLampGlow({}), null);
  const mesh = buildLampGlow({ streetlightsTwin: [{ x: 0, y: 0, z: 0 }], streetlightsLantern: [{ x: 4, y: 0, z: 0 }] });
  assert.equal(mesh.count, 3);
  assert.equal(mesh.material.blending, THREE.AdditiveBlending);
  assert.equal(mesh.material.depthWrite, false);
});

test('el color pasa el umbral del brillo (luminancia lineal 0,6)', () => {
  const c = new THREE.Color(LAMP_GLOW_COLOR);
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  assert.ok(lum > 0.75, `luminancia ${lum.toFixed(2)}`);
});
