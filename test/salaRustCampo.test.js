// test/salaRustCampo.test.js
// El campo de pruebas en la sala de Rust, igual al de Node en cada tick (test/helpers/campoScripts.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { GAME_PHASE } from '../shared/config.js';
import { TEST_FIELD_COMMANDS } from '../shared/testField.js';
import { TEST_FIELD_ZONES } from '../shared/map/flatMap.js';
import { igualEnRust, skip } from './helpers/salaRust.mjs';
import { azarCampo, botsDelCampo, comandos, reaparecer, tormentaYSalida } from './helpers/campoScripts.mjs';

const mapId = 'cocora';

test('comandos: los 16, bien y mal usados, con los mismos textos', { skip }, async () => {
  const seen = {};
  const texts = [];
  const avisos = await igualEnRust({
    mapId,
    ticks: 900,
    script: comandos(seen),
    onEmit: (_tick, _to, ev, data) => ev === S2C.TEST_FIELD_REPLY && texts.push(data)
  });
  assert.equal(seen.done, true);
  assert.equal(seen.withTwo, GAME_PHASE.LOBBY, 'con dos personas no se abre');
  assert.deepEqual(seen.start, [null, 0, 0, 12, 28, 0]);
  assert.deepEqual([seen.maxBots, seen.noBots, seen.animals], [16, 0, 4]);
  assert.ok(seen.vehicles > 24 && seen.loot > 30, `${seen.vehicles} vehículos, ${seen.loot} objetos`);
  assert.deepEqual(seen.hp, [100, 100]);
  assert.deepEqual(seen.given, [100, 150, 1, 1]);
  assert.deepEqual([seen.god, seen.unhurt, seen.onFoot], [true, true, true]);
  assert.deepEqual(seen.rode, [true, true, true]);
  assert.deepEqual(seen.cleared, [0, 0, 0, 0]);
  assert.deepEqual(seen.again, [12, 0, 'animal_1', 28, 0, true, 'entrada']);
  assert.equal(seen.notWithTwo, true);
  // Cada comando que se puede usar mal dijo por qué
  const bad = new Set(texts.filter((r) => !r.ok).map((r) => r.text));
  assert.equal(bad.size, 14, `${bad.size} respuestas de mal uso distintas`);
  assert.ok(texts.filter((r) => r.ok).length > 120);
  assert.equal(TEST_FIELD_COMMANDS.length, 16);
  assert.ok(![...bad].some((t) => t.startsWith('Error en')), 'un comando se cayó');
  assert.equal(avisos[S2C.TEST_FIELD_CLEARED] >= 4, true);
  assert.equal(avisos[S2C.GAME_STARTED], 2);
});

test('reaparecer: en el ascensor del piso donde cayó, y los bots caídos se retiran', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 3200, navFrom: 1500, script: reaparecer(seen) });
  assert.equal(seen.done, true);
  assert.deepEqual(seen.floors, Object.fromEntries(Object.keys(TEST_FIELD_ZONES).map((k) => [k, true])));
  assert.deepEqual([seen.outside, seen.rode, seen.waits, seen.back], ['entrada', true, true, true]);
  assert.deepEqual([seen.still, seen.kills, seen.crates, seen.removed], [true, 3, 0, 0]);
  assert.equal(seen.phase, GAME_PHASE.PLAYING, 'no se acaba al caer');
  assert.deepEqual([seen.joined, seen.newHost], [true, 'h2']);
  assert.ok(avisos[S2C.TEST_FIELD_RESPAWN] >= 12);
});

test('tormentaYSalida: la tormenta, rehacer el campo y volver a una partida normal', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId, ticks: 3400, script: tormentaYSalida(seen) });
  assert.equal(seen.done, true);
  assert.deepEqual([seen.caught, seen.returned, seen.quiet, seen.god], [true, true, true, true]);
  assert.deepEqual(seen.inherited, [GAME_PHASE.PLAYING, 'h2']);
  assert.deepEqual(seen.lobby, [GAME_PHASE.LOBBY, false, false, 0, mapId]);
  assert.deepEqual(seen.next, [false, false, null, true, 2]);
});

test('botsDelCampo: pelean con la malla del mapa plano', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 1500, navFrom: 40, script: botsDelCampo(seen) });
  assert.equal(seen.done, true);
  assert.ok(avisos[S2C.PLAYER_DAMAGED] > 50, `${avisos[S2C.PLAYER_DAMAGED]} golpes`);
});

for (const [seed, navFrom] of [[1, undefined], [2, 60], [3, 60]]) {
  test(`azarCampo (semilla ${seed}): de todo a la vez`, { skip }, async () => {
    const seen = {};
    await igualEnRust({ mapId, seed: 100 + seed, ticks: 1500, navFrom, script: azarCampo(seen, seed) });
    assert.ok(seen.typed > 30 && seen.sent.size > 35, `${seen.typed} comandos y ${seen.sent.size} mensajes`);
  });
}
