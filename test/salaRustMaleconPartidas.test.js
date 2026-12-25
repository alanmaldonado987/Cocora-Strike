// test/salaRustMaleconPartidas.test.js
// Partidas enteras y al azar en el Gran Malecón, con bots, para la sala de Rust (cada regla, en salaRustMalecon.test.js; lo
// que hace cada bot, en salaRustBotsMalecon.test.js). Necesita el mismo binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { C2S, S2C } from '../shared/protocol.js';
import { azarConBots, maleconEntero } from './helpers/botMaleconScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const mapId = 'malecon_rio';
/** La malla llega a los 3 s de empezar, como en vivo. */
const navFrom = 60;
const NIVELES = ['easy', 'normal', 'hard'];

for (const [botDifficulty, seed] of [['easy', 6], ['normal', 4], ['hard', 2]]) {
  test(`maleconEntero (${botDifficulty}): dos personas y ocho bots, del avión hasta que gana uno`, { skip }, async () => {
    const seen = {};
    const n = await igualEnRust({ mapId, ticks: 4600, seed, navFrom, script: maleconEntero(seen, { botDifficulty }) });
    assert.ok(n[S2C.GAME_OVER] > 0, 'la partida no terminó');
    assert.ok(seen.landed >= 7 && seen.agents >= 4, `cayeron ${seen.landed} y hubo ${seen.agents} en la multitud`);
    assert.ok(seen.botOnBot, 'los bots no se atacaron entre ellos');
  });
}

test('maleconEntero: al terminar, otra partida ahí mismo con el puente, la fruta y las atracciones como nuevos', { skip }, async () => {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks: 5600, seed: 2, script: maleconEntero(seen, { again: true }) });
  assert.ok(n[S2C.GAME_OVER] > 0 && n[S2C.RETURNED_TO_LOBBY] > 0, 'la primera no terminó o nadie volvió a la sala');
  assert.equal(n[S2C.GAME_STARTED], 2);
  assert.ok(seen.landed > 10, 'en la segunda, los bots no llegaron a tierra');
});

// Cinco pruebas de dos semillas, para poder correrlas a la vez (--test-name-pattern)
for (const [a, b] of [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]) {
  test(`azarConBots (semillas ${a} y ${b}): mensajes válidos y a destiempo entre ocho bots`, { skip }, async () => {
    const seen = {};
    // Cada revancha arma otra malla (varios segundos): solo la lleva la primera semilla
    for (const seed of [a, b]) await igualEnRust({ mapId, seed, ticks: 1200, navFrom: seed === a ? navFrom : undefined, script: azarConBots(seen, seed, NIVELES[seed % 3]) });
    assert.ok(seen.landed >= 8, 'los bots no llegaron a tierra');
    for (const ev of [C2S.PLAYER_INTERACT_ATTRACTION, C2S.PICK_FRUIT, C2S.VEHICLE_ENTER]) assert.ok(seen.sent.has(ev), `nadie mandó «${ev}»`);
  });
}
