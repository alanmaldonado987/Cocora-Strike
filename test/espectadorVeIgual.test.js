// Quien mira a otro jugador debe ver alrededor de él lo mismo que él: las piedras del río, el pasto y las coberturas
// se dibujan por distancia a un punto (world.updateRenderBudget), y ese punto tiene que ser el jugador que se mira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickRenderViewer } from '../client/js/core/renderViewer.js';
import { FOLIAGE_TIERS, tileDetailLevel } from '../client/js/world/foliageStreaming.js';

const out = { x: 0, y: 0, z: 0 };
const cam = { x: -203, y: 20, z: 148 };
const target = { x: -200, y: 18, z: 150 };

test('vivo y por sus ojos: el propio jugador', () => {
  const me = { x: 5, y: 16, z: 7, alive: true, active: true };
  assert.equal(pickRenderViewer(me, null, cam, false, out), me);
});

test('mirando a otro: el jugador que se mira, no el propio', () => {
  // Así queda quien entra a una partida en curso: parado en (40, 52, 0)
  const me = { x: 40, y: 52, z: 0, alive: false, active: true };
  const v = pickRenderViewer(me, target, cam, false, out);
  assert.deepEqual({ x: v.x, y: v.y, z: v.z }, target);
});

test('cámara libre, repetición de la muerte o dron: la cámara', () => {
  const dead = { x: 40, y: 52, z: 0, alive: false, active: true };
  assert.deepEqual({ ...pickRenderViewer(dead, null, cam, false, out) }, cam);
  const alive = { x: 5, y: 16, z: 7, alive: true, active: true };
  assert.deepEqual({ ...pickRenderViewer(alive, null, cam, true, out) }, cam);
});

test('en la sala no cambia nada', () => {
  const me = { x: 0, y: 30, z: 0, alive: true, active: false };
  assert.equal(pickRenderViewer(me, target, cam, true, out), me);
});

test('las piedras del río junto al espectado se dibujan desde él y no desde (40, 52, 0)', () => {
  const tier = FOLIAGE_TIERS.ground; // cantos rodados, espuma y pasto alto
  const tile = { cx: -192, cz: 160 }; // el bloque donde está el espectado
  const fromBody = tileDetailLevel(tier, tile.cx, tile.cz, 40, 0, 52 - 16);
  const fromTarget = tileDetailLevel(tier, tile.cx, tile.cz, target.x, target.z, 2);
  assert.equal(fromBody, 0, 'desde el jugador parado, ese bloque queda oculto: el fallo reportado');
  assert.equal(fromTarget, 1);
});
