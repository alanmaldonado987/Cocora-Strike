// test/salaRustVallePartidas.test.js
// Partidas enteras y al azar en el Valle del Cocora para la sala de Rust (cada regla, en salaRustValle.test.js y, con
// gente en los vehículos, en salaRustVehiculos.test.js).
// Necesita el mismo binario: `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { C2S, S2C } from '../shared/protocol.js';
import { igualEnRust, skip } from './helpers/salaRust.mjs';
import { azarValle, valleCompleta } from './helpers/valleScripts.mjs';

const mapId = 'cocora';

test('valleCompleta: desde el avión hasta que queda una persona, y otra partida enseguida en el Carguero', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 5000, script: valleCompleta(seen) });
  assert.deepEqual([seen.first, seen.second], ['cocora', 'carguero']);
  assert.equal(avisos[S2C.GAME_STARTED], 2);
  assert.ok(avisos[S2C.GAME_OVER] >= 1);
  assert.equal(avisos['puesto 2 de 4'], 2);
  assert.ok(avisos[S2C.CRATE_TAKEN] > 0, 'nadie saqueó la caja de una baja');
});

// Cinco pruebas de dos semillas, para poder correrlas a la vez (--test-name-pattern)
for (const [a, b] of [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]) {
  test(`azarValle (semillas ${a} y ${b}): mensajes válidos y a destiempo, en el avión, en el aire y en tierra`, { skip }, async () => {
    const seen = {};
    for (const seed of [a, b]) await igualEnRust({ mapId, seed, ticks: 1200, script: azarValle(seen, seed) });
    for (const ev of [C2S.PLAYER_JUMP, C2S.DRONE_USE, C2S.DRONE_INPUT, C2S.DRONE_FIRE, C2S.VEHICLE_ENTER, C2S.VEHICLE_EXIT, C2S.VEHICLE_SEAT, C2S.VEHICLE_FLIP]) assert.ok(seen.sent.has(ev), `nadie mandó «${ev}»`);
  });
}
