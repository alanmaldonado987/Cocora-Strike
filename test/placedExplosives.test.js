// Explosivos colocados (tarea 17): Claymore plantada con sensor de línea y daño dirigido; C4 que se pega y se detona con
// el detonador. Reglas del servidor (server/room/placedExplosives.js) y lógica pura (shared/placedExplosives.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXPLOSIVES, THROWABLE_WEAPON_ID, getWaterDepthAt } from '../shared/mapData.js';
import { WorldTickEncoder, WorldTickDecoder, KEYFRAME_TICKS } from '../shared/snapshotCodec.js';
import { GameRoom } from '../server/gameRoom.js';
import {
  plantSpot,
  sensorEnd,
  sensorCrossed,
  claymoreDamageFactor,
  plantedLimit,
  packPlaced,
  unpackPlaced,
  ORPHAN_C4_MS,
  PRACTICE_PLANTED_CAP,
  DETONATOR_MIN_EQUIP_MS
} from '../shared/placedExplosives.js';
import { C2S, S2C } from '../shared/protocol.js';
import { sanitizers, RATE_LIMITS } from '../server/validation.js';

const CLAYMORE = 'glb:landmine';
const C4 = 'v2:bomba-mochila';

function makeRoom({ bots = 1, practice = false } = {}) {
  const events = [];
  const io = {
    emit(ev, payload) {
      events.push({ ev, payload });
    },
    to() {
      return { emit() {} };
    }
  };
  const room = new GameRoom(io);
  room.addHumanPlayer({ id: 'p1', emit(ev, payload) { events.push({ ev, payload, to: 'p1' }); } }, 'Tester');
  room.startGame({ autoFillBots: bots > 0, botCount: bots, botDifficulty: 'easy', practice });
  const p = room.players.get('p1');
  return { room, p, events };
}

function placeAt(entity, room, x, z) {
  entity.x = x;
  entity.z = z;
  entity.y = room.map.getTerrainHeightAt(x, z);
  entity.state = 'ground';
  entity.onGround = true;
  entity.alive = true;
  entity.vx = 0;
  entity.vz = 0;
}

// Claro plano, seco y sin obstáculos de x-4 a x+10 (la Claymore mira a +X: yaw = PI/2)
function findFlat(room) {
  for (let x = -260; x <= 260; x += 5) {
    for (let z = -260; z <= 260; z += 5) {
      const h0 = room.map.getTerrainHeightAt(x, z);
      let ok = true;
      for (let dx = -4; dx <= 10 && ok; dx += 1) {
        for (let dz = -3; dz <= 3 && ok; dz += 1) {
          if (Math.abs(room.map.getTerrainHeightAt(x + dx, z + dz) - h0) > 0.3) ok = false;
          if (getWaterDepthAt(room.map, x + dx, z + dz) > 0) ok = false;
        }
      }
      if (!ok || Math.abs(room.map.getFloorBelowY(x + 4, h0 + 3, z) - h0) >= 0.2) continue;
      let clear = true;
      for (let dz = -3; dz <= 3 && clear; dz += 1.5) {
        if (room.map.colliders.querySegmentXZ(x - 4, z + dz, x + 10, z + dz).some((c) => c.enabled !== false)) clear = false;
      }
      if (clear) return { x, z };
    }
  }
  throw new Error('no hay claro plano');
}

const placedOf = (room, type, owner = 'p1') => [...room.projectiles.values()].filter((pr) => pr.placed && pr.type === type && pr.owner === owner);
const DOWN = { x: 0.45 / Math.hypot(0.45, 1), y: -1 / Math.hypot(0.45, 1), z: 0 }; // al suelo, ~0.75 m delante
const eye = (p) => ({ x: p.x, y: p.y + 1.6, z: p.z });
const stillBot = (room) => {
  const bot = [...room.players.values()].find((q) => q.isBot);
  bot.ai = null;
  bot.hp = 100;
  bot.armor = 0;
  return bot;
};
/** Avanza la sala solo en lo de los explosivos (pasos de 50 ms). */
function run(room, from, ms) {
  let t = from;
  for (; t <= from + ms; t += 50) room.updateExplosives(0.05, t);
  return t;
}
function giveC4(room, p, n = 3) {
  room.givePracticeThrowables(p, C4);
  p.throwables = { ...p.throwables, [C4]: n };
  // El C4 en mano desde hace rato (el detonador exige tenerlo en mano: handleDetonate)
  p.equipped = THROWABLE_WEAPON_ID;
  p.equippedAt = 0;
}
function giveClaymore(room, p, n = 2) {
  room.givePracticeThrowables(p, CLAYMORE);
  p.throwables = { ...p.throwables, [CLAYMORE]: n };
}

// ------------------------------------------------------------------ lógica pura

test('colocados: plantSpot pone la Claymore ~1 m delante en suelo firme', () => {
  const probe = { floorAt: () => 0, water: () => false, clear: () => true };
  const s = plantSpot({ x: 0, y: 0, z: 0 }, Math.PI / 2, probe);
  assert.equal(s.fallback, false);
  assert.ok(s.x > 0.8 && s.x < 1.2 && Math.abs(s.z) < 1e-6, `delante en +X: ${s.x}, ${s.z}`);
});

