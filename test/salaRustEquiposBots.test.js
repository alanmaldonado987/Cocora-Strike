// test/salaRustEquiposBots.test.js
// Los bots del modo Equipos en la sala de Rust (rust/cocora-sala): completan los bandos, caen en su base, buscan al otro
// bando, levantan a los suyos y se arrastran igual que en Node, tick a tick. Necesita el binario
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`; sin él, se salta.

import test from 'node:test';
import assert from 'node:assert/strict';
import { isScenarioMapId } from '../shared/maps.js';
import { S2C } from '../shared/protocol.js';
import { equiposCaidoEnLoAlto, equiposConBots } from './helpers/teamBotScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

/** El guion puso a algún bot a hacer cada una de esas cosas (`noteRevives`, helpers/teamBotScripts.mjs). */
const hicieron = (seen, ...cosas) => {
  for (const que of cosas) assert.ok(seen[que], `ningún bot pasó por «${que}»`);
};

const NIVELES = ['easy', 'normal', 'hard'];
const SEMILLAS = { pueblo_atomico: 2, carguero: 3, cocora: 10, malecon_rio: 4 };

for (const mapId of Object.keys(SEMILLAS)) {
  for (const botDifficulty of NIVELES) {
    test(`equiposConBots (${mapId}, ${botDifficulty}): dos personas y seis bots, con abatidos`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, ticks: 1800, navFrom: 60, script: equiposConBots(seen, { botDifficulty }) });
      hicieron(seen, 'spotted', 'spot', 'finishesOff');
      assert.ok(avisos[S2C.TEAM_DOWNED] > 0, 'nadie cayó');
    });
  }

  test(`equiposConBots (${mapId}, semilla ${SEMILLAS[mapId]}): levantan a los suyos`, { skip }, async () => {
    const seen = {};
    const big = !isScenarioMapId(mapId);
    const config = mapId === 'cocora' ? { planeDrop: true, weapons: 'loot', botDifficulty: 'easy', zone: 'small' } : {};
    const avisos = await igualEnRust({ mapId, seed: SEMILLAS[mapId], ticks: big ? 1800 : 2400, navFrom: 60, script: equiposConBots(seen, config, mapId === 'cocora' ? 10 : 91) });
    hicieron(seen, 'near', 'revivedBot', 'crawled');
    assert.ok(avisos['reanimar: true'] > 0 && avisos[S2C.TEAM_REVIVED] > 0, 'nadie se levantó');
  });
}

test('equiposConBots sin malla (cocora): bajan del avión en su base y esquivan con los bigotes', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId: 'cocora', ticks: 1600, script: equiposConBots(seen, { planeDrop: true, zone: 'large', preset: 'custom', teamSize: 6 }) });
  hicieron(seen, 'whiskers', 'spotted');
});

test('equiposCaidoEnLoAlto (carguero): no lo alcanza desde abajo, espera un segundo y lo deja', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId: 'carguero', seed: 3, ticks: 1200, navFrom: 60, script: equiposCaidoEnLoAlto(seen) });
  assert.equal(seen.down.downed, true);
  hicieron(seen, 'near', 'held', 'stuck', 'skipped');
  assert.equal(avisos['reanimar: true'], undefined, 'nadie debía alcanzarlo');
});
