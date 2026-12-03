// test/helicopterServer.test.js
// El helicóptero en la sala: sin piloto cae y se daña, bajar en el aire es caer con paracaídas, derribado en el aire
// explota al tocar el suelo, y el régimen del rotor viaja en el snapshot sin pasarse del presupuesto.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { PLAYER_STATE } from '../shared/config.js';
import { S2C } from '../shared/protocol.js';
import { WorldTickEncoder, WorldTickDecoder } from '../shared/snapshotCodec.js';

function makeRoom(humans = 2) {
  const events = [];
  const io = { emit: (name, data) => events.push({ name, data }), to: () => ({ emit() {} }) };
  const room = new GameRoom(io);
  for (let i = 1; i <= humans; i++) room.addHumanPlayer({ id: `p${i}`, emit() {} }, `J${i}`);
  room.startGame({ autoFillBots: false, botCount: 0 });
  clearInterval(room.tickInterval);
  const ps = [...room.players.values()].filter((p) => !p.isBot);
  for (const p of ps) {
    p.state = PLAYER_STATE.GROUND;
    p.hp = 100;
  }
  return { room, ps, events };
}

/** El helicóptero de su helipuerto, en el aire a `h` m del suelo con el rotor a régimen. */
function airborne(room, h) {
  const heli = [...room.vehicles.values()].find((v) => v.type === 'helicopter');
  heli.y = room.map.getGroundHeightAt(heli.x, heli.z, heli.y + 1) + h;
  heli.rotor = 1;
  heli.onGround = false;
  heli.vx = heli.vy = heli.vz = heli.speed = 0;
  return heli;
}

function sit(room, p, veh, seat) {
  veh.occupants[seat] = p.id;
  p.state = PLAYER_STATE.VEHICLE;
  p.vehicleId = veh.id;
  p.seat = seat;
  room.placeInSeat(p, veh, seat);
}

const ticks = (room, n) => {
  for (let i = 0; i < n; i++) room.updateVehicles(0.05, Date.now());
};

test('el piloto se baja en vuelo: cae, se daña y no queda flotando', () => {
  const { room, ps } = makeRoom();
  const heli = airborne(room, 50);
  sit(room, ps[0], heli, 0);
  room.handleVehicleExit(ps[0].id);
  ticks(room, 200);
  const g = room.map.getGroundHeightAt(heli.x, heli.z, heli.y + 1);
  assert.equal(heli.onGround, true, 'llegó al suelo');
  assert.ok(Math.abs(heli.y - g) < 0.1);
  assert.ok(heli.hp < 1200 - 300, `el golpe lo dañó (vida ${heli.hp})`);
  assert.ok(heli.rotor < 0.05);
});

test('bajar a 40 m: el jugador cae en skydiving y puede abrir paracaídas; a 2 m sale en tierra', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const heli = airborne(room, 40);
  heli.vx = 30; // en marcha: en el aire no hay daño por bajarse rápido
  sit(room, a, heli, 2);
  room.handleVehicleExit(a.id);
  assert.equal(a.state, PLAYER_STATE.SKYDIVING);
  assert.equal(a.hp, 100);
  assert.ok(a.currentGroundClearance > 30, `altura libre ${a.currentGroundClearance}`);
  const low = airborne(room, 2);
  low.vx = 0;
  sit(room, b, low, 3);
  room.handleVehicleExit(b.id);
  assert.equal(b.state, PLAYER_STATE.GROUND);
});

test('destruido en el aire cae y explota al tocar el suelo', () => {
  const { room, ps, events } = makeRoom();
  const [a, b] = ps;
  const heli = airborne(room, 40);
  sit(room, b, heli, 1);
  a.x = heli.x + 300;
  room.damageVehicle(heli, 99999, a.id, 'explosive');
  assert.ok(heli.destroyedAt > 0);
  assert.equal(b.alive, false, 'el de dentro muere');
  assert.equal(a.kills, 1);
  assert.equal(events.filter((e) => e.name === S2C.VEHICLE_DESTROYED).length, 0, 'aún en el aire: no explota');
  ticks(room, 200);
  const boom = events.filter((e) => e.name === S2C.VEHICLE_DESTROYED);
  assert.equal(boom.length, 1, 'explota una vez');
  const g = room.map.getGroundHeightAt(heli.x, heli.z, heli.y + 1);
  assert.ok(Math.abs(boom[0].data.y - (g + 0.8)) < 1, `explota en el suelo (y ${boom[0].data.y.toFixed(1)}, suelo ${g.toFixed(1)})`);
  assert.equal(boom[0].data.r, 8);
});

test('rotor viaja en el snapshot y un helicóptero en vuelo no cuesta más que un vehículo de tierra en marcha', () => {
  const { room } = makeRoom(1);
  const heli = airborne(room, 30);
  heli.vx = 20;
  const hum = [...room.vehicles.values()].find((v) => v.type === 'hummer');
  const size = (m) => {
    let n = 0;
    const copy = {};
    for (const k in m) {
      const v = m[k];
      if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) n += v.byteLength;
      else copy[k] = v;
    }
    return n + JSON.stringify(copy).length;
  };
  const players = room.serializePlayers();
  // Coste medio por tick (fuera del fotograma clave) de mover solo `veh`
  const cost = (veh) => {
    const enc = new WorldTickEncoder();
    const dec = new WorldTickDecoder();
    let total = 0;
    let last = null;
    for (let i = 0; i < 20; i++) {
      veh.x += 1;
      veh.vx = 20;
      veh.y += 0.05;
      const rows = room.serializeVehicles().filter((r) => r.id === veh.id);
      const msg = enc.encode({ t: i * 50, interest: [], players, wildlife: null, vehicles: rows, plane: room.plane, storm: {}, aliveCount: 1, projectiles: [] });
      if (i > 0) total += size(msg);
      last = dec.decode(msg);
    }
    return { avg: total / 19, last };
  };
  const h = cost(heli);
  const g = cost(hum);
  const row = h.last.vehicles.find((v) => v.id === heli.id);
  assert.ok(row, 'el helicóptero viaja');
  assert.equal(row.rotor, 250, 'rotor a régimen = 250 (byte)');
  assert.ok(h.avg - g.avg <= 6, `helicóptero ${h.avg.toFixed(0)} B vs Hummer ${g.avg.toFixed(0)} B por tick`);
});
