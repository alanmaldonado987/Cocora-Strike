// test/salaRustCarrera.test.js
// La Carrera de armas en la sala de Rust, igual a la de Node en cada tick (test/helpers/gunGameScripts.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { GAME_PHASE } from '../shared/config.js';
import { igualEnRust, skip } from './helpers/salaRust.mjs';
import { startResurgence } from './helpers/resurgenceScripts.mjs';
import { balaHuerfana, carreraCompleta, carreraConBots, carreraHastaElMachete, carreraSinRivales } from './helpers/gunGameScripts.mjs';

const MAPAS = ['pueblo_atomico', 'carguero'];

for (const mapId of MAPAS) {
  test(`carreraCompleta (${mapId}): hasta la baja con el machete, y otra partida en el otro escenario`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 5500, script: carreraCompleta(seen) });
    assert.equal(seen.last, true, 'nadie llegó al machete');
    assert.equal(seen.climbedDead, true, 'nadie cayó después de subir');
    assert.deepEqual(seen.result, ['h1', 'knife']);
    assert.equal(seen.phase, GAME_PHASE.ENDED);
    assert.equal(seen.second.people, 8);
    assert.ok(avisos[S2C.GUN_GAME_LEVEL] >= 16 && avisos[S2C.RESURGENCE_RESPAWN] >= 16);
    assert.equal(avisos[S2C.WEAPON_DROPPED], undefined, 'alguien soltó el arma de su nivel');
  });

  test(`carreraConBots (${mapId}): ocho hasta el final`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 6200, navFrom: 60, script: carreraConBots(seen) });
    assert.equal(seen.phase, GAME_PHASE.ENDED);
    assert.ok(seen.top >= 5, `solo se subió hasta el nivel ${seen.top}`);
    assert.ok(avisos[S2C.GAME_OVER] === 1);
  });

  test(`carreraHastaElMachete (${mapId}): la baja que gana cae en el último tick, o quien la hizo se va`, { skip }, async () => {
    const campana = {};
    await igualEnRust({ mapId, ticks: 6300, script: carreraHastaElMachete(campana, 'campana') });
    assert.deepEqual([campana.left, campana.reason], [50, 'knife']);
    const seVa = {};
    await igualEnRust({ mapId, ticks: 4000, script: carreraHastaElMachete(seVa, 'se va') });
    assert.equal(seVa.reason, 'time');
  });

  test(`balaHuerfana (${mapId}): la baja de quien ya salió no es de nadie`, { skip }, async () => {
    const seen = {};
    await igualEnRust({ mapId, ticks: 1500, script: balaHuerfana(seen) });
    assert.equal(seen.fell, true);
  });
}

test('carreraSinRivales (pueblo_atomico): entra un bot, y al irse la única persona se acaba', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId: 'pueblo_atomico', ticks: 500, script: carreraSinRivales(seen) });
  assert.equal(seen.rivals, 1);
  assert.equal(seen.phase, GAME_PHASE.LOBBY);
});

test('balaHuerfana en Resurgimiento (carguero): la baja de quien ya salió no suma a su bando', { skip }, async () => {
  const seen = {};
  const start = (ctx) => startResurgence(ctx, { weapons: 'assault_rifle' });
  await igualEnRust({ mapId: 'carguero', ticks: 1000, script: balaHuerfana(seen, start) });
  assert.equal(seen.fell, true);
});
