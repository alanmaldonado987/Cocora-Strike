// test/pingAim.test.js
// Rayo de las marcas (client/js/ui/pingAim.js): choca con soldados, vehículos y objetos antes que con el suelo, y la
// marca cae en el punto del choque (fija: no sigue a nadie).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickPingHit, rayCapsule, rayHeadingBox, raySphere } from '../client/js/ui/pingAim.js';

const o = { x: 0, y: 1.6, z: 0 };
const fwd = { x: 0, y: 0, z: 1 };

test('marca: el rayo choca con un soldado antes que con la pared de detrás', () => {
  // A la altura del pecho (1 m), en la parte recta de la cápsula
  const hit = pickPingHit({ x: 0, y: 1, z: 0 }, fwd, 30, { bodies: [{ x: 0, y: 0, z: 10 }] });
  assert.equal(hit.what, 'body');
  assert.ok(Math.abs(hit.dist - (10 - 0.42)) < 1e-6);
  // Al lado (a 1 m del rayo): no
  assert.equal(pickPingHit(o, fwd, 30, { bodies: [{ x: 1, y: 0, z: 10 }] }).what, 'world');
  // Agachado (1,25 m) y el rayo pasa por encima a 1,6 m: no
  assert.equal(rayCapsule(o, fwd, { x: 0, y: 0, z: 10 }, 1.25, 0.42), Infinity);
});

test('marca: vehículo girado por su rumbo y objeto del suelo', () => {
  // Carro de 4,7 × 2,2 × 1,9 m a 20 m, atravesado (rumbo 90°): se cruza a lo ancho de su largo
  const car = { x: 0, y: 0, z: 20, heading: Math.PI / 2, length: 4.7, width: 2.2, height: 1.9 };
  assert.ok(Math.abs(rayHeadingBox(o, fwd, car, car.heading, car.length, car.width, car.height) - (20 - 1.1)) < 1e-6);
  car.heading = 0;
  assert.ok(Math.abs(rayHeadingBox(o, fwd, car, car.heading, car.length, car.width, car.height) - (20 - 2.35)) < 1e-6);
  assert.equal(pickPingHit(o, fwd, Infinity, { vehicles: [car] }).what, 'vehicle');
  // Más bajo que el rayo: no
  assert.equal(rayHeadingBox(o, fwd, { ...car, y: -1 }, 0, 4.7, 2.2, 1.9), Infinity);
  // Objeto en el suelo mirando hacia abajo
  const down = { x: 0, y: -Math.SQRT1_2, z: Math.SQRT1_2 };
  const hit = pickPingHit(o, down, 2.3, { loot: [{ x: 0, y: 0, z: 1.3 }] });
  assert.equal(hit.what, 'loot');
  assert.ok(raySphere(o, down, 0, 0.3, 1.3, 0.45) < 2.3);
});

test('marca: al cielo y sin nada delante, no hay marca; lo más cercano gana', () => {
  assert.equal(pickPingHit(o, { x: 0, y: 1, z: 0 }, Infinity, { bodies: [{ x: 0, y: 0, z: 10 }] }), null);
  const hit = pickPingHit(o, fwd, 50, { bodies: [{ x: 0, y: 0, z: 30 }], vehicles: [{ x: 0, y: 0, z: 12, heading: 0, length: 2, width: 1, height: 2 }] });
  assert.equal(hit.what, 'vehicle');
});
