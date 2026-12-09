// test/vehicleDamage.test.js
// Disparar desde los asientos y daño a los vehículos: blindaje del Hummer (balas ×0,4, explosivos ×2,5), tiros por
// la ventana al ocupante, el piloto de moto y el ciclista reciben los tiros, la destrucción mata a los de dentro con
// la baja para el atacante, y solo se dispara desde un asiento que lo permite y dentro de su arco.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { PLAYER_STATE, PLAYER_EYE_HEIGHT, WEAPONS } from '../shared/config.js';
import { VEHICLE_TYPES, seatWorldPos, seatCanShoot, SEATED_FEET_BELOW_SEAT } from '../shared/vehicles.js';
import { rayHitsVehicle } from '../server/room/vehicles.js';
import { generateCocoraMap } from '../shared/mapData.js';
import { TEAM_ROUND_STATE } from '../shared/teamMode.js';
import { fincaApproach } from './helpers/mapSpots.js';

// Muy por encima del mapa: nada del mundo se interpone en los disparos
const SKY = 300;

function makeRoom(humans = 3) {
  const io = { emit() {}, to: () => ({ emit() {} }) };
  const room = new GameRoom(io);
  for (let i = 1; i <= humans; i++) room.addHumanPlayer({ id: `p${i}`, emit() {} }, `J${i}`);
  room.startGame({ autoFillBots: false, botCount: 0, practice: true });
  clearInterval(room.tickInterval);
  const ps = [...room.players.values()].filter((p) => !p.isBot && !p.isDummy);
  for (const p of ps) {
    p.state = PLAYER_STATE.GROUND;
    p.onGround = true;
    p.hp = 100;
  }
  return { room, ps };
}

/** Un vehículo del tipo, quieto en el cielo en (0, SKY, 0) con rumbo 0 (+Z adelante, +X su izquierda). */
function skyVehicle(room, type) {
  const veh = [...room.vehicles.values()].find((v) => v.type === type);
  Object.assign(veh, { x: 0, y: SKY, z: 0, heading: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, speed: 0, onGround: true });
  for (const other of room.vehicles.values()) if (other !== veh) other.x += 2000; // fuera del camino
  return veh;
}

function sit(room, p, veh, seat) {
  veh.occupants[seat] = p.id;
  p.state = PLAYER_STATE.VEHICLE;
  p.vehicleId = veh.id;
  p.seat = seat;
  room.placeInSeat(p, veh, seat);
}

/** Dispara `weapon` desde los ojos de `p` (de pie en (x, z) a la altura que haga falta) hacia `target`. */
function shootAt(room, p, weapon, from, target) {
  p.state = PLAYER_STATE.GROUND;
  p.x = from.x;
  p.z = from.z;
  p.y = from.y - PLAYER_EYE_HEIGHT;
  p.equipped = weapon;
  p.weapons[weapon].unlocked = true;
  p.weapons[weapon].mag = 30;
  p.lastShotAt = 0;
  p.reloadingUntil = 0;
  const d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
  const len = Math.hypot(d.x, d.y, d.z);
  p.yaw = Math.atan2(d.x, d.z);
  room.executeAuthoritativeShot(p, { ...from }, { x: d.x / len, y: d.y / len, z: d.z / len }, weapon);
}

test('balas al Hummer ×1, explosivo ×2.5 (y la moto ×1)', () => {
  const { room, ps } = makeRoom();
  const hum = skyVehicle(room, 'hummer');
  room.damageVehicle(hum, 100, ps[0].id, 'bullet');
  assert.equal(hum.hp, 1500 - 100);
  room.damageVehicle(hum, 100, ps[0].id, 'explosive');
  assert.equal(hum.hp, 1500 - 100 - 250);
  assert.equal(hum.lastDamagerId, ps[0].id);
  // Un tiro de fusil a la carrocería (bajo las ventanas): daño del arma completo
  const before = hum.hp;
  shootAt(room, ps[0], 'rifle', { x: 12, y: SKY + 0.9, z: 1.2 }, { x: 0, y: SKY + 0.9, z: 1.2 });
  const dmg = WEAPONS.rifle.damage;
  assert.ok(Math.abs(before - hum.hp - dmg) <= 1, `quitó ${before - hum.hp} (esperado ~${dmg})`);
});

