// Resumen del estado de la sala (server/recording/stateDigest.js): con él se compara una partida repetida, en Node o en Rust.
// Cada caso cambia un solo dato de una sala real: si el resumen no cambia, esa diferencia pasaría sin verse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { stateDigest, stateRows } from '../server/recording/stateDigest.js';
import { applyRoomInput, ROOM_OP } from '../server/roomInputs.js';
import { spawnBullet } from '../shared/bulletSim.js';
import { C2S } from '../shared/protocol.js';
import { isFruitTree } from '../shared/fruitTrees.js';

const fakeIo = () => { const io = { emit() {}, to() { return io; }, except() { return io; } }; return io; };

const player = (room) => room.players.get('a1');
const first = (map) => map.values().next().value;

/** Sala de Resurgimiento con dos personas, una por escuadra. */
function resurgenceRoom(mapId) {
  const room = new GameRoom(fakeIo(), { randomSeed: 3, clock: () => 1_700_000_000_000 });
  clearTimeout(room.tickInterval);
  const send = (ev, id, data) => applyRoomInput(room, ev, id, data);
  send(ROOM_OP.JOIN, 'a1', { name: 'Uno' });
  send(ROOM_OP.JOIN, 'b1', { name: 'Dos' });
  room.setResurgenceConfig({ fillBots: false, mapId });
  send(C2S.START_GAME, 'a1', { resurgence: true });
  assert.equal(room.map.mapId, mapId);
  return room;
}

/** Sala de Battle Royale con dos personas, en un mapa grande: avión, vehículos, fauna, casas y puentes. */
function royaleRoom(mapId) {
  const room = new GameRoom(fakeIo(), { randomSeed: 3, clock: () => 1_700_000_000_000 });
  clearTimeout(room.tickInterval);
  const send = (ev, id, data) => applyRoomInput(room, ev, id, data);
  send(ROOM_OP.JOIN, 'a1', { name: 'Uno' });
  send(ROOM_OP.JOIN, 'b1', { name: 'Dos' });
  send(C2S.START_GAME, 'a1', { mapId });
  assert.equal(room.map.mapId, mapId);
  room.spawnHalcon(player(room));
  return room;
}

const pueblo = resurgenceRoom('pueblo_atomico');
const carguero = resurgenceRoom('carguero');
const valle = royaleRoom('cocora');
const malecon = royaleRoom('malecon_rio');

