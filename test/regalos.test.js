// Regalos (evento de Navidad): todo el botín del mapa va en regalos que se abren con E; sus objetos caen dispersos
// alrededor (fuera de las piezas desarmadas) y se recogen uno por uno. Los bots también los abren.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REGALOS } from '../shared/regalos.data.js';

test('regalos: cuatro modelos, cada uno con su versión abierta (desarmada) más ancha que cerrada', () => {
  assert.equal(Object.keys(REGALOS).length, 4);
  for (const [key, m] of Object.entries(REGALOS)) {
    assert.ok(Math.abs(m.cerrado.dims[1] - 1) < 0.1, `${key}: el cerrado mide ~1 m de alto`);
    assert.ok(Math.max(m.abierto.dims[0], m.abierto.dims[2]) > Math.max(m.cerrado.dims[0], m.cerrado.dims[2]) * 2, `${key}: abierto`);
  }
});
