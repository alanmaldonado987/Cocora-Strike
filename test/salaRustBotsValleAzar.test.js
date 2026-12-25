// test/salaRustBotsValleAzar.test.js
// Partidas al azar con bots en el Valle del Cocora para la sala de Rust: mensajes válidos y a destiempo, en 10 semillas.
// Van aparte de salaRustBotsVallePartidas.test.js para que corran a la vez. Necesita el mismo binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { azarConBots } from './helpers/botValleScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const mapId = 'cocora';
/** La malla llega a los 3 s de empezar, como en vivo. */
const navFrom = 60;
const NIVELES = ['easy', 'normal', 'hard'];

for (const [a, b] of [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]) {
  test(`azarConBots (semillas ${a} y ${b}): mensajes válidos y a destiempo entre ocho bots`, { skip }, async () => {
    const seen = {};
    // Cada revancha arma otra malla (varios segundos): solo la lleva la primera semilla
    for (const seed of [a, b]) await igualEnRust({ mapId, seed, ticks: 1200, navFrom: seed === a ? navFrom : undefined, script: azarConBots(seen, seed, NIVELES[seed % 3]) });
    assert.ok(seen.jumps.length >= 8 && seen.landed >= 8, 'los bots no llegaron a tierra');
    assert.ok(seen.aimedAt.size > 1, 'los bots no pelearon con las personas');
  });
}
