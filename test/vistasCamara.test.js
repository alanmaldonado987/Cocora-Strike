// test/vistasCamara.test.js
// Vistas de cámara: la mezcla entre primera y tercera persona, los ojos en carros de techo bajo y la cámara de tercera
// persona que atraviesa troncos sin quedarse dentro de uno.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';
import { generateCocoraMap } from '../shared/mapData.js';
import { VEHICLE_TYPES, SEATED_FEET_BELOW_SEAT, SEATED_EYE_HEIGHT } from '../shared/vehicles.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { cameraRaycast, viewBlendEase, VIEW_BLEND } = await import('../client/js/player/camera.js');
const { seatedEyeDrop, CABIN_EYE } = await import('../client/js/player/vehicleDriving.js');

test('viewBlendEase: de 0 a 1, sin pasarse y siempre hacia adelante', () => {
  assert.equal(viewBlendEase(0), 0);
  assert.equal(viewBlendEase(1), 1);
  assert.equal(viewBlendEase(-2), 0);
  assert.equal(viewBlendEase(3), 1);
  let prev = 0;
  for (let u = 0.05; u <= 1.0001; u += 0.05) {
    const k = viewBlendEase(u);
    assert.ok(k >= prev, `monótona en ${u}`);
    prev = k;
  }
  // Apuntar por la mira no puede retrasarse tanto como el cambio con la tecla V
  assert.ok(VIEW_BLEND.adsSec < VIEW_BLEND.switchSec && VIEW_BLEND.adsSec <= 0.15);
});

test('seatedEyeDrop: en carros con techo los ojos quedan bajo el techo; motos y bancas no cambian', () => {
  for (const [id, t] of Object.entries(VEHICLE_TYPES)) {
    t.seats.forEach((s, i) => {
      const drop = seatedEyeDrop(id, i);
      assert.ok(drop >= 0 && drop <= CABIN_EYE.maxDrop, `${id}/${i}: ${drop}`);
      if (!(t.floorY != null || s.cabin)) assert.equal(drop, 0, `${id}/${i} va al aire`);
    });
  }
  // El Tesla (el más bajo): antes el techo quedaba a 11 cm de los ojos
  const t = VEHICLE_TYPES.tesla_m3;
  const roof = t.eyeRoofY ?? t.height;
  const eye = t.seats[0].y - SEATED_FEET_BELOW_SEAT + SEATED_EYE_HEIGHT - seatedEyeDrop('tesla_m3', 0);
  assert.ok(roof - eye >= 0.25, `techo del Tesla a ${(roof - eye).toFixed(2)} m de los ojos`);
  assert.equal(seatedEyeDrop('no_existe', 0), 0);
});

test('cameraRaycast: atraviesa un tronco, pero con stopInside no deja la cámara dentro de él', () => {
  const map = generateCocoraMap(7);
  const trunk = map.colliders.allColliders.find((c) => c.type === 'cylinder' && c.r <= 0.8 && c.r > 0.25 && c.enabled !== false);
  assert.ok(trunk, 'el mapa tiene troncos o postes delgados');
  const y = (trunk.minY + trunk.maxY) / 2;
  // Desde 2 m al oeste del tronco, mirando al este (atraviesa el cilindro por su centro)
  const origin = new THREE.Vector3(trunk.x - 2, y, trunk.z);
  const dir = new THREE.Vector3(1, 0, 0);
  const enter = 2 - trunk.r;
  // Rayo que termina dentro del tronco: sin stopInside lo atraviesa; con stopInside se para en su cara
  const mid = 2; // el centro del tronco
  const through = cameraRaycast(map, origin, dir, mid);
  assert.equal(through.hit, false);
  const stop = cameraRaycast(map, origin, dir, mid, true);
  assert.equal(stop.hit, true);
  assert.ok(Math.abs(stop.dist - enter) < 0.15, `se para en la cara del tronco: ${stop.dist} ≈ ${enter}`);
  // Rayo que lo cruza entero y sigue (si no hay nada detrás): el tronco no lo detiene
  const far = cameraRaycast(map, origin, dir, 2 + trunk.r + 0.6, true);
  assert.ok(!far.hit || far.dist > 2 + trunk.r, `más allá del tronco: ${JSON.stringify(far)}`);
});
