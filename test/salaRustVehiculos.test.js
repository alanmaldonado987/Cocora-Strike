// test/salaRustVehiculos.test.js
// La sala de Rust (rust/cocora-sala) contra la de Node con gente en los vehículos del Valle del Cocora: cada guion se graba
// en Node y se repite en Rust, que debe dar el mismo estado y los mismos avisos en cada tick. Necesita el binario:
// `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  asientos,
  atropellos,
  choques,
  conducir,
  conductorAusente,
  explotaConGente,
  helicoptero,
  tirosDesdeElAsiento,
  valleEnVehiculos
} from './helpers/vehiculoScripts.mjs';
import { S2C } from '../shared/protocol.js';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

const mapId = 'cocora';

test('asientos: el carro se llena, dan la vuelta por los puestos y se bajan', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId, ticks: 1500, script: asientos(seen) });
  assert.ok(seen.done, 'el guion no terminó');
  assert.deepEqual(seen.busy, [true, true, true], 'recargando, bailando y curándose al subir');
  assert.deepEqual(seen.stopped, [0, '', 0, 'cancel#1']);
  assert.deepEqual(seen.seats, [
    'suben 1234', 'lleno 1234', 'baja h1 .234', 'se corre h2 2.34', 'se corre h3 23.4', 'se corre h4 234.', 'bajan h3 y h4 2...',
    'h5 se corre dos veces 2..5', 'vacío ....'
  ]);
  assert.deepEqual(seen.bike, ['6', '7', '6'], 'del mismo puesto es quien lo pide primero');
  assert.deepEqual(seen.wreck, [true, true, 'ground', true]);
  assert.ok(seen.boarded && seen.asked > 2.5, `se subió desde ${seen.asked} m del centro`);
  assert.deepEqual(seen.swimming, [true, 'ground']);
});

test('conducir: volcar, saltar en marcha, hundirse, estrellarse y morir al volante', { skip }, async () => {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks: 1500, script: conducir(seen) });
  assert.ok(seen.done, 'el guion no terminó');
  assert.ok(seen.rolled, 'el Hummer no se volcó');
  assert.ok(seen.jumpSpeed > 13 && seen.jumpDamage > 0, `saltó a ${seen.jumpSpeed} m/s y le dolió ${seen.jumpDamage}`);
  assert.deepEqual(seen.loose, [null, true], 'la moto suelta se detiene');
  assert.ok(seen.drowned, 'la bicicleta no se hundió');
  assert.ok(seen.shotAt > 9, `iba a ${seen.shotAt} m/s`);
  assert.deepEqual(seen.empty, [null, null, 'dead', false]);
  assert.ok(n['daño: assault_rifle'] > 0);
  const hit = seen.crashes.map(([, , tag]) => tag).join();
  assert.match(hit, /house_chunk|era_structure/);
  assert.match(hit, /tree_trunk|palm_trunk/);
});

test('conductorAusente: el vehículo frena solo y vuelve a manos de quien lo llevaba', { skip }, async () => {
  const seen = {};
  await igualEnRust({ mapId, ticks: 1200, script: conductorAusente(seen) });
  assert.ok(seen.done, 'el guion no terminó');
  for (const [id, ride] of Object.entries(seen.rides)) {
    assert.ok(ride.fast > 11 && ride.stopped > 5, `${id}: ${JSON.stringify(ride)}`);
    assert.equal(ride.again, id === 'h4' ? undefined : true, id);
  }
  assert.deepEqual(seen.seated, [true, true, true], 'callados y sin red, siguen sentados');
  assert.deepEqual(seen.left, [false, null]);
});

test('atropellos: por los dos costados, sin conductor, a los animales y por encima del capó', { skip }, async () => {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks: 1300, script: atropellos(seen) });
  assert.ok(seen.done, 'el guion no terminó');
  assert.deepEqual(seen.sides, [true, true], 'uno por cada costado');
  assert.deepEqual(seen.killed, [false, 1], 'la baja es de quien conduce');
  assert.ok(seen.looseSpeed > 10 && seen.looseHit[0] > 0 && seen.looseHit[1] === null, `la moto suelta: ${JSON.stringify(seen.looseHit)}`);
  assert.deepEqual(seen.hunted, { capybara: true, bear: true });
  assert.ok(seen.hopped && seen.unhurt && seen.hopSpeed > 0.3, `saltó sobre la moto a ${seen.hopSpeed} m/s`);
  assert.ok(n['daño: runover'] >= 4);
});