test('resistencia: tiros de rifle para hacer estallar cada vehículo', () => {
  const hits = (type) => Math.ceil(VEHICLE_TYPES[type].maxHp / (WEAPONS.rifle.damage * VEHICLE_TYPES[type].bulletMult));
  assert.ok(hits('hummer') >= 60 && hits('hummer') <= 80, `Hummer ${hits('hummer')}`);
  assert.ok(hits('helicopter') >= 45 && hits('helicopter') <= 65, `helicóptero ${hits('helicopter')}`);
  assert.ok(hits('moto') >= 12 && hits('moto') <= 20, `moto ${hits('moto')}`);
});

test('cabina blindada: la ventana protege al que no dispara; el que dispara queda expuesto', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const hum = skyVehicle(room, 'hummer');
  sit(room, b, hum, 1); // copiloto, lado derecho (−X)
  const s = seatWorldPos(hum, VEHICLE_TYPES.hummer, 1, { x: 0, y: 0, z: 0 });
  b.lastShotAt = 0;
  shootAt(room, a, 'rifle', { x: -12, y: s.y + 0.55, z: s.z }, { x: s.x, y: s.y + 0.55, z: s.z });
  assert.equal(b.hp, 100, 'el copiloto sin disparar está protegido');
  assert.ok(hum.hp < 1500, `el vidrio es del vehículo (vida ${hum.hp})`);
  // Disparando por su ventana (último tiro hace un momento): expuesto
  b.lastShotAt = Date.now();
  const hpVeh = hum.hp;
  shootAt(room, a, 'rifle', { x: -12, y: s.y + 0.55, z: s.z }, { x: s.x, y: s.y + 0.55, z: s.z });
  assert.ok(b.hp < 100, `el copiloto que dispara recibe el tiro (vida ${b.hp})`);
  assert.equal(hum.hp, hpVeh, 'ese tiro no es del vehículo');
  // Hace 2 s que no dispara: otra vez protegido
  b.hp = 100;
  b.lastShotAt = Date.now() - 2000;
  shootAt(room, a, 'rifle', { x: -12, y: s.y + 0.55, z: s.z }, { x: s.x, y: s.y + 0.55, z: s.z });
  assert.equal(b.hp, 100);
  // Desde arriba (techo) el que va dentro no recibe nada y el Hummer sí
  b.hp = 100;
  shootAt(room, a, 'rifle', { x: s.x, y: SKY + 12, z: s.z + 0.01 }, { x: s.x, y: SKY, z: s.z });
  assert.equal(b.hp, 100, 'el techo protege');
  assert.ok(hum.hp < 1500, 'el techo es del vehículo');
  // El rayo directo a la caja: ventana del asiento
  const hit = rayHitsVehicle(hum, { x: -12, y: s.y + 0.55, z: s.z }, { x: 1, y: 0, z: 0 }, 50);
  assert.equal(hit?.window, 1);
});

test('moto: el piloto recibe los tiros', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const moto = skyVehicle(room, 'moto');
  sit(room, b, moto, 0);
  shootAt(room, a, 'rifle', { x: 12, y: b.y + 1.1, z: b.z }, { x: b.x, y: b.y + 1.1, z: b.z });
  assert.ok(b.hp < 100, `piloto ${b.hp}`);
  assert.equal(moto.hp, VEHICLE_TYPES.moto.maxHp);
  // Bajo el piloto, al motor: la moto
  shootAt(room, a, 'rifle', { x: 12, y: SKY + 0.55, z: 0.1 }, { x: 0, y: SKY + 0.55, z: 0.1 });
  assert.ok(moto.hp < VEHICLE_TYPES.moto.maxHp, 'el motor es de la moto');
});

test('bici: sin vida, el tiro va al ciclista', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const bike = skyVehicle(room, 'bicycle');
  sit(room, b, bike, 0);
  shootAt(room, a, 'rifle', { x: 12, y: SKY + 0.7, z: bike.z }, { x: 0, y: SKY + 0.7, z: bike.z });
  assert.ok(b.hp < 100, `ciclista ${b.hp}`);
  assert.equal(room.damageVehicle(bike, 100, a.id, 'bullet'), 0, 'la bici no tiene vida');
  assert.equal(bike.destroyedAt, 0);
});