test('colocados: plantSpot rechaza agua, barranco y pared y acaba a los pies', () => {
  const feet = { x: 0, y: 5, z: 0 };
  // Agua delante: a los pies
  let s = plantSpot(feet, 0, { floorAt: () => 5, water: (x, z) => z > 0.4, clear: () => true });
  assert.equal(s.fallback, true);
  assert.ok(s.z > 0 && s.z <= 0.4 && s.y === 5);
  // Barranco (el suelo cae 3 m a partir de 0.7 m): la más cercana que no cae
  s = plantSpot(feet, 0, { floorAt: (x, y, z) => (z > 0.7 ? 2 : 5), water: () => false, clear: () => true });
  assert.ok(s.fallback || s.dist < 0.7, `no debe quedar en el barranco (${s.dist})`);
  // Cuesta fuerte (rampa del 150 %): a los pies
  s = plantSpot(feet, 0, { floorAt: (x, y, z) => 5 + 1.5 * z, water: () => false, clear: () => true });
  assert.equal(s.fallback, true);
  // Pared en medio: a los pies
  s = plantSpot(feet, 0, { floorAt: () => 5, water: () => false, clear: () => false });
  assert.equal(s.fallback, true);
});

test('colocados: el sensor se cruza con el cuerpo barrido, no al lado ni por encima', () => {
  const s = sensorEnd({ x: 0, y: 0, z: 0, yaw: 0 }, 3.5, 0.3, { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 });
  assert.ok(Math.abs(s.bz - 3.6) < 1e-6 && Math.abs(s.ay - 0.3) < 1e-6);
  // Quieto sobre la línea
  assert.equal(sensorCrossed(s, 0.1, 2, 0.1, 2, 0, 1.8), true);
  // A 1.5 m al lado (la mina vieja de radio 1.6 sí explotaba)
  assert.equal(sensorCrossed(s, 1.5, 1, 1.5, 1.2, 0, 1.8), false);
  // Cruza de lado a lado entre dos ticks (de x=-0.8 a x=0.8): sí
  assert.equal(sensorCrossed(s, -0.8, 2, 0.8, 2, 0, 1.8), true);
  // Por delante del final de la línea: no
  assert.equal(sensorCrossed(s, -0.8, 4.4, 0.8, 4.4, 0, 1.8), false);
  // Muy por encima (en un balcón): no
  assert.equal(sensorCrossed(s, 0, 2, 0, 2, 2.5, 1.8), false);
});

test('colocados: en cuesta el sensor sigue la pendiente (inclinado), no se corta contra el suelo', () => {
  // Sube 0.5 m en 3.5 m: el final queda a 0.3 m sobre el suelo de allí
  const s = sensorEnd({ x: 0, y: 0, z: 0, yaw: 0, sensorSlope: 0.5 / 3.5 }, 3.5, 0.3, { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 });
  assert.ok(Math.abs(s.by - s.ay - 0.5) < 1e-6, 'sube 0.5 m');
  // Alguien que cruza al final, con los pies a 0.45 m (cuesta arriba): sí
  assert.equal(sensorCrossed(s, -0.8, 3.4, 0.8, 3.4, 0.45, 1.8), true);
  // Cerca del principio, con los pies a 0.6 m: la línea pasa por debajo de sus pies (0.34 m): no
  assert.equal(sensorCrossed(s, -0.8, 0.3, 0.8, 0.3, 0.6, 1.8), false);
});

test('colocados: el daño de la Claymore va al cono de delante y poco detrás', () => {
  const cfg = EXPLOSIVES[CLAYMORE];
  const yaw = 0; // mira a +Z
  const front = claymoreDamageFactor(cfg, yaw, 0, 3, 3);
  const edge = claymoreDamageFactor(cfg, yaw, Math.sin(0.45) * 3, Math.cos(0.45) * 3, 3); // 26° del eje
  const side = claymoreDamageFactor(cfg, yaw, 3, 0, 3);
  const back = claymoreDamageFactor(cfg, yaw, 0, -3, 3);
  const backNear = claymoreDamageFactor(cfg, yaw, 0, -1, 1);
  const far = claymoreDamageFactor(cfg, yaw, 0, cfg.radius + 0.5, cfg.radius + 0.5);
  assert.ok(front > 0.5, `delante ${front}`);
  assert.ok(edge > 0.5, `borde del cono ${edge}`);
  assert.equal(side, 0);
  assert.equal(back, 0);
  assert.ok(backNear > 0 && backNear < 0.4, `rebufo ${backNear}`);
  assert.equal(far, 0);
  // Daño máximo parecido al de antes (135)
  assert.ok(cfg.damage >= 120 && cfg.damage <= 150);
  assert.ok(cfg.radius >= 5 && cfg.radius <= 7 && cfg.coneDeg >= 50 && cfg.coneDeg <= 70);
});

