// test/salaRustBotsVallePartidas.test.js
// Partidas enteras con bots en el Valle del Cocora para la sala de Rust (lo que hace cada bot, en
// salaRustBotsValle.test.js; al azar, en salaRustBotsValleAzar.test.js). Necesita el mismo binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { valleConBots, valleSinPersonas } from './helpers/botValleScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const mapId = 'cocora';
/** La malla llega a los 3 s de empezar, como en vivo. */
const navFrom = 60;

for (const [botDifficulty, seed, ticks] of [['easy', 77, 4500], ['normal', 78, 4400], ['hard', 77, 1500]]) {
  test(`valleConBots (${botDifficulty}): dos personas y ocho bots, del avión hasta que gana uno`, { skip }, async () => {
    const seen = {};
    const n = await igualEnRust({ mapId, ticks, seed, navFrom, script: valleConBots(seen, { botDifficulty }) });
    assert.ok(n[S2C.GAME_OVER] > 0, 'la partida no terminó');
    assert.equal(seen.jumps.length, 8);
    assert.ok(seen.agents >= 4, `bots en la multitud: ${seen.agents}`);
    assert.ok(seen.botOnBot, 'los bots no se atacaron entre ellos');
    assert.ok(seen.trips.sube > 0, 'ninguno condujo');
  });
}

test('valleSinPersonas: caen las dos personas, gana un bot y la sala vuelve sola', { skip }, async () => {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks: 4000, seed: 79, navFrom, script: valleSinPersonas(seen) });
  assert.ok(n[S2C.GAME_OVER] > 0, 'la partida no terminó');
  assert.ok(n[S2C.RETURNED_TO_LOBBY] > 0, 'la sala no volvió');
  assert.ok(seen.trips.llega > 0, 'ninguno llegó a su destino en un vehículo');
});
