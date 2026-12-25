// test/salaRustRoyalePartidas.test.js
// Partidas de Battle Royale con bots, alternadas con Resurgimiento y al azar, para la sala de Rust (cada regla del modo,
// en salaRustRoyale.test.js). Necesita el mismo binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIO_MAP_IDS } from '../shared/maps.js';
import { C2S, S2C } from '../shared/protocol.js';
import { azarRoyale, intercalada, royaleConBots, royaleSinPersonas } from './helpers/royaleScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const SEMILLAS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

for (const mapId of SCENARIO_MAP_IDS) {
  // Con la semilla 1 y bots fáciles la partida llega al cierre de la zona en los dos mapas, y a alguno lo deja por fuera
  for (const [botDifficulty, seed] of [['easy', 1], ['normal', 2], ['hard', 1]]) {
    test(`royaleConBots (${mapId}, ${botDifficulty}): ocho bots contra todos`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, seed, ticks: 2400, navFrom: 60, script: royaleConBots(seen, { botDifficulty }) });
      assert.ok(avisos[S2C.PLAYER_ELIMINATED] > 0, 'ninguna baja');
      assert.ok(seen.guns.size > 2, `armas de los bots: ${[...seen.guns].join()}`);
      if (botDifficulty === 'hard') assert.ok(seen.botOnBot, 'ningún bot eliminó a otro');
      if (botDifficulty === 'easy') assert.ok(seen.outside > 100, `ticks de un bot fuera de la zona segura: ${seen.outside}`);
    });
  }

  test(`royaleSinPersonas (${mapId}): sin personas en pie, la partida termina con los bots, y la sala vuelve sola`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, seed: 8, ticks: 700, navFrom: 60, script: royaleSinPersonas(seen) });
    assert.equal(avisos[S2C.GAME_OVER], 1);
    assert.ok(seen.botsLeft >= 2, `bots en pie: ${seen.botsLeft}`);
    assert.equal(avisos[S2C.RETURNED_TO_LOBBY], 1);
  });

  test(`intercalada (${mapId}): Resurgimiento, Battle Royale y Resurgimiento, sin que quede nada del anterior`, { skip }, async () => {
    const seen = {};
    await igualEnRust({ mapId, seed: 7, ticks: 2400, navFrom: 60, script: intercalada(seen) });
    const other = SCENARIO_MAP_IDS.find((id) => id !== mapId);
    assert.deepEqual(seen.modes, [`resurgence ${mapId}`, `royale ${other}`, `resurgence ${mapId}`]);
    assert.ok(seen.inTheAir, 'el Battle Royale terminó sin drones en el aire');
  });

  test(`azar (${mapId}): mensajes de todo tipo, válidos y a destiempo, con bots y sin ellos`, { skip }, async () => {
    const seen = {};
    const total = {};
    for (const [i, seed] of SEMILLAS.entries()) {
      const avisos = await igualEnRust({ mapId, ticks: 1200, ...(i % 2 && { navFrom: 60 }), script: azarRoyale(seen, seed, (i % 3) * 3) });
      for (const [k, n] of Object.entries(avisos)) total[k] = (total[k] ?? 0) + n;
    }
    for (const ev of [C2S.DRONE_USE, C2S.DRONE_INPUT, C2S.DRONE_FIRE]) assert.ok(seen.sent.has(ev), `nadie mandó «${ev}»`);
    for (const ev of [S2C.PLAYER_DAMAGED, S2C.PLAYER_ELIMINATED, S2C.GAME_OVER, S2C.RETURNED_TO_LOBBY, S2C.DRONE_DESTROYED]) assert.ok(total[ev] > 0, `no hubo «${ev}»`);
  });
}
