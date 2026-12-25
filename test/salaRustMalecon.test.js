// test/salaRustMalecon.test.js
// La sala de Rust (rust/cocora-sala) contra la de Node en el Gran Malecón: cada guion se graba en Node y se repite en
// Rust, que debe dar el mismo estado y los mismos avisos en cada tick. Necesita el binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { maleconAPie, maleconCarros, maleconPuente, maleconRio, maleconRueda, maleconSeRompe, saltoMalecon } from './helpers/maleconScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const mapId = 'malecon_rio';

test('reparto: el botín, los vehículos y la zona de cinco mapas', { skip }, async () => {
  for (const seed of [1, 2, 3, 4, 5]) await igualEnRust({ mapId, seed, ticks: 40, script: saltoMalecon() });
});

test('maleconAPie: el avión en diagonal, el botín, los vehículos y la zona larga', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 3500, script: maleconAPie(seen) });
  assert.ok(Math.abs(seen.plane.vx) > 1 && Math.abs(seen.plane.vz) > 1, 'el avión no cruza en diagonal');
  assert.ok(seen.loot.length >= 150 && seen.loot.every((l) => l.y > seen.water), 'hay botín bajo el agua');
  assert.equal(seen.vehicles.length, seen.spawns.length);
  assert.ok(seen.armed === 2 && avisos[S2C.PLAYER_DAMAGED] > 0, 'nadie se disparó');
  assert.ok(seen.phases >= 1 && avisos['zona cerrándose'] > 0, 'la zona no llegó a la segunda fase');
});

test('maleconRio: la corriente, el rescate de quien se ahoga y quien muere de un tiro en el agua', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 1500, script: maleconRio(seen) });
  assert.ok(seen.swam && avisos['daño: drown'] > 0);
  assert.ok(seen.rescued?.from <= 1 && seen.rescued.hp === 100 && !seen.rescued.swims, `no lo rescataron: ${JSON.stringify(seen.rescued)}`);
  assert.ok(seen.drift > 1, 'la corriente no arrastró a h2');
  assert.deepEqual(seen.died, { swims: true, alive: false });
  assert.equal(avisos[S2C.PLAYER_ELIMINATED], 1, 'solo muere h2');
});

test('maleconCarros: un carro que cae al caño y otro que se vuelca en el borde', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 1100, script: maleconCarros(seen) });
  assert.ok(seen.sunk.y < -3 && !seen.sunk.engine && seen.sunk.swims, `el carro no se hundió: ${JSON.stringify(seen.sunk)}`);
  assert.ok(seen.flipped && seen.righted, 'el otro carro no se volcó o nadie lo enderezó');
  assert.equal(avisos[S2C.PLAYER_ELIMINATED], undefined);
});

test('maleconSeRompe: árboles, un quiosco, el pabellón y la fruta', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 2800, script: maleconSeRompe(seen) });
  assert.ok(seen.shot && seen.cut, 'faltó tumbar un árbol a bala o a machete');
  assert.ok(avisos[S2C.MALECON_TREE_FELLED] >= 8, 'la granada y el C4 no tumbaron varios');
  assert.ok(seen.kiosk && seen.pavilion, 'el quiosco o el pabellón siguen en pie');
  assert.equal(seen.full, 3, 'con la vida llena se gastó un racimo');
  assert.deepEqual(seen.eaten, { fruits: 0, hp: seen.hurt + 45 });
  assert.ok(seen.regrown && seen.fruitFelled, 'no creció la fruta o no cayó su árbol');
  assert.equal(avisos[S2C.FRUIT_STATE], 4);
});

test('maleconRueda: dos en una cabina, la puerta, una muerte a bordo y la rueda que cae con gente', { skip }, async () => {
  const seen = {};
  // (con esta semilla hay cinco granadas cerca de la rueda, y hacen falta todas)
  const avisos = await igualEnRust({ mapId, seed: 118, ticks: 1900, script: maleconRueda(seen) });
  assert.deepEqual(seen.slots, [0, 1, undefined], 'h3 cupo en una cabina llena');
  assert.deepEqual(seen.door, [true, false]);
  assert.ok(seen.gotOff && seen.stuckUp, 'h2 no se bajó, o h1 se bajó en lo alto');
  assert.ok(seen.riding && seen.shotAboard && !seen.shotAboard.alive, 'nadie murió a bordo');
  assert.ok(seen.broken.destroyed && !seen.broken.riding && seen.top > 10, `la rueda no cayó con h1 arriba: ${JSON.stringify(seen.broken)}`);
  assert.equal(avisos[S2C.MALECON_PROP_DESTROYED], 1);
});

test('maleconPuente: el puente levadizo con gente y un carro encima, y el carrusel', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId, ticks: 1600, script: maleconPuente(seen) });
  assert.ok(seen.carOnDeck < 8, 'el carro no quedó en el tablero');
  assert.equal(seen.ignored, 'warning', 'la contraorden inmediata contó');
  assert.deepEqual(seen.phases, ['closed', 'raising', 'lowering', 'open', 'closed']);
  assert.ok(seen.fell.walker < -1 && seen.fell.car < -1, `no los tumbó: ${JSON.stringify(seen.fell)}`);
  assert.ok(seen.byItself && seen.turned > 0.4, 'el carrusel no se llevó a quien se paró encima');
  assert.ok(seen.mounted === 'carousel' && !seen.dismounted.riding && seen.dismounted.far > 5, 'no se subió o no se bajó con la tecla');
});