test('destrucción: explosión mata a los de dentro y la baja es del atacante', () => {
  const { room, ps } = makeRoom();
  const [a, b, c] = ps;
  const hum = skyVehicle(room, 'hummer');
  sit(room, b, hum, 2);
  // c, de pie a 3 m (sobre una plataforma imaginaria: no se mueve), recibe la onda
  c.x = 3.2;
  c.y = SKY;
  c.z = 0;
  a.x = 200;
  a.y = SKY;
  room.damageVehicle(hum, 5000, a.id, 'explosive');
  assert.ok(hum.destroyedAt > 0, 'destruido');
  assert.equal(hum.hp, 0);
  assert.equal(b.alive, false, 'el de dentro muere');
  assert.equal(b.state, PLAYER_STATE.DEAD);
  assert.equal(hum.occupants[2], null, 'asiento libre');
  assert.equal(a.kills, 1, 'la baja es de quien lo destruyó');
  assert.ok(c.hp < 100, `la explosión alcanza a 3 m (vida ${c.hp})`);
  // Destruido: no se sube ni recibe más daño
  assert.equal(room.damageVehicle(hum, 100, a.id, 'bullet'), 0);
  c.hp = 100;
  c.x = hum.x + 1.5;
  c.y = hum.y;
  assert.equal(room.handleVehicleEnter(c.id, hum.id), false);
});

test('pasajero fuera de su arco no dispara; conductor nunca', () => {
  const t = VEHICLE_TYPES.hummer;
  // Rumbo 0: el copiloto (asiento 1, ventana a −X) dispara hacia −X y hasta ±100° de ahí
  const toRight = Math.atan2(-1, 0);
  assert.equal(seatCanShoot(t, 1, 0, toRight, 0), true);
  assert.equal(seatCanShoot(t, 1, 0, toRight + 1.6, 0), true, '92° de la ventana');
  assert.equal(seatCanShoot(t, 1, 0, toRight + 1.9, 0), false, '109°: no');
  assert.equal(seatCanShoot(t, 1, 0, toRight, 0.7), false, 'muy arriba');
  assert.equal(seatCanShoot(t, 1, 0, toRight, -0.6), false, 'muy abajo');
  assert.equal(seatCanShoot(t, 0, 0, Math.atan2(1, 0), 0), false, 'conductor nunca');
  assert.equal(seatCanShoot(VEHICLE_TYPES.moto, 0, 0, 0, 0), false, 'piloto de moto tampoco');
  assert.equal(seatCanShoot(VEHICLE_TYPES.moto, 1, 0, Math.atan2(-1, 0), 0), true, 'el de atrás de la moto sí');

  // En la sala: el conductor no gasta bala; el pasajero dentro de su arco sí, fuera no
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const hum = skyVehicle(room, 'hummer');
  sit(room, a, hum, 0);
  sit(room, b, hum, 1);
  for (const p of [a, b]) {
    p.equipped = 'rifle';
    p.weapons.rifle.unlocked = true;
    p.weapons.rifle.mag = 10;
    p.lastShotAt = 0;
  }
  const eye = (p) => ({ x: p.x, y: p.y + 1.25, z: p.z });
  room.handleShoot(a.id, { origin: eye(a), dir: { x: 1, y: 0, z: 0 } });
  assert.equal(a.weapons.rifle.mag, 10, 'conductor: no dispara');
  b.yaw = toRight;
  room.handleShoot(b.id, { origin: eye(b), dir: { x: -1, y: 0, z: 0 } });
  assert.equal(b.weapons.rifle.mag, 9, 'copiloto por su ventana: dispara');
  b.lastShotAt = 0;
  b.yaw = Math.atan2(1, 0);
  room.handleShoot(b.id, { origin: eye(b), dir: { x: 1, y: 0, z: 0 } });
  assert.equal(b.weapons.rifle.mag, 9, 'copiloto hacia la otra ventana (180°): no');
  assert.equal(SEATED_FEET_BELOW_SEAT, 0.5);
});

// ------------------------------------------------------------------ Tarea 11: choques, atropellos y enderezar

test('atropello a 15 m/s hace daño y empuja', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const moto = skyVehicle(room, 'moto');
  sit(room, a, moto, 0);
  moto.vz = 15;
  moto.speed = 15;
  // b, de pie justo delante de la rueda
  b.x = 0;
  b.y = SKY;
  b.z = 1.05;
  b.vx = b.vz = 0;
  room.vehicleCollisions(Date.now());
  assert.equal(b.hp, 100 - (15 - 4) * 9, `vida ${b.hp}`);
  assert.ok(Math.hypot(b.vx, b.vz) > 5, `lanzado (v ${Math.hypot(b.vx, b.vz).toFixed(1)})`);
  assert.ok(Math.abs(b.x) >= 0.4 + 0.38, 'fuera de la carrocería, a un lado');
  // En el mismo instante no vuelve a contar
  b.x = 0;
  b.z = 1.05;
  room.vehicleCollisions(Date.now());
  assert.equal(b.hp, 100 - 99);
  // Despacio (3 m/s) solo empuja
  const { room: r2, ps: q } = makeRoom();
  const m2 = skyVehicle(r2, 'moto');
  sit(r2, q[0], m2, 0);
  m2.vz = 3;
  Object.assign(q[1], { x: 0, y: SKY, z: 1.05, vx: 0, vz: 0 });
  r2.vehicleCollisions(Date.now());
  assert.equal(q[1].hp, 100);
  assert.ok(q[1].z > 1.05);
});

