// test/salaRustModosPartidas.test.js
// Partidas enteras de Equipos y de Carrera de armas con bots, y los cinco modos seguidos en la misma sala (lo demás, en
// salaRustEquipos*.test.js, salaRustCarrera.test.js, salaRustPractica.test.js y salaRustModosAzar.test.js).
// Necesita el mismo binario: `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_PHASE } from '../shared/config.js';
import { S2C } from '../shared/protocol.js';
import { igualEnRust, skip } from './helpers/salaRust.mjs';
import { carreraConBots } from './helpers/gunGameScripts.mjs';
import { azarModos } from './helpers/modosScripts.mjs';
import { equiposConBots } from './helpers/teamBotScripts.mjs';

const NAV_FROM = 60;

/** Una partida de Equipos con ocho bots, hasta que un bando gana dos rondas. */
const EQUIPOS = {
  cocora: { ticks: 6000, config: { preset: 'custom', teamSize: 5, planeDrop: true, zone: 'medium', weapons: 'loot', loot: true } },
  malecon_rio: { ticks: 6000, config: { preset: 'custom', teamSize: 5, zone: 'small', weapons: 'all', loot: true } },
  pueblo_atomico: { ticks: 5000, config: { preset: 'custom', teamSize: 5, weapons: 'all', friendlyFire: true } },
  carguero: { ticks: 5000, config: { preset: 'custom', teamSize: 5, weapons: 'assault_rifle', reviveSec: 3 } }
};

for (const [mapId, { ticks, config }] of Object.entries(EQUIPOS)) {
  test(`Equipos entera (${mapId}), con ocho bots`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks, navFrom: NAV_FROM, script: equiposConBots(seen, { roundsToWin: 2, roundTimeSec: 90, ...config }, 95) });
    assert.equal(seen.phase, GAME_PHASE.ENDED);
    assert.equal(avisos[S2C.GAME_OVER], 1);
    assert.ok(avisos[S2C.TEAM_ROUND_OVER] >= 2 && avisos[S2C.PLAYER_ELIMINATED] >= 8);
  });
}

for (const mapId of ['pueblo_atomico', 'carguero']) {
  test(`Carrera de armas entera (${mapId}), con bots`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 6300, navFrom: NAV_FROM, script: carreraConBots(seen, { players: 10, durationSec: 300 }, 96) });
    assert.equal(avisos[S2C.GAME_OVER], 1);
    assert.ok(avisos[S2C.GUN_GAME_LEVEL] >= 10);
  });
}

/** Dónde empieza cada semilla de `azarModos`. */
const MAPAS = ['cocora', 'malecon_rio', 'pueblo_atomico', 'carguero'];
for (const seed of [1, 2, 3, 4]) {
  test(`azarModos (${seed}): de un modo y un mapa a otro en la misma sala`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId: MAPAS[seed - 1], ticks: 2500, navFrom: NAV_FROM, script: azarModos(seen, seed) });
    assert.ok(seen.modes.size >= 4 && seen.maps.size >= 3, `${[...seen.modes]} en ${[...seen.maps]}`);
    assert.ok(avisos[S2C.GAME_STARTED] >= 8);
  });
}

test('azarModos (malecon_rio, semilla 106): un carro pedido mirando a −0 queda con rumbo 0', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId: 'malecon_rio', seed: 106, ticks: 60, navFrom: NAV_FROM, script: azarModos(seen, undefined, 106) });
  assert.ok(seen.modes.has('practice'));
});
