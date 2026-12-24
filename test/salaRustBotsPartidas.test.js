// test/salaRustBotsPartidas.test.js
// Partidas largas con bots de relleno para la sala de Rust: una completa con su revancha en el otro mapa y partidas al
// azar (lo que hace cada bot, en salaRustBots.test.js). Necesita el mismo binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIO_MAP_IDS } from '../shared/maps.js';
import { S2C } from '../shared/protocol.js';
import { conBots } from './helpers/botScripts.mjs';
import { azar, completa } from './helpers/resurgenceScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const SEMILLAS = [61, 62, 63, 64, 65, 66, 67, 68, 69, 70];
const NIVELES = ['easy', 'normal', 'hard'];

for (const mapId of SCENARIO_MAP_IDS) {
  test(`completa con bots (${mapId}): final, vuelta a la sala y otra partida en el otro mapa, con otra malla`, { skip }, async () => {
    const seen = {};
    const bots = {};
    const script = conBots(bots, completa(seen, 51, { fillBots: true, teamSize: 4, botDifficulty: 'hard' }));
    const avisos = await igualEnRust({ mapId, ticks: 7600, navFrom: 60, script });
    assert.equal(avisos[S2C.GAME_OVER], 3, 'dos finales y el que se le repite a quien vuelve');
    assert.equal(seen.second, SCENARIO_MAP_IDS.find((id) => id !== mapId));
    assert.ok(seen.empty, 'la sala no quedó vacía');
    assert.ok(bots.agents >= 3, `bots en la multitud: ${bots.agents}`);
    assert.ok(bots.farthest > 10 && bots.spotted, 'los bots no jugaron');
  });

  test(`azar con bots (${mapId}): mensajes de todo tipo, válidos y a destiempo`, { skip }, async () => {
    const bots = {};
    const total = {};
    for (const [i, seed] of SEMILLAS.entries()) {
      const script = conBots(bots, azar({}, seed, { fillBots: true, teamSize: 3 + (i % 2), botDifficulty: NIVELES[i % 3] }));
      const avisos = await igualEnRust({ mapId, ticks: 1200, navFrom: 60, script });
      for (const [k, n] of Object.entries(avisos)) total[k] = (total[k] ?? 0) + n;
    }
    assert.ok(bots.agents >= 2, `bots en la multitud: ${bots.agents}`);
    for (const ev of [S2C.PLAYER_DAMAGED, S2C.EXPLOSION, S2C.RESURGENCE_RESPAWN, S2C.RETURNED_TO_LOBBY]) assert.ok(total[ev] > 0, `no hubo «${ev}»`);
  });
}
