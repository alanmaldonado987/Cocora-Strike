// test/salaRustModosAzar.test.js
// Partidas al azar de Equipos, Carrera de armas y Práctica en la sala de Rust, iguales a las de Node en cada tick. Van
// aparte de salaRustModosPartidas.test.js para que `node --test` corra los dos archivos a la vez.
// Necesita el mismo binario: `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { igualEnRust, skip } from './helpers/salaRust.mjs';
import { azarCarrera, azarEquipos } from './helpers/modosScripts.mjs';
import { azarPractica } from './helpers/practiceScripts.mjs';

const NAV_FROM = 60;

/** Diez semillas por modo, en pruebas de dos: cada pareja, en un mapa y con bots solo en la segunda. */
const MAPAS = ['cocora', 'malecon_rio', 'pueblo_atomico', 'carguero'];
const MODOS = [
  ['azarEquipos', MAPAS, (seen, seed) => azarEquipos(seen, seed, seed % 2 ? {} : { fillBots: true })],
  ['azarCarrera', ['pueblo_atomico', 'carguero'], (seen, seed) => azarCarrera(seen, seed, seed % 2 ? {} : { fillBots: true, players: 8 })],
  ['azarPractica', MAPAS, azarPractica]
];
for (const [name, maps, script] of MODOS) {
  for (let first = 1; first <= 9; first += 2) {
    const mapId = maps[((first - 1) / 2) % maps.length];
    test(`${name} (${mapId}, ${first} y ${first + 1})`, { skip }, async () => {
      for (const seed of [first, first + 1]) {
        const seen = {};
        const avisos = await igualEnRust({ mapId, ticks: 1200, navFrom: NAV_FROM, script: script(seen, seed) });
        assert.ok(seen.sent.size > 35 && avisos[S2C.GAME_STARTED] >= 1);
      }
    });
  }
}
