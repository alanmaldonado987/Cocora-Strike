// test/salaRustEquipos.test.js
// La sala del modo Equipos en Rust (rust/cocora-sala) contra la de Node, en los dos escenarios pequeños: cada guion se
// graba en Node y se repite en Rust, que debe dar el mismo estado y los mismos avisos en cada tick. Necesita el binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIO_MAP_IDS } from '../shared/maps.js';
import { S2C } from '../shared/protocol.js';
import { equiposAbatidos, equiposPelea, equiposRescate, equiposRonda, equiposZona } from './helpers/teamScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

/** Lo que cambia de una partida a otra en `equiposPelea`: armas, fuego aliado, vida y botín. */
const VARIANTES = [
  { weapons: 'loot', friendlyFire: true, startHp: 150 },
  { weapons: 'all', friendlyFire: true },
  { weapons: 'sawed_off', startHp: 200, loot: false },
  { weapons: 'fists', wildlife: true }
];

for (const mapId of SCENARIO_MAP_IDS) {
  test(`equiposRonda (${mapId}): un empate, una ronda por tiempo y las demás por bajas`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 4500, script: equiposRonda(seen) });
    assert.ok(avisos['ronda: time, gana null'] >= 1, 'ninguna ronda empató');
    assert.ok(avisos['ronda: time, gana A'] >= 1, 'ninguna ronda se ganó por tiempo');
    assert.ok((avisos['ronda: elimination, gana A'] ?? 0) + (avisos['ronda: elimination, gana B'] ?? 0) >= 1, 'ninguna ronda acabó por bajas');
    assert.equal(avisos[S2C.GAME_STARTED], avisos[S2C.TEAM_ROUND_OVER], 'cada ronda se anuncia como una partida');
    assert.equal(avisos[S2C.GAME_OVER], 1);
    assert.equal(seen.phase, 'ended');
  });

  test(`equiposZona (${mapId}): la zona se cierra del todo y mata a quien se sale`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 1500, script: equiposZona(seen) });
    assert.deepEqual([...seen.states].sort(), ['closed', 'shrinking', 'waiting']);
    assert.ok(avisos['daño: storm'] >= 10);
    assert.ok(avisos['zona cerrándose'] === undefined, 'en Equipos el centro no se corre');
    assert.equal(avisos['ronda: elimination, gana A'], 1);
  });

  test(`equiposAbatidos (${mapId}): caer, arrastrarse, que lo levanten, que lo rematen y desangrarse`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 6000, script: equiposAbatidos(seen) });
    assert.ok(seen.crawled > 0.5, 'nadie se arrastró');
    assert.ok(seen.bothDown, 'quien reanimaba no cayó con el otro tendido');
    assert.equal(seen.revived, 40);
    assert.ok(seen.shift > 0.3, 'el cuerpo no se acercó al caído');
    assert.ok(seen.finished && seen.bled && seen.aloneDown);
    assert.deepEqual(seen.roundTwo, { A: 1, B: 1 }, 'la ronda de la última en pie dio un punto y solo uno');
    assert.deepEqual(seen.fresh, [false, 100, false], 'la tendida empieza sana la ronda que sigue');
    assert.ok(avisos['reanimar: false'] >= 4, 'faltó un motivo de los que cortan la reanimación');
  });

  for (const seed of [75, 76]) {
    test(`equiposRescate (${mapId}, ${seed}): una partida al azar en la que se reaniman`, { skip }, async () => {
      const avisos = await igualEnRust({ mapId, ticks: 3000, seed, script: equiposRescate({}, {}, seed) });
      assert.ok(avisos[S2C.TEAM_DOWNED] >= 5);
      assert.ok(avisos[S2C.TEAM_REVIVED] >= 1);
      assert.ok(avisos[S2C.TEAM_ROUND_OVER] >= 1);
    });
  }

  for (const config of VARIANTES) {
    test(`equiposPelea (${mapId}): ${JSON.stringify(config)}`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, ticks: 3000, script: equiposPelea(seen, config) });
      assert.equal(seen.hp, config.startHp ?? 100);
      assert.ok(avisos[S2C.TEAM_ROUND_OVER] >= 2);
      assert.ok(seen.late, 'quien entró a mitad no jugó la segunda ronda');
      assert.equal(avisos['daño: quit'], 1);
      if (config.friendlyFire && config.weapons === 'all') assert.ok(avisos['baja de su bando'] >= 1);
      if (!config.friendlyFire) assert.equal(avisos['baja de su bando'], undefined);
    });
  }
}
