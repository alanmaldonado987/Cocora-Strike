// test/ctfMode.test.js
// Modo Captura la bandera: la configuración que acepta la sala (shared/ctfMode.js), si se alcanza una bandera y los
// textos de la interfaz (client/js/ui/ctfText.js). Las reglas de la partida se prueban en rust/cocora-sala
// (src/pruebas/bandera.rs).

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CTF_CONFIG,
  CTF_MAP_IDS,
  CTF_PICKUP_RADIUS,
  CTF_CAPTURE_RADIUS,
  CTF_REACH_HEIGHT,
  sanitizeCtfConfig,
  ctfReaches
} from '../shared/ctfMode.js';
import { isScenarioMapId } from '../shared/maps.js';
import { ctfFlagBanner, ctfFlagLabel } from '../client/js/ui/ctfText.js';

test('la configuración de fábrica es válida y se juega en los dos escenarios', () => {
  assert.deepEqual(sanitizeCtfConfig({}), DEFAULT_CTF_CONFIG);
  assert.deepEqual(sanitizeCtfConfig(DEFAULT_CTF_CONFIG), DEFAULT_CTF_CONFIG);
  assert.deepEqual([...CTF_MAP_IDS], ['pueblo_atomico', 'carguero']);
  for (const id of CTF_MAP_IDS) assert.ok(isScenarioMapId(id), `${id} es un escenario`);
});

test('lo que no es una opción toma el valor anterior', () => {
  const base = sanitizeCtfConfig({ capturesToWin: 5, mapId: 'carguero', returnSec: 30 });
  assert.equal(base.capturesToWin, 5);
  assert.equal(base.mapId, 'carguero');
  const next = sanitizeCtfConfig({ capturesToWin: 2, mapId: 'cocora', returnSec: '30', teamSize: 9, fillBots: 'sí', weapons: 'loot' }, base);
  assert.deepEqual(next, base);
  assert.deepEqual(sanitizeCtfConfig(null, base), base);
});

test('una bandera se alcanza de cerca y en el mismo piso; la base, desde algo más lejos', () => {
  const flag = { x: 10, y: 3, z: -4 };
  assert.ok(CTF_CAPTURE_RADIUS > CTF_PICKUP_RADIUS);
  assert.ok(ctfReaches({ x: 11, y: 3.2, z: -4.5 }, flag, CTF_PICKUP_RADIUS));
  assert.ok(!ctfReaches({ x: 10 + CTF_PICKUP_RADIUS + 0.1, y: 3, z: -4 }, flag, CTF_PICKUP_RADIUS));
  assert.ok(ctfReaches({ x: 10 + CTF_PICKUP_RADIUS + 0.1, y: 3, z: -4 }, flag, CTF_CAPTURE_RADIUS));
  assert.ok(!ctfReaches({ x: 10, y: 3 + CTF_REACH_HEIGHT + 0.1, z: -4 }, flag, CTF_PICKUP_RADIUS));
});

test('los avisos dicen si la noticia es buena o mala para tu escuadra', () => {
  const taken = { flag: 'B', action: 'taken', playerId: 'yo', playerName: 'Ana' };
  assert.deepEqual(ctfFlagBanner(taken, 'A', 'yo'), { text: '¡Tienes la bandera! Llévala a tu base', tone: 'good' });
  assert.deepEqual(ctfFlagBanner(taken, 'A', 'otro'), { text: 'Ana tiene la bandera rival', tone: 'good' });
  assert.deepEqual(ctfFlagBanner(taken, 'B', 'otro'), { text: '¡Ana se lleva tu bandera!', tone: 'bad' });
  assert.equal(ctfFlagBanner({ flag: 'A', action: 'returned' }, 'A', 'yo').tone, 'good');
  assert.equal(ctfFlagBanner({ flag: 'A', action: 'captured', playerName: 'Luis' }, 'A', 'yo').text, 'Luis capturó tu bandera');
  // Sin escuadra (mirando): sin tono y con el color de la bandera
  assert.deepEqual(ctfFlagBanner(taken, null, null), { text: 'Ana tiene la bandera Azul', tone: '' });
});

test('la marca de una bandera dice de quién es y qué le pasa', () => {
  assert.equal(ctfFlagLabel({ state: 'base' }, 'A', 'A'), 'Tu bandera');
  assert.equal(ctfFlagLabel({ state: 'dropped' }, 'B', 'A'), 'Bandera rival · caída');
  assert.equal(ctfFlagLabel({ state: 'carried', carrier: 'p2' }, 'A', 'A', { p2: { name: 'Leo' } }), 'Tu bandera · la lleva Leo');
  assert.equal(ctfFlagLabel({ state: 'base' }, 'B', null), 'Bandera Azul');
});
