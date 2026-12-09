// test/interactServer.test.js
// Quién hizo cada gesto (lo pone el servidor, para las manos en tercera persona de los demás): la puerta movida, el
// vehículo volcado que se empuja, lo recogido con E (y no al pasar por encima) y quién maneja un dron (snapshot).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { PLAYER_STATE } from '../shared/config.js';
import { PLAYER_COLD_FIELDS, WorldTickEncoder, WorldTickDecoder } from '../shared/snapshotCodec.js';

const PLANE = { active: false, aircraftType: 'ch47', label: 'CH-47F', x: 0, y: 200, z: 0, vx: 0, vz: 0, yaw: 0, speed: 0, elapsed: 0, maxDuration: 60 };
const STORM = { centerX: 0, centerZ: 0, radius: 300, targetRadius: 200, state: 'waiting', timer: 30, phaseIndex: 1, dps: 1 };

function playing() {
  const events = [];
  const io = { emit: (ev, data) => events.push({ ev, data }), to: () => ({ emit: (ev, data) => events.push({ ev, data, private: true }) }) };
  const r = new GameRoom(io);
  r.addHumanPlayer({ id: 'p1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'p2', emit() {} }, 'Dos');
  r.startGame({ autoFillBots: false, botCount: 0 });
  clearInterval(r.tickInterval);
  for (const p of r.players.values()) Object.assign(p, { state: PLAYER_STATE.GROUND, alive: true, onGround: true });
  return { r, events, p: r.players.get('p1') };
}

test('puerta: el aviso dice quién la movió (y un golpe que la rompe no dice nadie)', () => {
  const { r, events, p } = playing();
  const door = r.map.doors.find((d) => !d.destroyed);
  Object.assign(p, { x: door.x + 0.8, y: door.y, z: door.z + 0.8 });
  r.handleInteractDoor('p1', door.id);
  const ev = events.find((e) => e.ev === S2C.DOOR_STATE_CHANGED);
  assert.ok(ev, 'aviso de la puerta');
  assert.equal(ev.data.playerId, 'p1');
  events.length = 0;
  r.damageDoor(door, 5);
  assert.equal(events.find((e) => e.ev === S2C.DOOR_STATE_CHANGED).data.playerId, undefined);
});

test('vehículo volcado: cada empujón aceptado dice quién empuja y si ya quedó derecho; lejos, nada', () => {
  const { r, events, p } = playing();
  const veh = [...r.vehicles.values()][0];
  veh.flipped = true;
  Object.assign(p, { x: veh.x + 1.2, z: veh.z, y: veh.y });
  let t = Date.now();
  let righted = false;
  for (let i = 0; i < 8 && !righted; i++) righted = r.handleVehicleFlip('p1', veh.id, (t += 250));
  const pushes = events.filter((e) => e.ev === S2C.VEHICLE_FLIP_PUSH);
  assert.ok(pushes.length >= 2);
  assert.ok(pushes.every((e) => e.data.playerId === 'p1' && e.data.vehicleId === veh.id));
  assert.equal(pushes.at(-1).data.done, true, 'el último lo endereza');
  assert.ok(pushes.slice(0, -1).every((e) => e.data.done === false));
  events.length = 0;
  veh.flipped = true;
  Object.assign(p, { x: veh.x + 30 });
  r.handleVehicleFlip('p1', veh.id, (t += 250));
  assert.equal(events.filter((e) => e.ev === S2C.VEHICLE_FLIP_PUSH).length, 0, 'lejos no empuja');
});

test('recoger: los demás saben si fue con E (manual) o al pasar por encima', () => {
  const { r, events, p } = playing();
  const mk = (type) => {
    const it = r.createLootItem(type, p.x, p.y, p.z, false);
    r.loot.set(it.id, it);
    return it;
  };
  r.applyLootToPlayer(p, mk('bandage'), true);
  r.applyLootToPlayer(p, mk('ammo'), false);
  const pub = events.filter((e) => e.ev === S2C.LOOT_PICKED && e.private && e.data.medkits === undefined);
  assert.equal(pub.length, 2, 'el aviso público a los otros');
  assert.equal(pub[0].data.manual, true);
  assert.equal(pub[1].data.manual, undefined);
});

test('dron: el snapshot dice quién maneja uno (campo frío) y llega al cliente', () => {
  const { r, p } = playing();
  assert.ok(PLAYER_COLD_FIELDS.includes('drone'));
  assert.equal(r.serializePlayers().p1.drone, false);
  r.grantDroneItem(p, 'atlas');
  r.handleDroneUse('p1', 'atlas');
  assert.equal(r.serializePlayers().p1.drone, true);
  const out = new WorldTickDecoder().decode(new WorldTickEncoder().encode({ t: 1, players: r.serializePlayers(), wildlife: [], plane: PLANE, storm: STORM, aliveCount: 2 }));
  assert.equal(out.players.p1.drone, true);
  assert.equal(out.players.p2.drone, false);
});

test('dron: el campo se limpia al derribarlo y en una partida nueva', () => {
  const { r, p } = playing();
  r.grantDroneItem(p, 'atlas');
  r.handleDroneUse('p1', 'atlas');
  assert.equal(r.serializePlayers().p1.drone, true);
  r.destroyDrone([...r.drones.values()][0], null, 'shot');
  assert.equal(r.serializePlayers().p1.drone, false, 'derribado');
  r.grantDroneItem(p, 'atlas');
  r.handleDroneUse('p1', 'atlas');
  assert.equal(r.serializePlayers().p1.drone, true);
  r.resetDrones();
  assert.equal(r.serializePlayers().p1.drone, false, 'partida nueva');
});