test('choques: entre vehículos, con la baja del otro conductor, y enderezar uno volcado', { skip }, async () => {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks: 1300, script: choques(seen) });
  assert.ok(seen.done, 'el guion no terminó');
  assert.deepEqual(seen.rammed, [true, false, 1, false], 'la moto explota y la baja es de h1');
  for (const [id, [far, damage]] of Object.entries(seen.headOn)) assert.ok(far < 4 && damage > 0, `${id} no chocó de frente`);
  assert.ok(seen.pushed > 0.5, `la bicicleta se movió ${seen.pushed} m`);
  assert.deepEqual(seen.reset, [0.75, 0], 'si se aleja, vuelve a empezar');
  assert.equal(seen.relief, 0.25, 'el relevo empieza de cero');
  assert.deepEqual([seen.almost, seen.righted, seen.again], [true, true, true]);
  assert.ok(n['vehicle_flip_push'] >= 15);
});

test('tirosDesdeElAsiento: hacia fuera por la ventana, y expuesto un momento quien dispara', { skip }, async () => {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks: 1900, script: tirosDesdeElAsiento(seen) });
  assert.ok(seen.done, 'el guion no terminó');
  assert.equal(seen.seats, '1234');
  assert.deepEqual([seen.driver, seen.inward, seen.tooHigh, seen.mounted], [0, 0, 0, 0], 'el conductor, hacia dentro, muy arriba y con la M2');
  assert.deepEqual([seen.hood, seen.outward, seen.rocket], [1, 1, 1]);
  assert.deepEqual(seen.shielded, [false, true], 'sin disparar, el tiro es para el carro');
  assert.deepEqual(seen.exposed, [[true, false], [true, false]], 'recién disparó: le entran');
  assert.deepEqual(seen.shieldedAgain, [false, true]);
  assert.deepEqual(seen.behind, [true, false], 'por el vidrio trasero');
  assert.deepEqual(seen.charges, [[true, null]], 'el C4 no se queda en su propio carro');
  assert.deepEqual([seen.bikersHit, seen.pillion], [[true, true], [0, 1]]);
  assert.ok(seen.moving > 3 && seen.fast > 5, `en marcha: ${seen.moving} y ${seen.fast}`);
  assert.ok(n['daño: assault_rifle'] >= 5);
});

test('explotaConGente: por balas, por un misil, por un C4 que llevaba pegado y por una Claymore', { skip }, async () => {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks: 2400, script: explotaConGente(seen) });
  assert.ok(seen.done, 'el guion no terminó');
  const [damage, ...hurt] = seen.grenade;
  assert.ok(damage > 0, 'la granada no le hizo nada al Hummer');
  assert.deepEqual(hurt, [0, 0, 0, 0], 'la cabina los cubre');
  assert.deepEqual(seen.crew, [true, false, false, false, false, 4], 'mueren los cuatro y las bajas son de h5');
  assert.deepEqual(seen.javelin, [true, false, false, 2]);
  assert.deepEqual([seen.stuck, seen.carried, seen.c4], [true, true, [true, false, 1]]);
  assert.deepEqual(seen.own, [true, true], 'su propia Claymore no salta');
  assert.deepEqual(seen.mined, [false, true, true]);
  assert.ok(n['daño: vehicle'] >= 7);
});

test('helicoptero: saltar, posarse solo, golpear el rotor, caer sin piloto y ser derribado', { skip }, async () => {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks: 1400, script: helicoptero(seen) });
  assert.ok(seen.done, 'el guion no terminó');
  for (const id of ['h2', 'h3', 'h5']) assert.deepEqual(seen.jumps[id], ['skydiving,parachuting,ground', 0], id);
  assert.deepEqual(seen.jumps.h4, ['ground', 0], 'a poca altura no hay caída libre');
  assert.ok(seen.top > 25 && seen.low < 6);
  assert.ok(seen.shots.h3 > 3 && seen.shots.h4 > 3, 'disparan desde las bancas');
  assert.deepEqual(seen.alone, [true, 0, 'h1'], 'sin red, se posa sin daño');
  assert.ok(seen.rotor > 0, 'el rotor no golpeó la palma');
  assert.deepEqual(seen.landed, [true, 0]);
  assert.deepEqual(seen.hard, [400, true, true], 'sin piloto cae a plomo');
  assert.deepEqual(seen.missile, [true, true, false, false, false, true], 'cae ardiendo y estalla abajo');
  assert.deepEqual(seen.shot, [true, true, false, false, true]);
  assert.equal(seen.kills, 2);
  assert.equal(n['vehicle_destroyed'], 2);
});

test('valleEnVehiculos: una partida entera en el Hummer y en el helicóptero', { skip }, async () => {
  const seen = {};
  const n = await igualEnRust({ mapId, ticks: 2060, script: valleEnVehiculos(seen) });
  assert.equal(seen.winner, 1);
  assert.deepEqual([...seen.rode].sort(), ['helicopter', 'hummer']);
  assert.ok(seen.fromSeat > 20, `${seen.fromSeat} disparos desde los asientos`);
  assert.equal(n[S2C.GAME_OVER], 1);
});