test('correr contra un vehículo parado no duele (solo aparta)', () => {
  const { room, ps } = makeRoom();
  const [, b] = ps;
  const bike = skyVehicle(room, 'bicycle');
  Object.assign(b, { x: 0, y: SKY, z: 0.75, vx: 0, vz: -8 });
  room.vehicleCollisions(Date.now());
  assert.equal(b.hp, 100);
  assert.ok(b.z > 0.75);
  assert.equal(bike.vx + bike.vz, 0);
});

test('aliado no recibe daño (modo Equipos)', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  room.teamMatch = { config: { friendlyFire: true }, roundState: TEAM_ROUND_STATE.FIGHTING };
  a.team = 'A';
  b.team = 'A';
  const hum = skyVehicle(room, 'hummer');
  sit(room, a, hum, 0);
  hum.vz = 18;
  Object.assign(b, { x: 0, y: SKY, z: 2.6, vx: 0, vz: 0 });
  room.vehicleCollisions(Date.now());
  assert.equal(b.hp, 100);
  assert.ok(Math.hypot(b.x, b.z - 1.5) >= 1.1 + 0.38 - 1e-6, 'pero lo aparta');
});

test('dos vehículos no se atraviesan (y el choque daña a los dos)', () => {
  const { room } = makeRoom();
  const [h1, h2] = [...room.vehicles.values()].filter((v) => v.type === 'hummer');
  for (const v of room.vehicles.values()) if (v !== h1 && v !== h2) v.x += 2000;
  Object.assign(h1, { x: 0, y: SKY, z: 0, heading: 0, vx: 0, vz: 10, speed: 10 });
  Object.assign(h2, { x: 0, y: SKY, z: 4, heading: Math.PI, vx: 0, vz: -10, speed: 10 });
  room.vehicleCollisions(Date.now());
  assert.ok(h2.z - h1.z >= 4.39, `separados ${(h2.z - h1.z).toFixed(2)} m (frentes de 1,1 m de radio a 1,5 m del centro)`);
  assert.ok(h2.vz - h1.vz >= 0, 'ya no se acercan');
  const dmg = (20 - 6) * 18;
  assert.ok(Math.abs(1500 - h1.hp - dmg) < 1 && Math.abs(1500 - h2.hp - dmg) < 1, `${h1.hp} / ${h2.hp}`);
});

test('choque fuerte contra una casa daña el vehículo', () => {
  const { room, ps } = makeRoom();
  const [a] = ps;
  room.map = generateCocoraMap(7);
  // A toda velocidad contra una finca destructible, por un carril libre de 45 m
  const lane = fincaApproach(room.map);
  const hum = [...room.vehicles.values()].find((v) => v.type === 'hummer');
  for (const v of room.vehicles.values()) if (v !== hum) v.x += 2000;
  Object.assign(hum, { x: lane.x, y: room.map.getGroundHeightAt(lane.x, lane.z, 99), z: lane.z, heading: lane.heading, vx: 0, vz: 0, speed: 0, pitch: 0, roll: 0 });
  sit(room, a, hum, 0);
  a.inputQueue = [];
  for (let i = 1; i <= 360; i++) a.inputQueue.push({ seq: i, moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 });
  for (let k = 0; k < 140 && a.inputQueue.length; k++) room.runQueuedInputSteps(a);
  assert.ok(hum.hp < 1500, `vida ${hum.hp.toFixed(0)}`);
});

