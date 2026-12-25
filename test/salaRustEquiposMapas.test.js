// test/salaRustEquiposMapas.test.js
// La sala del modo Equipos en Rust (rust/cocora-sala) contra la de Node en el Valle del Cocora y el Gran Malecón: las bases
// se buscan en tierra firme, se puede empezar en el avión y hay vehículos, fauna y puentes que se caen. Va aparte de
// salaRustEquipos.test.js para que corran a la vez. Necesita el mismo binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { equiposEnElMapa, equiposPelea, equiposTrasRoyale, equiposZona } from './helpers/teamScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const MAPAS = ['cocora', 'malecon_rio'];
const VARIANTES = [
  { zone: 'tiny', weapons: 'loot', wildlife: true },
  { zone: 'small', weapons: 'loot', planeDrop: true, stormDelaySec: 0, stormCloseSec: 45 },
  { zone: 'large', weapons: 'rifle', friendlyFire: true }
];

for (const mapId of MAPAS) {
  const valle = mapId === 'cocora';

  test(`equiposEnElMapa (${mapId}): del avión a la segunda ronda, con todo repuesto`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 5500, script: equiposEnElMapa(seen) });
    assert.ok(seen.rode && seen.fell, 'nadie cayó tendido de su moto');
    assert.ok(seen.revived);
    assert.ok(seen.swam && seen.drowned, 'en agua honda no se queda nadie tendido');
    assert.ok(seen.seated, 'nadie seguía sentado al acabar la ronda');
    if (valle) assert.deepEqual([seen.broken, seen.crossed], [[1, 2], true]);
    else assert.ok(seen.felled, 'no cayó el árbol');
    const { broken, states, vehicle, hurt, animals, gifts } = seen.again;
    assert.deepEqual([broken, [...states], vehicle, hurt], [0, ['plane'], null, 0]);
    assert.equal(animals > 0, valle, 'la fauna es del Valle');
    assert.ok(gifts > 100);
    assert.ok((avisos['ronda: time, gana A'] ?? avisos['ronda: time, gana B']) >= 1 && avisos[S2C.TEAM_ROUND_OVER] >= 2);
  });

  test(`equiposTrasRoyale (${mapId}): el paquete aéreo del Battle Royale anterior sigue cayendo`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 5000, script: equiposTrasRoyale(seen) });
    assert.deepEqual([seen.flying, seen.kept, seen.landed], [1, 1, 1]);
    assert.ok(avisos[S2C.GAME_STARTED] >= 2);
    assert.equal(avisos[S2C.AIRDROP_LANDED], 1);
  });

  test(`equiposZona (${mapId}): en el aire la zona espera, y después se cierra del todo`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 2500, script: equiposZona(seen, { planeDrop: true }) });
    assert.deepEqual([...seen.states].sort(), ['closed', 'shrinking', 'waiting']);
    assert.ok(avisos['daño: storm'] >= 10);
  });

  for (const config of VARIANTES) {
    test(`equiposPelea (${mapId}): ${JSON.stringify(config)}`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, ticks: 3000, script: equiposPelea(seen, config) });
      assert.ok(avisos[S2C.TEAM_ROUND_OVER] >= 2);
      assert.ok(avisos[S2C.PLAYER_ELIMINATED] >= 2);
    });
  }
}
