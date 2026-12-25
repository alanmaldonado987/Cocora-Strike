// test/salaRustRoyale.test.js
// La sala de Battle Royale en Rust (rust/cocora-sala) contra la de Node, en los dos escenarios pequeños: cada guion se
// graba en Node y se repite en Rust, que debe dar el mismo estado y los mismos avisos en cada tick. Necesita el binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIO_MAP_IDS } from '../shared/maps.js';
import { S2C } from '../shared/protocol.js';
import { drones, royaleQuieto, ultimoEnPie, zona } from './helpers/royaleScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

for (const mapId of SCENARIO_MAP_IDS) {
  test(`royaleQuieto (${mapId}): empieza en tierra, con la zona del mapa y todo el botín`, { skip }, async () => {
    const avisos = await igualEnRust({ mapId, ticks: 100, script: royaleQuieto() });
    assert.equal(avisos[S2C.GAME_STARTED], 1);
    assert.ok(avisos[S2C.WORLD_TICK] > 90);
  });

  test(`royaleQuieto (${mapId}): quien juega solo recibe un bot de rival`, { skip }, async () => {
    const avisos = await igualEnRust({ mapId, ticks: 100, script: royaleQuieto({ people: ['h1'] }) });
    assert.equal(avisos[S2C.GAME_STARTED], 1);
  });

  test(`zona (${mapId}): las cuatro fases, el cierre total y los dos últimos a la vez`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 4700, script: zona(seen) });
    assert.equal(seen.phases, 4);
    assert.deepEqual([...seen.states], ['waiting', 'shrinking', 'closed']);
    assert.ok(avisos['zona cerrándose'] > 100, 'el world_tick no llevó a dónde va la zona');
    assert.ok(avisos['daño: storm'] > 20);
    assert.equal(avisos[S2C.GAME_OVER], 1);
    assert.equal(avisos['muerte en el último tick'], 1);
    assert.equal(seen.hp[0], seen.hp[1], 'los dos últimos no llegaron con la misma vida');
    assert.ok(seen.last.includes(0) && Math.max(...seen.last) > 0, 'el que ganó también cayó');
    assert.deepEqual(seen.watcher, { hp: 100, spectating: true });
  });

  test(`ultimoEnPie (${mapId}): bajas con caja, un abandono, una desconexión y alguien que mira`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 1200, script: ultimoEnPie(seen) });
    assert.equal(avisos['puesto 5 de 5'], 1);
    assert.equal(avisos['puesto 2 de 4'], 1);
    assert.equal(avisos['daño: quit'], 1);
    assert.equal(avisos[S2C.JOINED_MIDGAME], 1);
    assert.equal(avisos[S2C.GAME_OVER], 2, 'el final y el que se le repite a quien vuelve');
    assert.equal(avisos[S2C.RETURNED_TO_LOBBY], 1);
    assert.deepEqual(seen.watcher, { hp: 100, spectating: true });
  });

  test(`drones (${mapId}): el Halcón de cada baja, sus tres armas, y cómo se pierde`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 3000, script: drones(seen) });
    assert.deepEqual([...seen.fired].sort(), ['bt500', 'gbu', 'missile']);
    assert.ok(avisos['dron: left'] >= 1, 'ninguno se fue al gastar sus armas');
    assert.ok(avisos['dron: owner'] >= 1, 'a ninguno se le murió el dueño');
    assert.ok(seen.away, 'nadie perdió la red manejando');
    assert.ok(seen.matches >= 1, 'no hubo otra partida después');
  });
}