/** Dato que cambia → fila de stateRows donde debe verse. @type {[string, string, any, (room: any) => void][]} */
const CHANGES = [
  ['la posición de un jugador, en un solo bit', 'players', pueblo, (r) => { player(r).x += Number.EPSILON * 64; }],
  ['la munición del cargador', 'weapons', pueblo, (r) => { player(r).weapons.assault_rifle.mag -= 1; }],
  ['la reserva de munición', 'players', pueblo, (r) => { player(r).reserveAmmo -= 1; }],
  ['las vendas', 'players', pueblo, (r) => { player(r).bandages += 1; }],
  ['los explosivos que lleva', 'weapons', pueblo, (r) => { player(r).throwables = { 'v2:granada-humo': 2 }; }],
  ['un botín nuevo', 'loot', pueblo, (r) => { r.createLootItem('medkit', 1, 16, 1); }],
  ['un regalo abierto', 'loot', pueblo, (r) => { r.createLootItem('gift', 2, 16, 2).opened = true; }],
  ['una puerta abierta', 'doors', carguero, (r) => { const d = first(r.doorsById); d.isOpen = !d.isOpen; }],
  ['una puerta rota', 'doors', carguero, (r) => { first(r.doorsById).destroyed = true; }],
  ['una ventana rota', 'windows', carguero, (r) => { first(r.windowsById).broken = true; }],
  ['un contenedor movido', 'containers', carguero, (r) => { r.map.containers.at(-1).y -= 2.6; }],
  ['un contenedor destruido', 'containers', carguero, (r) => { r.map.containers[0].destroyed = true; }],
  ['una bala en vuelo', 'bullets', pueblo, (r) => { spawnBullet(r.ensureBulletPool(), 0, 17, 0, 700, 0, 0, 9.8, 2); }],
  ['una granada', 'projectiles', pueblo, (r) => { r.spawnProjectile('v2:granada-fragmentacion', player(r), 0, 17, 0, 5, 5, 0, r.now()); }],
  ['el humo de una granada', 'areas', pueblo, (r) => { r.areaEffects.push({ id: 9, kind: 'smoke', x: 0, y: 16, z: 0, r: 5, until: 1, owner: null, dps: 0 }); }],
  ['el marcador', 'match', pueblo, (r) => { r.teamMatch.score.A += 1; }],
  ['la hora de reaparición', 'match', pueblo, (r) => { r.teamMatch.respawnAt.set('b1', 1_700_000_005_000); }],
  ['el nivel en Carrera de armas', 'match', pueblo, (r) => { r.teamMatch.levels = new Map([['a1', 2]]); }],
  ['una petición de azar de más', 'random', pueblo, (r) => { r.random(); }],
  ['el radio de la zona', 'match', pueblo, (r) => { r.storm.radius -= 1; }],
  ['cuánto falta para que la zona se mueva', 'match', valle, (r) => { r.storm.timer -= 0.05; }],
  ['hacia dónde se cierra la zona', 'match', valle, (r) => { r.storm.targetCenterX += 1; }],
  ['la fase de la zona', 'match', valle, (r) => { r.storm.phaseIndex += 1; }],
  ['el avión', 'match', valle, (r) => { r.plane.x += 1; }],
  ['el puesto en que cayó', 'players', valle, (r) => { player(r).placement = 2; }],
  ['el vehículo en que va', 'players', valle, (r) => { player(r).vehicleId = 'veh_1'; }],
  ['el asiento', 'players', valle, (r) => { player(r).seat = 1; }],
  ['los drones que guarda', 'players', valle, (r) => { player(r).droneItems.halcon = 1; }],
  ['el dron que maneja', 'players', valle, (r) => { player(r).droneControl = 'drone_1'; }],
  ['la vida de un vehículo', 'vehicles', valle, (r) => { first(r.vehicles).hp -= 1; }],
  ['quién va en un vehículo', 'vehicles', valle, (r) => { first(r.vehicles).occupants[0] = 'a1'; }],
  ['un vehículo destruido', 'vehicles', valle, (r) => { first(r.vehicles).destroyedAt = 1; }],
  ['la posición de un animal', 'wildlife', valle, (r) => { first(r.wildlife).x += 1; }],
  ['a quién persigue un animal', 'wildlife', valle, (r) => { first(r.wildlife).targetId = 'a1'; }],
  ['la munición de un dron', 'drones', valle, (r) => { first(r.drones).ammo.gbu -= 1; }],
  ['la vida de un dron', 'drones', valle, (r) => { first(r.drones).hp -= 1; }],
  ['un paquete que viene cayendo', 'airdrops', valle, (r) => { r.launchAirdrop(r.now(), () => 0.5); }],
  ['una pared de casa que cayó', 'world', valle, (r) => { first(r.map.destructibleHouses[0].cells).destroyed = true; }],
  ['un tramo de puente caído', 'world', valle, (r) => { r.map.bridges[0].broken = [true]; }],
  ['una estructura derribada', 'world', malecon, (r) => { r.map.maleconDestructibles[0].destroyed = true; }],
  ['un racimo menos en un árbol', 'world', malecon, (r) => { r.map.maleconTrees.find((t) => isFruitTree(t) && !t.destroyed).fruits -= 1; }],
  ['el reloj de las atracciones', 'world', malecon, (r) => { r.attractionClockSec += 0.05; }]
];

for (const [what, row, room, change] of CHANGES) {
  test(`stateDigest: se nota ${what}`, () => {
    const digest = stateDigest(room);
    const rows = JSON.parse(JSON.stringify(stateRows(room)));
    assert.equal(stateDigest(room), digest, 'sin cambios, el mismo resumen');
    change(room);
    assert.notEqual(stateDigest(room), digest);
    const after = JSON.parse(JSON.stringify(stateRows(room)));
    const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(rows[k]));
    assert.deepEqual(changed, [row], 'solo cambia la fila de ese tema');
  });
}

test('stateRows: los números van con sus bits, para que Rust no imite cómo los escribe JavaScript', () => {
  player(pueblo).x = 1.5;
  player(pueblo).z = -0;
  const row = stateRows(pueblo).players.find(([id]) => id === 'a1');
  assert.ok(row.includes('3ff8000000000000'), '1,5');
  assert.ok(row.includes('8000000000000000'), '-0 no se confunde con 0');
  const hasNumber = (v) => typeof v === 'number' || (v && typeof v === 'object' && Object.values(v).some(hasNumber));
  assert.equal(hasNumber(stateRows(pueblo)), false);
  for (const room of [carguero, valle, malecon]) assert.equal(hasNumber(stateRows(room)), false);
});
