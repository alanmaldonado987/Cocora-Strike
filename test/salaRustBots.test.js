// test/salaRustBots.test.js
// Los bots a pie de la sala de Rust (rust/cocora-sala) deciden lo mismo que los de Node, tick a tick, en partidas de
// Resurgimiento grabadas. Necesita `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`; sin el binario, se salta.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIO_MAP_IDS } from '../shared/maps.js';
import { S2C } from '../shared/protocol.js';
import { RESURGENCE_WEAPON_MODES } from '../shared/resurgenceMode.js';
import { botsConExplosivos, botsConMalla, botsEnPelea, botsSinMalla, botsSinRival } from './helpers/botScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

/** El guion puso a algún bot a hacer cada una de esas cosas (`noteBots`, helpers/botScripts.mjs). */
const hicieron = (seen, ...cosas) => {
  for (const que of cosas) assert.ok(seen[que], `ningún bot pasó por «${que}»`);
};
const hubo = (avisos, ...eventos) => {
  for (const ev of eventos) assert.ok(avisos[ev] > 0, `ningún «${ev}»`);
};

for (const mapId of SCENARIO_MAP_IDS) {
  for (const weapons of ['assault_rifle', 'all']) {
    test(`bots sin malla (${mapId}, ${weapons}): entran, andan, recogen y pelean`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, ticks: 1600, script: botsSinMalla(seen, { weapons }) });
      assert.ok(seen.farthest > 10, `ningún bot anduvo: ${seen.farthest}`);
      hicieron(seen, 'whiskers', 'jumped', 'evaded', 'chased', 'spotted', 'cover', 'healed');
      hubo(avisos, S2C.GIFT_OPENED, S2C.LOOT_PICKED, S2C.CRATE_TAKEN, S2C.PLAYER_DAMAGED, S2C.RESURGENCE_RESPAWN);
      if (mapId === 'carguero') hubo(avisos, S2C.DOOR_STATE_CHANGED);
    });
  }

  // Semillas 3 y 7: en el Carguero, alguno se tranca y otro queda fuera de la malla
  for (const seed of [77, 3, 7]) {
    test(`bots con malla (${mapId}, semilla ${seed}): llega con la partida empezada y siguen la multitud`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, seed, ticks: 2400, navFrom: 60, script: botsConMalla(seen, { weapons: 'all', botDifficulty: 'hard' }) });
      assert.equal(seen.agents, 6, 'no todos los bots entraron a la multitud');
      hubo(avisos, S2C.RESURGENCE_RESPAWN); // quien muere sale de la multitud y vuelve a entrar
      if (mapId === 'carguero' && seed === 3) assert.ok(seen.crowd.blockedHint > 0, 'ningún bot se trancó');
      if (mapId === 'carguero' && seed === 7) {
        assert.ok(seen.crowd.offMesh > 0, 'ningún bot quedó fuera de la malla');
        hicieron(seen, 'routed');
      }
    });
  }

  for (const botDifficulty of ['easy', 'normal', 'hard']) {
    test(`bots en pelea (${mapId}, ${botDifficulty}): con dos personas que les disparan`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, ticks: 2400, navFrom: 60, script: botsEnPelea(seen, { botDifficulty }) });
      hicieron(seen, 'spotted', 'healed');
      if (botDifficulty === 'normal') hicieron(seen, 'cover', 'shielded');
      hubo(avisos, S2C.SHOT_FIRED, S2C.PLAYER_DAMAGED, S2C.PLAYER_ELIMINATED, S2C.RESURGENCE_RESPAWN);
    });
  }

  // Semilla 20: a un bot del Carguero le cae la pila encima; 23: usan la M2 y el Javelin; 16: lanzacohetes propio
  for (const [seed, weapons] of [[20, 'all'], [23, 'all'], [16, 'rocket_launcher']]) {
    test(`bots con explosivos (${mapId}, ${weapons}, semilla ${seed}): lanzan, esquivan y quedan aturdidos`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, seed, ticks: 2200, navFrom: 60, script: botsConExplosivos(seen, { weapons, botDifficulty: 'normal' }) });
      hubo(avisos, S2C.EXPLOSION, S2C.PLAYER_DAMAGED);
      if (mapId === 'carguero' && seed === 20) hicieron(seen, 'pileFell', 'stunned');
      if (weapons === 'rocket_launcher') assert.ok(seen.guns.has('fists'), 'ningún bot se quedó sin cohetes');
      if (mapId === 'carguero' && seed === 23) assert.ok(seen.guns.has('hmg_m2') && seen.guns.has('javelin'), [...seen.guns].join());
    });
  }

  test(`bots sin rival (${mapId}): mientras el otro reaparece, el que queda no tiene a quién buscar`, { skip }, async () => {
    const seen = {};
    const botDifficulty = mapId === 'carguero' ? 'hard' : 'normal';
    await igualEnRust({ mapId, seed: 3, ticks: 1600, navFrom: 60, script: botsSinRival(seen, { weapons: 'all', botDifficulty }) });
    assert.ok(seen.alone > 100, `ticks sin rival: ${seen.alone}`);
  });
}

// Semilla 3, con pistola: uno no alcanza a su rival, desiste, y a los 25 s vuelve a buscarlo; otro no encuentra dónde cubrirse
test('bots que desisten (carguero): lo que no alcanzan lo dejan un rato', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId: 'carguero', seed: 3, ticks: 2900, navFrom: 60, script: botsConMalla(seen, { weapons: 'pistol' }) });
  hicieron(seen, 'gaveUp', 'chasedAgain');
});

/** Las armas de los modos «Solo una arma»: cada una hace pelear a los bots a su distancia. */
const ARMAS = RESURGENCE_WEAPON_MODES.filter((id) => id !== 'all');
for (const [i, weapons] of ARMAS.entries()) {
  const mapId = SCENARIO_MAP_IDS[i % SCENARIO_MAP_IDS.length];
  test(`bots con una sola arma (${weapons}, ${mapId})`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 700, navFrom: 60, script: botsEnPelea(seen, { weapons, botDifficulty: 'hard' }) });
    assert.ok(seen.guns.has(weapons), `ningún bot llevó «${weapons}»: ${[...seen.guns].join()}`);
    hubo(avisos, S2C.SHOT_FIRED);
  });
}
