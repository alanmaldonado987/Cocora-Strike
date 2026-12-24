// Consola de la partida de práctica: escribir un comando hace aparecer un vehículo delante de uno (solo en práctica)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { parseDevCommand } from '../client/js/ui/devConsole.js';
import { parseDroneCommand } from '../client/js/ui/devVehicleWords.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';

function room(practice) {
  const io = { emit() {}, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.startGame({ practice });
  const me = r.players.get('h1');
  Object.assign(me, { state: 'ground', x: 0, z: 0, yaw: 0, alive: true });
  return { r, me };
}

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

test('consola: en práctica el vehículo aparece delante del jugador y se puede usar; fuera de práctica no', () => {
  const { r, me } = room(true);
  const before = r.vehicles.size;
  r.handleDevSpawnVehicle('h1', 'helicopter');
  assert.equal(r.vehicles.size, before + 1);
  const heli = [...r.vehicles.values()].at(-1);
  assert.equal(heli.type, 'helicopter');
  // yaw 0 → adelante es +z
  assert.ok(heli.z > me.z + 5 && Math.abs(heli.x - me.x) < 16, 'delante del jugador');
  r.handleDevSpawnVehicle('h1', 'taxi_co');
  const car = [...r.vehicles.values()].at(-1);
  assert.equal(car.type, 'taxi_co');
  assert.ok(car.occupants.every((o) => o === null), 'libre para subirse');
  // Tipo inexistente: nada
  r.handleDevSpawnVehicle('h1', 'avion');
  assert.equal(r.vehicles.size, before + 2);
  // Tope: no se llena el mapa de vehículos
  for (let i = 0; i < 20; i++) r.handleDevSpawnVehicle('h1', 'moto');
  assert.ok(r.vehicles.size <= before + 10);

  const { r: br } = room(false);
  const n = br.vehicles.size;
  br.handleDevSpawnVehicle('h1', 'helicopter');
  assert.equal(br.vehicles.size, n, 'en una partida normal no se puede');
});

test('consola: en el Gran Malecón el helicóptero aparece delante aunque se esté lejos del centro (vuela por todo el mapa)', () => {
  const io = { emit() {}, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.nextMapId = 'malecon_rio';
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.startGame({ practice: true });
  const me = r.players.get('h1');
  Object.assign(me, { state: 'ground', x: -432.6, z: -432.6, yaw: 0.79, alive: true });
  r.handleDevSpawnVehicle('h1', 'helicopter');
  const h = [...r.vehicles.values()].at(-1);
  assert.equal(h.type, 'helicopter');
  assert.ok(Math.hypot(h.x - me.x, h.z - me.z) < 20, 'delante, no en el borde del valle');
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
