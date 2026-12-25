// test/salaRustValle.test.js
// La sala de Rust (rust/cocora-sala) contra la de Node en el Valle del Cocora, a pie: cada guion se graba en Node y se
// repite en Rust, que debe dar el mismo estado y los mismos avisos en cada tick. Necesita el binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { S2C } from '../shared/protocol.js';
import { botinValle, demolicion, fauna, faunaQuieta, paquetes, rio, salto, vehiculosParados } from './helpers/valleScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const mapId = 'cocora';

test('salto: el avión, la rampa, el paracaídas y quien no salta', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 1650, script: salto(seen) });
  assert.equal(avisos[S2C.PLAYER_CABIN_DISEMBARK], 2, 'solo saltan h1 y h2');
  assert.ok(avisos[S2C.PLAYER_JUMPED] >= 7, 'tres salidas, la apertura de h1 y las de h2');
  assert.equal(avisos[S2C.JOINED_MIDGAME], 1);
  assert.equal(avisos[S2C.RESUMED], 1);
  assert.ok(seen.landed, 'alguien quedó en el aire');
  assert.ok(seen.h2.has('skydiving') && seen.h2.has('parachuting') && seen.h3.has('parachuting'));
  assert.equal(avisos[S2C.GAME_STARTED], 5);
  assert.deepEqual(seen.aircraft.slice(1, 3), ['ac130', 'ch47']);
  assert.notEqual(seen.aircraft[3], seen.aircraft[4], 'el automático no alternó');
});

test('reparto: el botín, los regalos y la fauna de cinco mapas', { skip }, async () => {
  for (const seed of [1, 2, 3, 4, 5]) await igualEnRust({ mapId, seed, ticks: 60, script: salto() });
});

test('botinValle: los regalos del árbol, el segundo Atlas que no cabe, y los dos drones derribados', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 1300, script: botinValle(seen) });
  assert.ok(avisos[S2C.GIFT_OPENED] >= 4);
  assert.ok(seen.refused, 'el segundo Atlas no se quedó en el suelo');
  assert.equal(avisos['dron: crash'], 1, 'el Atlas contra la casa');
  assert.ok(seen.scratched > 0, 'la casa quedó intacta');
  assert.equal(avisos['dron: shot'], 1, 'el Halcón, a tiros y con el Javelin');
  assert.ok(avisos['javelin: frag'] > 0);
});

test('rio: ahogarse, apagarse en el agua, la Claymore que no se planta y la caída en paracaídas', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 1500, script: rio(seen) });
  assert.ok(seen.swam.has('h1') && seen.breath === 0);
  assert.ok(avisos['daño: drown'] > 0 && avisos['daño: fire'] > 0);
  assert.ok(seen.burned && seen.putOut, 'el agua no apagó el fuego');
  assert.equal(seen.mines, 1, 'la Claymore se plantó en el agua');
  assert.equal(seen.intoWater, 'parachuting');
});

test('demolicion: tres casas y los dos puentes se rompen, y quien entra a mitad recibe el daño', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 3000, script: demolicion(seen) });
  assert.ok(seen.houses.length >= 3, `casas dañadas: ${JSON.stringify(seen.houses)}`);
  assert.ok(seen.houses.some(([, cells]) => cells > 12), 'ningún piso se vino abajo');
  assert.equal(seen.bridges.length, 2);
  assert.ok(seen.fell, 'nadie cayó al río con el puente');
  assert.ok(avisos[S2C.HOUSE_CHUNKS_DESTROYED] >= 8);
  assert.equal(avisos[S2C.JOINED_MIDGAME], 1);
});

test('faunaQuieta: 1.500 ticks sin que nadie toque a los animales', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId, ticks: 2100, script: faunaQuieta(seen) });
  assert.ok(seen.done);
  assert.equal(seen.hurt, undefined);
});

test('fauna: osos y jaguares que persiguen, un chigüiro que huye, cóndores heridos y bajas con su botín', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 2000, script: fauna(seen) });
  for (const mood of ['bear: hostile', 'jaguar: hostile', 'capybara: fleeing']) assert.ok(seen.moods.has(mood), `ninguno en «${mood}»`);
  assert.ok(seen.hurt.has('condor'));
  assert.ok([...seen.onBridge].some((who) => who.endsWith('hostile')), 'ninguno cruzó el puente persiguiendo');
  assert.ok(avisos['daño: bear'] > 0 && avisos['daño: jaguar'] > 0);
  assert.ok(avisos[S2C.WILDLIFE_KILLED] >= 5);
  assert.ok(avisos['uav_missile: frag'] > 0, 'el Halcón no disparó');
});

test('paquetes: la zona hasta cerrarse, con su paquete aéreo', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 4600, script: paquetes(seen) });
  assert.equal(avisos[S2C.AIRDROP_LANDED], 1);
  assert.equal(seen.opened.size, 1);
  assert.ok(seen.radius < 30, `radio de la zona: ${seen.radius}`);
  assert.ok(avisos['daño: storm'] > 0);
  assert.equal(avisos[S2C.GAME_OVER], 1);
});

test('paquetes: los cuatro de la partida, con la zona detenida por quien se congeló en el aire', { skip }, async () => {
  const seen = {};
  const avisos = await igualEnRust({ mapId, ticks: 15000, script: paquetes(seen, 21, { frozen: true }) });
  assert.equal(avisos[S2C.AIRDROP_INBOUND], 4);
  assert.equal(seen.opened.size, 4);
});

test('vehiculosParados: cada tipo con vida explota, los C4 pegados y el salto por encima de una moto', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId, ticks: 2700, script: vehiculosParados(seen) });
  assert.deepEqual([...seen.wrecked].sort(), ['helicopter', 'hummer', 'moto']); // la bicicleta no tiene vida: nada la rompe
  assert.ok(seen.chained, 'el C4 del carro no estalló en cadena');
  assert.ok(seen.dropped, 'el C4 de la moto no cayó al suelo');
  assert.ok(seen.vaulted, 'nadie saltó la moto');
  assert.ok(seen.gone > 0, 'ningún chasis desapareció');
});