test('colocados: límites por jugador y práctica', () => {
  assert.equal(plantedLimit(EXPLOSIVES[CLAYMORE], false), 2);
  assert.equal(plantedLimit(EXPLOSIVES[C4], false), 3);
  assert.equal(plantedLimit(EXPLOSIVES[C4], true), PRACTICE_PLANTED_CAP);
  assert.ok(!EXPLOSIVES[C4].fuseMs, 'el C4 no tiene mecha');
  assert.equal(EXPLOSIVES[C4].remote, true);
});

test('colocados: packPlaced / unpackPlaced ida y vuelta', () => {
  const pr = { id: 7, type: CLAYMORE, x: 1.234, y: 2.5, z: -3, nx: 0, ny: 1, nz: 0, yaw: 1.2345, mine: true, armedAt: 10, sensorLen: 3.456, owner: 'p1' };
  const u = unpackPlaced(packPlaced(pr, 20));
  assert.equal(u.id, 7);
  assert.equal(u.type, CLAYMORE);
  assert.equal(u.x, 1.23);
  assert.equal(u.armed, true);
  assert.equal(u.sensorLen, 3.46);
  assert.equal(u.owner, 'p1');
  assert.equal(u.vehicleId, null);
  const onVeh = unpackPlaced(packPlaced({ ...pr, mine: false, vehicleId: 'v1', lx: 0.5, ly: 1, lz: -1, lnx: 0, lny: 1, lnz: 0 }, 0));
  assert.equal(onVeh.vehicleId, 'v1');
  assert.equal(onVeh.x, 0);
  assert.equal(onVeh.lz, -1);
});

// ------------------------------------------------------------------ Claymore en la sala

