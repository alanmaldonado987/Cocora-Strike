// test/salaRustPractica.test.js
// La Práctica en la sala de Rust, igual a la de Node en cada tick (test/helpers/practiceScripts.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { GAME_PHASE } from '../shared/config.js';
import { igualEnRust, skip } from './helpers/salaRust.mjs';
import { azarPractica, practica, practicaSeguida } from './helpers/practiceScripts.mjs';

/** Por mapa: los ticks de cada guion, cuántos muñecos caben y cuánto falta para que la zona se mueva. */
const MAPAS = {
  cocora: { ticks: 2900, again: 1500, dummies: 28, zone: 28, edge: 296 },
  malecon_rio: { ticks: 3150, again: 1800, dummies: 28, zone: 45, edge: 696 },
  pueblo_atomico: { ticks: 1250, again: 150, dummies: 15, zone: 60, edge: 296 },
  carguero: { ticks: 1500, again: 150, dummies: 17, zone: 60, edge: 296 }
};

for (const [mapId, m] of Object.entries(MAPAS)) {
  const plane = m.dummies === 28;
  for (const people of [['h1'], ['h1', 'h2']]) {
    test(`practica (${mapId}, ${people.length}): muñecos, munición y curas sin fin, y la consola`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, ticks: m.ticks, script: practica(seen, people) });
      assert.equal(seen.done, true);
      assert.equal(seen.plane, plane);
      assert.deepEqual([seen.dummies, seen.sameDummies, seen.dummiesUp, seen.leftInLobby], [m.dummies, true, true, 0]);
      assert.deepEqual([seen.edge, seen.zone, seen.still], [m.edge, m.zone, m.zone]);
      assert.deepEqual(seen.reserves, [999, 999, 999, 99, 99]);
      assert.deepEqual([seen.healed, seen.kept], [[true, true], true]);
      assert.equal(seen.night, true, 'la hora la cambia cualquiera');
      // En el Carguero, desde ese sitio los contenedores tapan casi todos
      assert.ok(avisos[S2C.PLAYER_DAMAGED] >= 4, 'ningún tiro le dio a un muñeco');
      assert.equal(seen.phase, GAME_PHASE.ENDED);
      assert.deepEqual(seen.next, { practice: false, bots: people.length === 1 ? 1 : 0, ammo: 24 });
      if (plane) {
        assert.deepEqual([seen.oddType, seen.rode, seen.cars], [0, true, 10]);
        assert.equal(seen.airdrops, 2);
      }
      if (people.length === 2) {
        assert.deepEqual([seen.planted, seen.goesOn], [20, true]);
        if (plane) assert.equal(seen.oldest, true, 'se llevaron un vehículo con gente');
      }
    });
  }

  test(`practicaSeguida (${mapId}): se van de a uno y vuelven a empezar`, { skip }, async () => {
    const seen = {};
    await igualEnRust({ mapId, ticks: m.again, script: practicaSeguida(seen) });
    assert.deepEqual([seen.first, seen.goesOn, seen.inLobby, seen.second], [m.dummies, true, 0, true]);
    assert.equal(seen.lost, 3, 'la lista de la consola sigue de una partida a la otra');
  });

  test(`azarPractica (${mapId}): de todo, y la consola`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 1200, script: azarPractica(seen, 3) });
    assert.ok(seen.typed > 50 && seen.sent.size > 35);
    assert.ok(avisos[S2C.GAME_STARTED] >= 1);
  });
}

// Semillas que daban distinto en Rust: el Malecón no tiene pendientes, así que un carro cabe junto a una bajada al río
for (const [seed, ticks] of [[111, 300], [113, 1500]]) {
  test(`azarPractica (malecon_rio, semilla ${seed}): los carros de la consola caben donde en Node`, { skip }, async () => {
    const seen = {};
    await igualEnRust({ mapId: 'malecon_rio', seed, ticks, navFrom: 60, script: azarPractica(seen, seed) });
    assert.ok(seen.sent.size > 5);
  });
}
