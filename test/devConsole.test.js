// Consola de la partida de práctica: escribir un comando hace aparecer un vehículo delante de uno (solo en práctica)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDevCommand } from '../client/js/ui/devConsole.js';
import { parseDroneCommand } from '../client/js/ui/devVehicleWords.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';

test('consola: entiende helicóptero, carro y moto (con su tipo) y rechaza lo desconocido', () => {
  assert.equal(parseDevCommand('helicoptero'), 'helicopter');
  assert.equal(parseDevCommand('  Heli '), 'helicopter');
  assert.equal(parseDevCommand('carro'), 'taxi_co');
  assert.equal(parseDevCommand('carro spark'), 'spark_gt');
  assert.equal(parseDevCommand('spawn tesla'), 'tesla_m3');
  assert.equal(parseDevCommand('moto gixxer'), 'suzuki_gixxer');
  assert.equal(parseDevCommand('bici'), 'bicycle');
  assert.equal(parseDevCommand('avion'), null);
  for (const w of ['helicoptero', 'carro', 'moto', 'taxi', 'spark', 'tesla', 'swift', 'hummer', 'akt', 'gixxer', 'gsxr', 'boxer', 'bici']) {
    assert.ok(VEHICLE_TYPES[parseDevCommand(w)], `${w}: tipo existente`);
  }
});

test('consola: «subir» monta de una vez e «ir» lleva a un lugar del Gran Malecón', async () => {
  const { parseDevCommand, wantsRide, parseTeleport } = await import('../client/js/ui/devConsole.js');
  assert.equal(parseDevCommand('moto akt subir'), 'akt_nkd');
  assert.equal(wantsRide('moto akt subir'), true);
  assert.equal(wantsRide('carro tesla'), false);
  const [x, z] = parseTeleport('ir central');
  assert.ok(Math.abs((x + z) * Math.SQRT1_2 - -560) < 1e-6);
  const [x2, z2] = parseTeleport('ir 100 -20');
  assert.ok(Math.abs((-x2 + z2) * Math.SQRT1_2 - -20) < 1e-6);
  assert.equal(parseTeleport('ir a ningun lado'), null);
  assert.equal(parseTeleport('helicoptero'), null);
});

test('consola: «dron», «dron halcon» y «dron atlas» piden el dron; otra cosa no', () => {
  assert.equal(parseDroneCommand('dron'), 'halcon');
  assert.equal(parseDroneCommand(' Dron Halcón '), 'halcon');
  assert.equal(parseDroneCommand('dron atlas'), 'atlas');
  assert.equal(parseDroneCommand('dron avion'), null);
  assert.equal(parseDroneCommand('carro'), null);
});
