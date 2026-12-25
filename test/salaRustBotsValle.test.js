// test/salaRustBotsValle.test.js
// La sala de Rust (rust/cocora-sala) contra la de Node con bots en el Valle del Cocora: cada guion se graba en Node y se
// repite en Rust, que debe dar el mismo estado y los mismos avisos en cada tick. Los bots deciden solos, así que cada caso
// lleva una semilla en la que pasa lo que se quiere ver. Las partidas enteras, en salaRustBotsVallePartidas.test.js.
// Necesita el binario: `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { botsContraVehiculos, botsEnElRio, botsEnElValle, botsSaltan } from './helpers/botValleScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const mapId = 'cocora';

/** Corre un guion en los dos servidores y devuelve lo que hicieron los bots y cuántos avisos hubo de cada tipo. */
async function play(script, { ticks, seed, navFrom, ...config }) {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks, seed, navFrom, script: script(seen, config) });
  return { seen, n };
}

test('botsSaltan: cada bot salta a su hora, planea y cae en tierra firme', { skip }, async () => {
  const { seen } = await play(botsSaltan, { ticks: 1000 });
  assert.equal(new Set(seen.jumps).size, 8, `saltaron en los ticks ${seen.jumps}`);
  assert.equal(seen.landed, 8);
  assert.equal(seen.landedInWater, undefined);
});

for (const { botDifficulty, navFrom, seed, malla } of [
  { botDifficulty: 'easy', seed: 85, malla: 'sin malla' },
  { botDifficulty: 'normal', seed: 94, navFrom: 1, malla: 'con malla' },
  { botDifficulty: 'hard', seed: 83, navFrom: 600, malla: 'con la malla a mitad de partida' }
]) {
  test(`botsEnElValle (${botDifficulty}, ${malla}): se arman, pelean con dos personas y huyen de la zona`, { skip }, async () => {
    const { seen, n } = await play(botsEnElValle, { ticks: 2000, seed, navFrom, botDifficulty });
    assert.ok(seen.spotted && seen.healed && seen.chased, 'los bots no pelearon');
    assert.ok(seen.farthest > 100, `el que más caminó hizo ${seen.farthest} m`);
    assert.equal(Boolean(seen.agents), navFrom !== undefined, 'la multitud de la malla');
    for (const ev of [S2C.LOOT_PICKED, S2C.DOOR_STATE_CHANGED, S2C.PLAYER_ELIMINATED]) assert.ok(n[ev] > 0, `no hubo «${ev}»`);
  });
}

for (const [seed, navFrom, malla] of [[87, undefined, 'sin malla'], [90, 1, 'con malla']]) {
  test(`botsEnElRio (${malla}): con los dos puentes caídos, cruzan a nado`, { skip }, async () => {
    const { seen } = await play(botsEnElRio, { ticks: 2500, seed, navFrom, botDifficulty: 'easy' });
    assert.equal(seen.brokenBridges, 2, 'los puentes no cayeron');
    assert.ok(seen.crossed > 0 && seen.swam > 200, `cruzaron ${seen.crossed} veces y nadaron ${seen.swam} ticks`);
    assert.ok(seen.swamWithEnemy > 0, 'nadie nadó con un enemigo a la vista');
  });
}

test('botsContraVehiculos: les disparan a quien baja en paracaídas, a la moto y al Hummer', { skip }, async () => {
  const { seen, n } = await play(botsContraVehiculos, { ticks: 1500, seed: 83, botDifficulty: 'hard' });
  for (const what of ['skydiving', 'parachuting', 'moto', 'hummer']) assert.ok(seen.aimedAt.has(what), `nadie le apuntó a: ${what}`);
  assert.ok(n[S2C.PLAYER_ELIMINATED] > 0);
});

test('botsConducen: toman un vehículo, llegan y se bajan; otro no lo alcanza y otro se atasca', { skip }, async () => {
  const { seen } = await play(botsSaltan, { ticks: 2400, seed: 236, botDifficulty: 'hard' });
  assert.deepEqual([...seen.drove].sort(), ['hummer', 'moto']);
  for (const what of ['llega', 'no lo alcanza', 'retrocede']) assert.ok(seen.trips[what] > 0, `ninguno: ${what}`);
});

test('botsConducen: el que no avanza en seis segundos se baja', { skip }, async () => {
  const { seen } = await play(botsSaltan, { ticks: 2400, seed: 218, botDifficulty: 'hard' });
  assert.ok(seen.trips['no avanza'] > 0 && seen.trips['se baja antes'] > 0);
});

for (const [botDifficulty, seed] of [['hard', 209], ['hard', 402], ['normal', 300]]) {
  test(`botsAtropellan (${botDifficulty}, ${seed}): uno embiste al que ve a pie y otro se baja a pelear`, { skip }, async () => {
    const { seen, n } = await play(botsSaltan, { ticks: 2400, seed, botDifficulty });
    assert.ok(seen.trips.embiste > 0, 'nadie embistió');
    assert.ok(n['daño: vehicle'] > 0 || seen.trips['se baja antes'] > 0);
  });
}