test('Claymore: se planta delante mirando a donde se mira (no vuela) y gasta una', () => {
  const { room, p } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveClaymore(room, p, 2);
    const now = Date.now();
    assert.equal(room.throwExplosive(p, eye(p), { x: 1, y: -0.2, z: 0 }, now), true);
    assert.equal(p.throwables[CLAYMORE], 1);
    const [m] = placedOf(room, CLAYMORE);
    assert.ok(m, 'quedó plantada');
    assert.equal(m.resting, true);
    const d = Math.hypot(m.x - p.x, m.z - p.z);
    assert.ok(d >= 0.75 && d <= 1.25, `a ${d} m`);
    assert.ok(m.x > p.x, 'delante (+X)');
    assert.ok(Math.abs(m.y - room.map.getTerrainHeightAt(m.x, m.z)) < 0.1, 'en el suelo');
    assert.ok(Math.abs(m.yaw - Math.PI / 2) < 0.05, `mira a +X (${m.yaw})`);
    assert.ok(m.sensorLen >= 3 && m.sensorLen <= 4, `sensor ${m.sensorLen}`);
    assert.equal(room.serializeProjectiles().length, 0, 'no viaja como proyectil en vuelo');
    assert.equal(room.serializePlaced().length, 1);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('Claymore: explota cuando un enemigo cruza la línea; no al lado, ni antes de armarse, ni con el dueño', () => {
  const { room, p, events } = makeRoom({ bots: 1 });
  try {
    const bot = stillBot(room);
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    placeAt(bot, room, c.x + 2, c.z + 3); // lejos de la línea
    giveClaymore(room, p, 2);
    const now = Date.now();
    room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now);
    const [m] = placedOf(room, CLAYMORE);
    const lineX = m.x + 1.5;
    // Antes de armarse: el bot pasa por la línea y no pasa nada
    placeAt(bot, room, lineX, c.z);
    run(room, now, 400);
    assert.ok(room.projectiles.has(m.id), 'sin armar no explota');
    placeAt(bot, room, lineX, c.z + 3);
    let t = run(room, now + 450, 1600);
    assert.ok(m.armedAt <= t, 'armada');
    // Al lado de la línea (1.2 m): nada (la mina vieja explotaba a 1.6 m)
    placeAt(bot, room, lineX, c.z + 1.2);
    t = run(room, t, 200);
    assert.ok(room.projectiles.has(m.id), 'al lado no explota');
    // El dueño la cruza: nada
    placeAt(p, room, lineX, c.z + 1);
    room.updateExplosives(0.05, (t += 50));
    placeAt(p, room, lineX, c.z - 1);
    room.updateExplosives(0.05, (t += 50));
    assert.ok(room.projectiles.has(m.id), 'el dueño pasa sin que explote');
    // Lejos del cono para que el dueño no reciba daño
    placeAt(p, room, c.x - 3, c.z);
    room.updateExplosives(0.05, (t += 50));
    // El enemigo la cruza de un tick al siguiente (sin pisarla en ninguno de los dos)
    placeAt(bot, room, lineX, c.z + 0.6);
    room.updateExplosives(0.05, (t += 50));
    assert.ok(room.projectiles.has(m.id));
    placeAt(bot, room, lineX, c.z - 0.6);
    room.updateExplosives(0.05, (t += 50));
    assert.equal(room.projectiles.has(m.id), false, 'explotó al cruzarla');
    assert.ok(events.some((e) => e.ev === 'explosion' && e.payload.type === CLAYMORE));
    assert.ok(bot.hp < 100, `el enemigo recibe daño (hp ${bot.hp})`);
    assert.equal(p.hp, p.maxHp, 'el dueño detrás no');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('Claymore: un compañero de equipo la cruza sin que explote', () => {
  const { room, p } = makeRoom({ bots: 1 });
  try {
    const bot = stillBot(room);
    p.team = 'A';
    bot.team = 'A';
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    placeAt(bot, room, c.x, c.z + 4);
    giveClaymore(room, p, 1);
    const now = Date.now();
    room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now);
    const [m] = placedOf(room, CLAYMORE);
    let t = run(room, now, 1700);
    placeAt(bot, room, m.x + 1.5, m.z);
    t = run(room, t, 200);
    assert.ok(room.projectiles.has(m.id), 'el aliado no la activa');
    bot.team = 'B';
    run(room, t, 100);
    assert.equal(room.projectiles.has(m.id), false, 'un enemigo sí');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('Claymore: daño dirigido en la sala (delante sí, detrás no)', () => {
  const { room, p } = makeRoom({ bots: 2 });
  try {
    const bots = [...room.players.values()].filter((q) => q.isBot);
    for (const b of bots) {
      b.ai = null;
      b.hp = 100;
      b.armor = 0;
    }
    const [front, back] = bots;
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveClaymore(room, p, 1);
    const now = Date.now();
    room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now);
    const [m] = placedOf(room, CLAYMORE);
    placeAt(p, room, c.x - 8, c.z); // el dueño lejos
    placeAt(front, room, m.x + 3.2, m.z + 0.2);
    placeAt(back, room, m.x - 2.5, m.z);
    room.detonate(m, now + 100);
    assert.ok(front.hp < 60, `delante a 3 m: mucho daño (hp ${front.hp})`);
    assert.equal(back.hp, 100, 'detrás a 2.5 m: nada');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('Claymore: máximo plantadas por jugador (la más vieja se retira) y la práctica no gasta', () => {
  const { room, p } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveClaymore(room, p, 3);
    const now = Date.now();
    const ids = [];
    for (let i = 0; i < 3; i++) {
      p.z = c.z + i - 1;
      room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now + i * 1000);
      ids.push(placedOf(room, CLAYMORE).map((m) => m.id).sort((a, b) => b - a)[0]);
    }
    const left = placedOf(room, CLAYMORE).map((m) => m.id);
    assert.equal(left.length, 2);
    assert.ok(!left.includes(ids[0]), 'la primera se retiró');
  } finally {
    clearInterval(room.tickInterval);
  }
  const pr = makeRoom({ bots: 0, practice: true });
  try {
    const c = findFlat(pr.room);
    placeAt(pr.p, pr.room, c.x, c.z);
    giveClaymore(pr.room, pr.p, EXPLOSIVES[CLAYMORE].maxCarry);
    pr.room.throwExplosive(pr.p, eye(pr.p), { x: 1, y: 0, z: 0 }, Date.now());
    assert.equal(pr.p.throwables[CLAYMORE], EXPLOSIVES[CLAYMORE].maxCarry, 'en la práctica vuelve a la mochila');
  } finally {
    clearInterval(pr.room.tickInterval);
  }
});

test('Claymore: otra explosión cerca la hace estallar (cadena)', () => {
  const { room, p, events } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveClaymore(room, p, 1);
    const now = Date.now();
    room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now);
    const [m] = placedOf(room, CLAYMORE);
    room.applyBlast(m.x + 1, m.y, m.z, EXPLOSIVES['v2:granada-fragmentacion'], null, now + 10);
    run(room, now + 20, 400);
    assert.equal(room.projectiles.has(m.id), false);
    assert.ok(events.some((e) => e.ev === 'explosion' && e.payload.type === CLAYMORE));
  } finally {
    clearInterval(room.tickInterval);
  }
});

// ------------------------------------------------------------------ C4

test('C4: cerca del suelo se pega donde se pone, plano contra la superficie, y no explota solo', () => {
  const { room, p, events } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveC4(room, p, 2);
    const now = Date.now();
    // Mirando al suelo delante: a 1.3 m del ojo
    assert.equal(room.throwExplosive(p, eye(p), DOWN, now), true);
    const [k] = placedOf(room, C4);
    assert.ok(k, 'pegado');
    assert.equal(k.stuck, true);
    assert.ok(k.ny > 0.9, `normal hacia arriba (${k.ny})`);
    assert.ok(Math.abs(k.y - room.map.getTerrainHeightAt(k.x, k.z)) < 0.1, 'sobre el suelo');
    assert.ok(Math.hypot(k.x - p.x, k.z - p.z) < 1.2, 'donde se puso');
    run(room, now, 60_000);
    assert.ok(room.projectiles.has(k.id), 'sin mecha: no explota solo');
    assert.ok(!events.some((e) => e.ev === 'explosion'));
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('C4: lanzado vuela y se queda pegado donde cae', () => {
  const { room, p } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveC4(room, p, 1);
    const now = Date.now();
    room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now);
    assert.equal(placedOf(room, C4).length, 0, 'aún en el aire');
    assert.equal(room.serializeProjectiles().length, 1);
    run(room, now, 3000);
    const [k] = placedOf(room, C4);
    assert.ok(k, 'se pegó al caer');
    assert.ok(k.x - p.x > 2, `a unos metros (${(k.x - p.x).toFixed(2)})`);
    assert.ok(k.ny > 0.8);
    assert.equal(room.serializeProjectiles().length, 0);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('C4: pegado a un vehículo se mueve con él', () => {
  const { room, p } = makeRoom({ bots: 0 });
  try {
    const veh = [...room.vehicles.values()].find((v) => v.type === 'hummer') || [...room.vehicles.values()][0];
    assert.ok(veh, 'hay vehículos');
    // En un claro, quieto y recto; el jugador junto a su costado (+X local), mirándolo
    const c = findFlat(room);
    Object.assign(veh, { x: c.x + 2.4, z: c.z, y: room.map.getTerrainHeightAt(c.x + 2.4, c.z), heading: 0, pitch: 0, roll: 0 });
    placeAt(p, room, c.x, c.z);
    const to = { x: veh.x - p.x, y: veh.y + 0.9 - (p.y + 1.6), z: veh.z - p.z };
    const len = Math.hypot(to.x, to.y, to.z);
    giveC4(room, p, 1);
    const now = Date.now();
    room.throwExplosive(p, eye(p), { x: to.x / len, y: to.y / len, z: to.z / len }, now);
    const [k] = placedOf(room, C4);
    assert.ok(k, 'pegado');
    assert.equal(k.vehicleId, veh.id);
    const dx0 = k.x - veh.x;
    const dz0 = k.z - veh.z;
    veh.x += 5;
    veh.z -= 3;
    room.updateExplosives(0.05, now + 50);
    assert.ok(Math.abs(k.x - veh.x - dx0) < 1e-6 && Math.abs(k.z - veh.z - dz0) < 1e-6, 'sigue al vehículo');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('C4: el detonador del dueño hace estallar todas sus cargas (y solo las suyas)', () => {
  const { room, p, events } = makeRoom({ bots: 1 });
  try {
    const bot = stillBot(room);
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveC4(room, p, 3);
    const now = Date.now();
    for (let i = 0; i < 2; i++) {
      p.z = c.z + i * 2;
      room.throwExplosive(p, eye(p), DOWN, now + i * 600);
    }
    // Carga de otro (el bot) y una Claymore del dueño: el detonador no las toca
    const other = room.spawnProjectile(C4, bot, c.x - 20, p.y + 0.05, c.z, 0, 0, 0, now);
    room.stickCharge(other, { x: c.x - 20, y: room.map.getTerrainHeightAt(c.x - 20, c.z), z: c.z }, { x: 0, y: 1, z: 0 }, null, now);
    const mine = placedOf(room, C4);
    assert.equal(mine.length, 2);
    placeAt(p, room, c.x - 15, c.z + 10); // a salvo
    assert.equal(room.handleDetonate('nadie'), false);
    assert.equal(room.handleDetonate('p1'), true);
    assert.equal(placedOf(room, C4).length, 2, 'retardo de radio: aún no');
    run(room, now + 1300, 600);
    assert.equal(placedOf(room, C4).length, 0, 'las dos estallaron');
    assert.equal(events.filter((e) => e.ev === 'explosion' && e.payload.type === C4).length, 2);
    assert.ok(room.projectiles.has(other.id), 'la del otro sigue');
    assert.ok(events.some((e) => e.ev === 'explosive_detonator' && e.payload.playerId === 'p1'), 'los demás oyen el detonador');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('C4: máximo 3 pegados; con el último gastado la ranura sigue (detonador)', () => {
  const { room, p } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveC4(room, p, 4);
    p.equipped = THROWABLE_WEAPON_ID;
    const now = Date.now();
    for (let i = 0; i < 4; i++) {
      p.z = c.z + i;
      room.throwExplosive(p, eye(p), DOWN, now + i * 700);
    }
    assert.equal(placedOf(room, C4).length, 3);
    assert.equal(p.throwables[C4], 0);
    assert.equal(p.weapons[THROWABLE_WEAPON_ID].unlocked, true, 'la ranura sigue para el detonador');
    assert.equal(p.equipped, THROWABLE_WEAPON_ID);
    assert.equal(p.weaponSkins[THROWABLE_WEAPON_ID], C4);
    // Se puede volver a elegir el C4 (tecla 4) sin cargas en la mochila mientras haya pegadas
    p.weaponSkins = { ...p.weaponSkins, [THROWABLE_WEAPON_ID]: 'v2:granada-humo' };
    room.handleSelectThrowable('p1', C4);
    assert.equal(p.weaponSkins[THROWABLE_WEAPON_ID], C4);
    // Detonadas todas y sin cargas: la ranura se guarda
    room.handleDetonate('p1');
    run(room, now + 3000, 800);
    room.updateExplosives(0.05, now + 4000);
    assert.equal(p.weapons[THROWABLE_WEAPON_ID].unlocked, false);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('C4: muerto el dueño sigue puesto un rato (nadie lo detona) y se va si sale de la partida', () => {
  const { room, p } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    giveC4(room, p, 2);
    const now = Date.now();
    room.throwExplosive(p, eye(p), DOWN, now);
    const [k] = placedOf(room, C4);
    p.alive = false;
    room.updateExplosives(0.05, now + 100);
    assert.equal(room.handleDetonate('p1'), false, 'muerto no detona');
    room.updateExplosives(0.05, now + ORPHAN_C4_MS - 1000);
    assert.ok(room.projectiles.has(k.id), 'sigue un rato');
    room.updateExplosives(0.05, now + ORPHAN_C4_MS + 500);
    assert.equal(room.projectiles.has(k.id), false, 'desaparece');
    // Sale de la partida: la suya se retira enseguida
    p.alive = true;
    room.throwExplosive(p, eye(p), DOWN, now + ORPHAN_C4_MS + 1000);
    const [k2] = placedOf(room, C4);
    room.players.delete('p1');
    room.updateExplosives(0.05, now + ORPHAN_C4_MS + 1100);
    assert.equal(room.projectiles.has(k2.id), false);
  } finally {
    clearInterval(room.tickInterval);
  }
});

// ------------------------------------------------------------------ bots, red y códec

test('bots: no lanzan la Claymore y su C4 estalla solo al rato', () => {
  const { room } = makeRoom({ bots: 1 });
  try {
    const bot = stillBot(room);
    const c = findFlat(room);
    placeAt(bot, room, c.x, c.z);
    bot.weapons[THROWABLE_WEAPON_ID].unlocked = true;
    bot.throwables = { [CLAYMORE]: 1 };
    bot.weaponSkins = { ...bot.weaponSkins, [THROWABLE_WEAPON_ID]: CLAYMORE };
    assert.equal(room.botCanThrow(bot), false, 'la Claymore no se la tira a nadie');
    bot.throwables = { [C4]: 1 };
    bot.weaponSkins = { ...bot.weaponSkins, [THROWABLE_WEAPON_ID]: C4 };
    assert.equal(room.botCanThrow(bot), true);
    const now = Date.now();
    room.throwExplosive(bot, eye(bot), { x: 0, y: 1, z: 0 }, now, { x: c.x + 8, y: bot.y, z: c.z });
    run(room, now, (EXPLOSIVES[C4].botFuseMs || 0) + 1500);
    assert.equal([...room.projectiles.values()].filter((q) => q.type === C4).length, 0, 'el del bot estalló solo');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('red: el detonador se valida (sin datos) y tiene límite de mensajes', () => {
  assert.equal(typeof C2S.PLAYER_DETONATE, 'string');
  assert.deepEqual(sanitizers[C2S.PLAYER_DETONATE]({}), {});
  assert.deepEqual(sanitizers[C2S.PLAYER_DETONATE](undefined), {});
  assert.ok(RATE_LIMITS[C2S.PLAYER_DETONATE] > 0 && RATE_LIMITS[C2S.PLAYER_DETONATE] <= 6);
});

// ------------------------------------------------------------------ revisión (bucle 1)

test('C4: el último, lanzado al aire, se pega y se puede detonar (la ranura no se cierra mientras vuela)', () => {
  const { room, p, events } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveC4(room, p, 1);
    const now = Date.now();
    room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now);
    assert.equal(p.throwables[C4], 0);
    assert.equal(p.weapons[THROWABLE_WEAPON_ID].unlocked, true, 'en vuelo: la ranura sigue (será el detonador)');
    assert.equal(p.equipped, THROWABLE_WEAPON_ID);
    assert.equal(p.weaponSkins[THROWABLE_WEAPON_ID], C4);
    run(room, now, 3000);
    assert.equal(placedOf(room, C4).length, 1, 'se pegó');
    room.handleSelectThrowable('p1', C4);
    room.handleSwitchWeapon('p1', THROWABLE_WEAPON_ID);
    p.equippedAt = 0;
    assert.equal(room.handleDetonate('p1'), true, 'se detona');
    run(room, Date.now(), 600);
    assert.equal(placedOf(room, C4).length, 0);
    assert.ok(events.some((e) => e.ev === S2C.EXPLOSION && e.payload.type === C4));
    assert.equal(p.weapons[THROWABLE_WEAPON_ID].unlocked, false, 'sin cargas ni C4: la ranura se guarda');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('C4: detonar las pegadas mientras otra vuela no cierra la ranura; la que vuela se detona después', () => {
  const { room, p } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveC4(room, p, 2);
    const now = Date.now();
    room.throwExplosive(p, eye(p), DOWN, now); // pegada a los pies
    // La última, lejos y hacia atrás (fuera del alcance de la cadena), aún en vuelo al detonar
    placeAt(p, room, c.x - 4, c.z);
    p.yaw = -Math.PI / 2;
    room.throwExplosive(p, eye(p), { x: -1, y: 0, z: 0 }, now + 10);
    assert.equal(placedOf(room, C4).length, 1);
    assert.equal(room.handleDetonate('p1', now + 20), true);
    run(room, now + 20, 300); // estalla la pegada (y la que vuela cae y se pega)
    assert.equal(p.weapons[THROWABLE_WEAPON_ID].unlocked, true, 'queda una: la ranura sigue');
    run(room, now + 400, 2500);
    p.hp = 100;
    const left = placedOf(room, C4);
    assert.equal(left.length, 1, 'la que volaba quedó pegada');
    assert.equal(room.handleDetonate('p1', now + 3000), true);
    run(room, now + 3000, 500);
    assert.equal(placedOf(room, C4).length, 0);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('C4: el detonador exige el C4 en mano (con un fusil, otro lanzable o recién sacado, no)', () => {
  const { room, p } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    giveC4(room, p, 2);
    const now = Date.now();
    room.throwExplosive(p, eye(p), DOWN, now);
    p.weapons.assault_rifle.unlocked = true;
    p.equipped = 'assault_rifle';
    assert.equal(room.handleDetonate('p1', now + 2000), false, 'con el fusil');
    p.equipped = THROWABLE_WEAPON_ID;
    p.weaponSkins = { ...p.weaponSkins, [THROWABLE_WEAPON_ID]: 'v2:granada-humo' };
    assert.equal(room.handleDetonate('p1', now + 2000), false, 'con la de humo en mano');
    p.weaponSkins = { ...p.weaponSkins, [THROWABLE_WEAPON_ID]: C4 };
    room.handleSwitchWeapon('p1', 'assault_rifle');
    room.handleSwitchWeapon('p1', THROWABLE_WEAPON_ID);
    assert.equal(room.handleDetonate('p1', p.equippedAt + 50), false, 'recién sacado (el seguro aún puesto)');
    assert.equal(room.handleDetonate('p1', p.equippedAt + DETONATOR_MIN_EQUIP_MS + 10), true);
    assert.equal(placedOf(room, C4).length, 1, 'aún sin estallar (retardo de radio)');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('bots: su C4 lo detona el bot con el mismo camino (evento del detonador); muerto antes, queda huérfano', () => {
  const { room, events } = makeRoom({ bots: 1 });
  try {
    const bot = stillBot(room);
    const c = findFlat(room);
    placeAt(bot, room, c.x, c.z);
    bot.weapons[THROWABLE_WEAPON_ID].unlocked = true;
    bot.throwables = { [C4]: 2 };
    bot.weaponSkins = { ...bot.weaponSkins, [THROWABLE_WEAPON_ID]: C4 };
    const now = Date.now();
    room.throwExplosive(bot, eye(bot), { x: 0, y: 1, z: 0 }, now, { x: c.x + 6, y: bot.y, z: c.z });
    run(room, now, (EXPLOSIVES[C4].botFuseMs || 0) + 1200);
    assert.equal([...room.projectiles.values()].filter((q) => q.type === C4).length, 0, 'estalló');
    assert.ok(events.some((e) => e.ev === S2C.EXPLOSIVE_DETONATOR && e.payload.playerId === bot.id), 'el bot pulsó su detonador');
    // Muerto antes de detonar: su carga queda (regla de huérfanos)
    const t2 = now + 10000;
    room.throwExplosive(bot, eye(bot), { x: 0, y: 1, z: 0 }, t2, { x: c.x + 6, y: bot.y, z: c.z });
    run(room, t2, 1200);
    bot.alive = false;
    run(room, t2 + 1250, (EXPLOSIVES[C4].botFuseMs || 0) + 500);
    assert.equal(placedOf(room, C4, bot.id).length, 1, 'sigue puesta');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('Claymore: un vehículo con un enemigo dentro que cruza el sensor la hace estallar (con solo el dueño, no)', () => {
  const { room, p } = makeRoom({ bots: 1 });
  try {
    const bot = stillBot(room);
    const veh = [...room.vehicles.values()].find((v) => v.type === 'hummer') || [...room.vehicles.values()][0];
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveClaymore(room, p, 2);
    const now = Date.now();
    room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now);
    const [m] = placedOf(room, CLAYMORE);
    let t = run(room, now, 1700);
    const vy = room.map.getTerrainHeightAt(m.x + 2, c.z);
    const at = (z) => Object.assign(veh, { x: m.x + 2, z, y: vy, heading: 0, pitch: 0, roll: 0, destroyedAt: 0 });
    // Solo el dueño dentro: pasa sin que estalle
    veh.occupants = veh.occupants.map(() => null);
    veh.occupants[0] = p.id;
    at(c.z + 2.5);
    room.updateExplosives(0.05, (t += 50));
    at(c.z - 2.5);
    room.updateExplosives(0.05, (t += 50));
    assert.ok(room.projectiles.has(m.id), 'el dueño conduce sin activarla');
    veh.occupants[0] = null;
    veh.occupants[1] = bot.id;
    at(c.z + 2.5);
    room.updateExplosives(0.05, (t += 50));
    at(c.z - 2.5);
    room.updateExplosives(0.05, (t += 50));
    assert.equal(room.projectiles.has(m.id), false, 'con un enemigo dentro estalla');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('red: player_threw dice si se colocó o se lanzó (gesto de los demás)', () => {
  const { room, p, events } = makeRoom({ bots: 0 });
  try {
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    p.yaw = Math.PI / 2;
    giveC4(room, p, 3);
    giveClaymore(room, p, 1);
    const now = Date.now();
    room.throwExplosive(p, eye(p), DOWN, now);
    room.givePracticeThrowables(p, C4);
    room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now + 10);
    const threw = events.filter((e) => e.ev === S2C.PLAYER_THREW).map((e) => e.payload);
    assert.deepEqual(threw.map((t) => t.placed), [true, false]);
    p.weaponSkins = { ...p.weaponSkins, [THROWABLE_WEAPON_ID]: CLAYMORE };
    p.throwables[CLAYMORE] = 1;
    room.throwExplosive(p, eye(p), { x: 1, y: 0, z: 0 }, now + 20);
    assert.equal(events.filter((e) => e.ev === S2C.PLAYER_THREW).pop().payload.placed, true);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('sala: resetExplosives olvida las posiciones del sensor; práctica con tope 20 por tipo', () => {
  const { room } = makeRoom({ bots: 0 });
  try {
    room._sensorPrev = new Map([['x', { x: 0, y: 0, z: 0 }]]);
    room.resetExplosives();
    assert.ok(!room._sensorPrev);
    assert.equal(PRACTICE_PLANTED_CAP, 20);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('red: quien entra a mitad de partida recibe un C4 pegado a un vehículo', () => {
  const { room, p, events } = makeRoom({ bots: 0 });
  try {
    const veh = [...room.vehicles.values()].find((v) => v.type === 'hummer') || [...room.vehicles.values()][0];
    const c = findFlat(room);
    Object.assign(veh, { x: c.x + 2.4, z: c.z, y: room.map.getTerrainHeightAt(c.x + 2.4, c.z), heading: 0, pitch: 0, roll: 0 });
    placeAt(p, room, c.x, c.z);
    giveC4(room, p, 1);
    const to = { x: veh.x - p.x, y: veh.y + 0.9 - (p.y + 1.6), z: veh.z - p.z };
    const len = Math.hypot(to.x, to.y, to.z);
    room.throwExplosive(p, eye(p), { x: to.x / len, y: to.y / len, z: to.z / len }, Date.now());
    assert.equal(placedOf(room, C4)[0]?.vehicleId, veh.id);
    // Varios ticks (sin cambios: ya no se reenvía) y entra alguien
    for (let i = 0; i < 3; i++) room.tick();
    room.addHumanPlayer({ id: 'p9', emit() {} }, 'Tarde');
    events.length = 0;
    room.tick();
    const tick = events.find((e) => e.ev === S2C.WORLD_TICK);
    assert.ok(tick, 'hubo world_tick');
    const got = new WorldTickDecoder().decode(tick.payload).placed;
    assert.ok(got, 'trae la lista de colocados');
    const u = unpackPlaced(got.find((a) => a[1] === C4));
    assert.equal(u.vehicleId, veh.id);
    assert.ok(Math.abs(u.lx) > 0.3 || Math.abs(u.lz) > 0.3, 'en ejes del vehículo');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('códec: los colocados viajan solo al cambiar y en el fotograma clave; uno nuevo los recibe', () => {
  const enc = new WorldTickEncoder();
  const dec = new WorldTickDecoder();
  const base = { players: {}, wildlife: null, plane: null, storm: null, aliveCount: 0, projectiles: [] };
  const placed = [packPlaced({ id: 3, type: CLAYMORE, x: 1, y: 2, z: 3, yaw: 0.5, mine: true, armedAt: 0, sensorLen: 3.5, owner: 'p1' }, 10)];
  let msg = enc.encode({ ...base, t: 1, placed });
  assert.ok(msg.xp, 'primero: se manda');
  assert.deepEqual(dec.decode(msg).placed, placed);
  msg = enc.encode({ ...base, t: 2, placed: [placed[0].slice()] });
  assert.equal(msg.xp, undefined, 'igual: no se repite');
  assert.deepEqual(dec.decode(msg).placed, placed, 'el decodificador conserva la lista');
  msg = enc.encode({ ...base, t: 3, placed: [] });
  assert.deepEqual(msg.xp, [], 'vacía al cambiar');
  assert.deepEqual(dec.decode(msg).placed, []);
  // Cliente que llega a mitad de partida: la recibe en el siguiente fotograma clave
  const enc2 = new WorldTickEncoder();
  const late = new WorldTickDecoder();
  let got = null;
  for (let i = 0; i <= KEYFRAME_TICKS && !got; i++) {
    const m = enc2.encode({ ...base, t: 10 + i, placed });
    if (i > 0) got = late.decode(m).placed;
  }
  assert.deepEqual(got, placed);
});