test('enderezar con 6 avisos; si se aleja, se reinicia', () => {
  const { room, ps } = makeRoom();
  const [a] = ps;
  const moto = [...room.vehicles.values()].find((v) => v.type === 'moto');
  moto.flipped = true;
  moto.roll = 1.6;
  a.x = moto.x + Math.cos(moto.heading) * 1.2;
  a.z = moto.z - Math.sin(moto.heading) * 1.2;
  a.y = moto.y;
  let t = 1000000;
  for (let i = 0; i < 5; i++) assert.equal(room.handleVehicleFlip(a.id, moto.id, (t += 250)), false);
  // Se aleja: el siguiente aviso no cuenta y vuelve a empezar
  const near = { x: a.x, z: a.z };
  a.x += 10;
  assert.equal(room.handleVehicleFlip(a.id, moto.id, (t += 250)), false);
  a.x = near.x;
  for (let i = 0; i < 5; i++) assert.equal(room.handleVehicleFlip(a.id, moto.id, (t += 250)), false, `aviso ${i + 1} tras volver`);
  assert.equal(room.handleVehicleFlip(a.id, moto.id, (t += 250)), true, 'el sexto seguido la endereza');
  assert.equal(moto.flipped, false);
});

test('atropello lanza a un lado y no arrastra (víctima en la línea central)', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const moto = skyVehicle(room, 'moto');
  sit(room, a, moto, 0);
  moto.vz = 15;
  moto.speed = 15;
  Object.assign(b, { x: 0, y: SKY, z: 1.05, vx: 0, vz: 0 });
  const t0 = Date.now();
  room.vehicleCollisions(t0);
  const side = 0.4 + 0.38; // radio del círculo + radio del jugador
  assert.ok(Math.abs(b.x) >= side, `fuera de la trayectoria (x ${b.x.toFixed(2)})`);
  assert.ok(Math.abs(b.vx) >= 3, `lanzado de lado (vx ${b.vx.toFixed(1)})`);
  assert.equal(b.hp, 100 - (15 - 4) * 9);
  // La moto sigue y la víctima no va pegada delante
  for (let i = 1; i <= 10; i++) {
    moto.z += moto.vz * 0.05;
    b.x += b.vx * 0.05;
    b.z += b.vz * 0.05;
    room.vehicleCollisions(t0 + i * 50);
  }
  assert.ok(b.z < moto.z, `la moto la deja atrás (víctima z ${b.z.toFixed(1)}, moto z ${moto.z.toFixed(1)})`);
  assert.equal(b.hp, 100 - (15 - 4) * 9, 'un solo golpe');
});

test('atropello a un animal: daño, lanzado y fuera del cuerpo', () => {
  const { room, ps } = makeRoom();
  const hum = skyVehicle(room, 'hummer');
  sit(room, ps[0], hum, 0);
  hum.vz = 15;
  hum.speed = 15;
  const animal = [...room.wildlife.values()][0];
  assert.ok(animal, 'hay fauna en la partida');
  Object.assign(animal, { x: 0, y: SKY, z: 2.6, vx: 0, vz: 0, alive: true, hp: 500, maxHp: 500 });
  room.vehicleCollisions(Date.now());
  assert.equal(animal.hp, 500 - (15 - 4) * 9);
  const d = Math.min(...[1.5, 0.5, -0.5, -1.5].map((cz) => Math.hypot(animal.x, animal.z - cz)));
  assert.ok(d >= 1.1 + animal.radius - 1e-6, `fuera de la carrocería (d ${d.toFixed(2)})`);
});

test('cabina blindada: el conductor nunca queda expuesto y la ventana vacía daña el vehículo', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const hum = skyVehicle(room, 'hummer');
  sit(room, b, hum, 0); // conductor, lado izquierdo (+X)
  b.lastShotAt = Date.now();
  const s = seatWorldPos(hum, VEHICLE_TYPES.hummer, 0, { x: 0, y: 0, z: 0 });
  shootAt(room, a, 'rifle', { x: 12, y: s.y + 0.55, z: s.z }, { x: s.x, y: s.y + 0.55, z: s.z });
  assert.equal(b.hp, 100, 'el conductor no recibe tiros');
  assert.ok(hum.hp < 1500, 'el vehículo sí');
  // Ventana trasera derecha, sin nadie: el vehículo
  const hp0 = hum.hp;
  const r = seatWorldPos(hum, VEHICLE_TYPES.hummer, 3, { x: 0, y: 0, z: 0 });
  shootAt(room, a, 'rifle', { x: -12, y: r.y + 0.55, z: r.z }, { x: r.x, y: r.y + 0.55, z: r.z });
  assert.ok(hum.hp < hp0, `ventana vacía: daña el vehículo (vida ${hum.hp})`);
});
