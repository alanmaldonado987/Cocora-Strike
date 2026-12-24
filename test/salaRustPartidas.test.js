// test/salaRustPartidas.test.js
// Partidas largas para la sala de Rust: una completa con su revancha y partidas al azar (lo demás, en salaRust.test.js).
// Necesita el mismo binario: `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIO_MAP_IDS } from '../shared/maps.js';
import { S2C } from '../shared/protocol.js';
import { azar, completa, despedida, STRAY } from './helpers/resurgenceScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const SEMILLAS = [61, 62, 63, 64, 65, 66, 67, 68, 69, 70];

test('despedida: la bala de quien ya se fue sigue y pega', { skip }, async () => {
  const avisos = await igualEnRust({ mapId: 'carguero', ticks: 400, script: despedida() });
  assert.equal(avisos[S2C.PLAYER_DAMAGED], 1);
});

for (const mapId of SCENARIO_MAP_IDS) {
  test(`completa (${mapId}): final, vuelta a la sala, otra partida en el otro mapa y gente que entra y sale`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 7600, script: completa(seen, 51) });
    for (const ev of ['dos muertes en un tick', 'muerte en el último tick', 'drone_items', S2C.LOBBY_CHAT_MESSAGE]) assert.ok(avisos[ev] > 0, `no hubo «${ev}»`);
    assert.equal(avisos[S2C.GAME_OVER], 3, 'dos finales y el que se le repite a quien vuelve');
    assert.equal(avisos[S2C.RETURNED_TO_LOBBY], 3, 'vueltas a la sala');
    assert.ok(seen.leftMidAir, 'h2 no se fue');
    assert.equal(seen.second, SCENARIO_MAP_IDS.find((id) => id !== mapId));
    assert.ok(seen.empty, 'la sala no quedó vacía');
  });

  test(`azar (${mapId}): mensajes de todo tipo, válidos y a destiempo`, { skip }, async () => {
    const seen = {};
    const total = {};
    for (const seed of SEMILLAS) {
      const avisos = await igualEnRust({ mapId, ticks: 1200, script: azar(seen, seed) });
      for (const [k, n] of Object.entries(avisos)) total[k] = (total[k] ?? 0) + n;
    }
    assert.deepEqual(Object.keys(STRAY).filter((ev) => !seen.sent.has(ev)), [], 'mensajes que nadie mandó');
    for (const ev of [S2C.PLAYER_DAMAGED, S2C.EXPLOSION, S2C.RESURGENCE_RESPAWN, S2C.CRATE_TAKEN, S2C.RETURNED_TO_LOBBY]) assert.ok(total[ev] > 0, `no hubo «${ev}»`);
  });
}
