// test/helicopterCombat.test.js
// Combate contra el helicóptero: blindaje (balas ×0,5, explosivos ×2), los de las bancas reciben tiros directos,
// el Javelin fija y persigue vehículos, y derribado con pasajeros mueren todos con la baja para el atacante.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { PLAYER_STATE, PLAYER_EYE_HEIGHT, WEAPONS } from '../shared/config.js';
import { seatWorldPos, VEHICLE_TYPES } from '../shared/vehicles.js';

const SKY = 300;

function makeRoom(humans = 4) {
  const io = { emit() {}, to: () => ({ emit() {} }) };
  const room = new GameRoom(io);
  for (let i = 1; i <= humans; i++) room.addHumanPlayer({ id: `p${i}`, emit() {} }, `J${i}`);
  room.startGame({ autoFillBots: false, botCount: 0, practice: true });
  clearInterval(room.tickInterval);
  const ps = [...room.players.values()].filter((p) => !p.isBot && !p.isDummy);
  for (const p of ps) {
    p.state = PLAYER_STATE.GROUND;
    p.hp = 100;
  }
  return { room, ps };
}

/** Helicóptero quieto en el cielo en (0, SKY, 0), rumbo 0; el resto de vehículos lejos. */
function skyHeli(room) {
  const h = [...room.vehicles.values()].find((v) => v.type === 'helicopter');
  Object.assign(h, { x: 0, y: SKY, z: 0, heading: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, speed: 0, rotor: 1, onGround: false });
  for (const v of room.vehicles.values()) if (v !== h) v.x += 2000;
  return h;
}

function sit(room, p, veh, seat) {
  veh.occupants[seat] = p.id;
  p.state = PLAYER_STATE.VEHICLE;
  p.vehicleId = veh.id;
  p.seat = seat;
  room.placeInSeat(p, veh, seat);
}

function shootAt(room, p, weapon, from, target) {
  p.state = PLAYER_STATE.GROUND;
  Object.assign(p, { x: from.x, y: from.y - PLAYER_EYE_HEIGHT, z: from.z, equipped: weapon, lastShotAt: 0, reloadingUntil: 0 });
  p.weapons[weapon].unlocked = true;
  p.weapons[weapon].mag = 5;
  const d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
  const len = Math.hypot(d.x, d.y, d.z);
  p.yaw = Math.atan2(d.x, d.z);
  room.executeAuthoritativeShot(p, { ...from }, { x: d.x / len, y: d.y / len, z: d.z / len }, weapon);
}

test('balas ×1 y explosivo ×2 al helicóptero', () => {
  const { room, ps } = makeRoom();
  const h = skyHeli(room);
  room.damageVehicle(h, 100, ps[0].id, 'bullet');
  assert.equal(h.hp, 1100);
  room.damageVehicle(h, 100, ps[0].id, 'explosive');
  assert.equal(h.hp, 900);
  // Un tiro de fusil a la cabina (por el morro, sin nadie dentro)
  const before = h.hp;
  shootAt(room, ps[0], 'rifle', { x: 0, y: SKY + 1.4, z: 15 }, { x: 0, y: SKY + 1.4, z: 0 });
  assert.ok(Math.abs(before - h.hp - WEAPONS.rifle.damage) <= 1, `quitó ${before - h.hp}`);
});

test('ocupantes de las bancas reciben tiros directos', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const h = skyHeli(room);
  sit(room, b, h, 2); // banca izquierda (+X)
  const s = seatWorldPos(h, VEHICLE_TYPES.helicopter, 2, { x: 0, y: 0, z: 0 });
  shootAt(room, a, 'rifle', { x: 15, y: s.y + 0.4, z: s.z }, { x: s.x, y: s.y + 0.4, z: s.z });
  assert.ok(b.hp < 100, `vida ${b.hp}`);
  assert.equal(h.hp, 1200, 'el tiro fue para él, no para el helicóptero');
});

test('Javelin fijado sobre un helicóptero lo persigue y lo alcanza', () => {
  const { room, ps } = makeRoom();
  const [a] = ps;
  const h = skyHeli(room);
  Object.assign(a, { x: 90, y: SKY, z: 0, equipped: 'javelin', lastShotAt: 0, reloadingUntil: 0 });
  a.weapons.javelin.unlocked = true;
  a.weapons.javelin.mag = 1;
  const eye = { x: a.x, y: a.y + PLAYER_EYE_HEIGHT, z: a.z };
  const tgt = { x: h.x, y: h.y + 1.2, z: h.z };
  const d = { x: tgt.x - eye.x, y: tgt.y - eye.y, z: tgt.z - eye.z };
  const len = Math.hypot(d.x, d.y, d.z);
  a.yaw = Math.atan2(d.x, d.z);
  room.handleShoot(a.id, { origin: eye, dir: { x: d.x / len, y: d.y / len, z: d.z / len }, target: tgt, lockId: h.id });
  const pr = [...room.projectiles.values()][0];
  assert.ok(pr, 'salió el misil');
  assert.equal(pr.lockId, h.id, 'fijado al helicóptero');
  // El helicóptero se mueve: el misil lo sigue
  let now = Date.now();
  for (let i = 0; i < 400 && room.projectiles.size; i++) {
    h.z += 0.6; // 12 m/s
    now += 50;
    room.updateExplosives(0.05, now);
  }
  assert.ok(h.hp < 1200, `lo alcanzó (vida ${h.hp})`);
});

test('derribado con 3 pasajeros: mueren todos y las bajas son del atacante', () => {
  const { room, ps } = makeRoom();
  const [a, b, c, d] = ps;
  const h = skyHeli(room);
  sit(room, b, h, 0);
  sit(room, c, h, 1);
  sit(room, d, h, 3);
  a.x = 500;
  room.damageVehicle(h, 99999, a.id, 'explosive');
  for (const p of [b, c, d]) assert.equal(p.alive, false, `${p.id} muere`);
  assert.equal(a.kills, 3);
  assert.ok(h.occupants.every((o) => o === null));
});

test('cabina del helicóptero: el piloto está protegido; el copiloto que dispara, expuesto', () => {
  const { room, ps } = makeRoom();
  const [a, b, c] = ps;
  const h = skyHeli(room);
  sit(room, b, h, 0); // piloto (−X)
  sit(room, c, h, 1); // copiloto (+X)
  const sp = seatWorldPos(h, VEHICLE_TYPES.helicopter, 0, { x: 0, y: 0, z: 0 });
  shootAt(room, a, 'rifle', { x: -15, y: sp.y + 0.5, z: sp.z }, { x: sp.x, y: sp.y + 0.5, z: sp.z });
  assert.equal(b.hp, 100, 'piloto protegido');
  assert.ok(h.hp < 1200, 'la cabina recibe el tiro');
  const sc = seatWorldPos(h, VEHICLE_TYPES.helicopter, 1, { x: 0, y: 0, z: 0 });
  c.lastShotAt = Date.now();
  shootAt(room, a, 'rifle', { x: 15, y: sc.y + 0.5, z: sc.z }, { x: sc.x, y: sc.y + 0.5, z: sc.z });
  assert.ok(c.hp < 100, `copiloto disparando expuesto (vida ${c.hp})`);
});
