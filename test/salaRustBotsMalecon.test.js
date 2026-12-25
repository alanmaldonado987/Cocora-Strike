// test/salaRustBotsMalecon.test.js
// La sala de Rust (rust/cocora-sala) contra la de Node con bots en el Gran Malecón: cada guion se graba en Node y se
// repite en Rust, que debe dar el mismo estado y los mismos avisos en cada tick. Los bots deciden solos, así que cada caso
// lleva una semilla en la que pasa lo que se quiere ver. Necesita el binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { botsAlAgua, botsConRio, botsEnElMalecon } from './helpers/botMaleconScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const mapId = 'malecon_rio';

/** Corre un guion en los dos servidores y devuelve lo que hicieron los bots y cuántos avisos hubo de cada tipo. */
async function play(script, { ticks, seed, navFrom, ...config }) {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks, seed, navFrom, script: script(seen, config) });
  return { seen, n };
}

for (const [seed, navFrom, malla] of [[3, undefined, 'sin malla'], [4, 1, 'con malla']]) {
  test(`botsEnElMalecon (${malla}): caen en tierra firme, se arman y pelean`, { skip }, async () => {
    const { seen, n } = await play(botsEnElMalecon, { ticks: 2000, seed, navFrom });
    assert.equal(seen.landed, 8);
    assert.ok(seen.spotted && seen.healed && seen.chased, 'los bots no pelearon');
    assert.equal(Boolean(seen.agents), navFrom !== undefined, 'la multitud de la malla');
    assert.ok(n[S2C.LOOT_PICKED] > 0);
  });
}

for (const [seed, navFrom, malla] of [[2, undefined, 'sin malla'], [2, 1, 'con malla']]) {
  test(`botsAlAgua (${malla}): se tiran por quien nada y salen trepando`, { skip }, async () => {
    const { seen } = await play(botsAlAgua, { ticks: 1800, seed, navFrom });
    assert.ok(seen.chasedSwimmer > 20, 'nadie se tiró');
    assert.ok(seen.soughtShore > 0 && seen.climbedOut > 0, 'nadie volvió a la orilla');
    assert.ok(seen.dryGoals > 0, 'ninguna meta cayó en el agua');
  });
}

test('botsConRio (sin malla): al volante, frenan ante el agua', { skip }, async () => {
  const { seen } = await play(botsConRio, { ticks: 2400, seed: 7, botDifficulty: 'hard' });
  assert.ok(seen.waterAhead > 0 && seen.waterBeside > 0, 'ningún carro vio el agua');
});

test('botsConRio (con malla): el que cae al agua nada a la orilla y trepa', { skip }, async () => {
  const { seen } = await play(botsConRio, { ticks: 2400, seed: 4, navFrom: 1, botDifficulty: 'hard' });
  assert.ok(seen.landedInWater > 0 && seen.climbedOut > 0, 'nadie salió del agua');
});
