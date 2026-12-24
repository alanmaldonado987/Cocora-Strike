// Modo Resurgimiento en el servidor (server/room/resurgence.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C, C2S } from '../shared/protocol.js';
import { PLAYER_STATE } from '../shared/config.js';
import { RESPAWN_DELAY_MS } from '../shared/resurgenceMode.js';
import { sanitizers } from '../server/validation.js';

function createFakeIo() {
  const events = [];
  const io = {
    events,
    emit(name, data) {
      events.push({ name, data });
    },
    to() {
      return io;
    }
  };
  return io;
}

function withFakeClock(fn) {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    return fn((ms) => {
      now += ms;
    });
  } finally {
    Date.now = realNow;
  }
}

/** Sala con dos humanos (uno por escuadra) en Resurgimiento. */
function resurgenceRoom(config = {}) {
  const io = createFakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.addHumanPlayer({ id: 'a1', emit() {} }, 'Amarillo1');
  room.addHumanPlayer({ id: 'b1', emit() {} }, 'Azul1');
  room.setPlayerTeam('a1', 'A');
  room.setPlayerTeam('b1', 'B');
  room.setResurgenceConfig({ fillBots: false, ...config });
  room.startGame({ resurgence: true });
  return { io, room, a: room.players.get('a1'), b: room.players.get('b1') };
}

const tick = (room) => room.updateTeamMatch(0.05, Date.now());

test('resurgence: empieza en el pueblo, en bandos, con arma inicial y sin tormenta ni avión', () => {
  withFakeClock(() => {
    const { io, room, a, b } = resurgenceRoom({ fillBots: true });
    assert.equal(room.map.mapId, 'pueblo_atomico');
    assert.equal(room.teamMatch.kind, 'resurgence');
    assert.equal(a.team, 'A');
    assert.equal(b.team, 'B');
    assert.equal(a.equipped, 'assault_rifle');
    assert.ok(a.weapons.assault_rifle?.unlocked && a.weapons.assault_rifle.mag > 0);
    assert.ok(a.weapons.fists, 'machete');
    assert.equal(room.plane, null);
    assert.ok(room.storm.radius > 1000 && (room.storm.dps || 0) === 0, 'sin tormenta');
    assert.equal(room.vehicles.size, 0, 'sin vehículos');
    assert.equal(room.wildlife.size, 0, 'sin fauna');
    for (const t of ['A', 'B']) {
      const n = [...room.players.values()].filter((p) => p.team === t).length;
      assert.equal(n, 4, `escuadra ${t}: ${n}`);
    }
    const b0 = room.map.playBounds;
    for (const p of room.players.values()) assert.ok(p.x > b0.minX && p.x < b0.maxX && p.z > b0.minZ && p.z < b0.maxZ);
    const started = io.events.find((e) => e.name === S2C.GAME_STARTED);
    assert.equal(started.data.mapId, 'pueblo_atomico');
    assert.equal(started.data.teams.kind, 'resurgence');
  });
});

test('resurgence: una baja suma a la escuadra del atacante y una muerte a la de la víctima', () => {
  withFakeClock(() => {
    const { room, a, b } = resurgenceRoom();
    room.damagePlayer(b, 999, a, 'assault_rifle', false);
    assert.equal(b.alive, false);
    assert.deepEqual(room.teamMatch.score, { A: 1, B: 0 });
    assert.deepEqual(room.teamMatch.deaths, { A: 0, B: 1 });
    assert.equal(a.kills, 1);
    assert.equal(room.phase, 'playing', 'una baja no termina la partida');
  });
});

test('resurgence: muerte propia o por caída no suma baja', () => {
  withFakeClock(() => {
    const { room, a } = resurgenceRoom();
    room.damagePlayer(a, 999, null, 'fall', false);
    assert.deepEqual(room.teamMatch.score, { A: 0, B: 0 });
    assert.deepEqual(room.teamMatch.deaths, { A: 1, B: 0 });
  });
});

test('resurgence: se reaparece a los 5 s, con vida completa, arma inicial y en un punto del escenario', () => {
  withFakeClock((advance) => {
    const { io, room, a, b } = resurgenceRoom();
    b.weapons.assault_rifle.mag = 0;
    room.damagePlayer(b, 999, a, 'assault_rifle', false);
    advance(RESPAWN_DELAY_MS - 100);
    tick(room);
    assert.equal(b.alive, false);
    advance(150);
    tick(room);
    assert.equal(b.alive, true);
    assert.equal(b.state, PLAYER_STATE.GROUND);
    assert.equal(b.hp, b.maxHp);
    assert.ok(b.weapons.assault_rifle.mag > 0, 'cargador lleno');
    assert.ok(room.map.spawnPoints.some((p) => Math.hypot(p.x - b.x, p.z - b.z) < 0.01), `${b.x},${b.z}`);
    assert.ok(io.events.some((e) => e.name === S2C.RESURGENCE_RESPAWN && e.data.playerId === 'b1'));
    assert.equal(a.kills, 1, 'las bajas no se reinician al reaparecer');
  });
});

test('resurgence: el botín del muerto queda en el suelo', () => {
  withFakeClock(() => {
    const { room, a, b } = resurgenceRoom();
    const before = room.loot.size;
    room.damagePlayer(b, 999, a, 'assault_rifle', false);
    assert.ok(room.loot.size > before, 'caja o arma en el suelo');
  });
});

test('resurgence: un bot que reaparece olvida su objetivo y su ruta', () => {
  withFakeClock((advance) => {
    const { room, a } = resurgenceRoom({ fillBots: true });
    const bot = [...room.players.values()].find((p) => p.isBot && p.team === 'B');
    bot.ai.targetPoint = { x: 1, z: 1 };
    bot.ai.navPath = [{ x: 1, y: 0, z: 1 }];
    bot.ai.navGoal = { x: 1, z: 1 };
    room.damagePlayer(bot, 999, a, 'assault_rifle', false);
    advance(RESPAWN_DELAY_MS + 100);
    tick(room);
    assert.equal(bot.alive, true);
    assert.equal(bot.ai.targetPoint, null);
    assert.equal(bot.ai.navPath, null);
    assert.equal(bot.ai.navGoal, null);
  });
});

test('resurgence: al acabar el tiempo termina con el ganador y nadie reaparece después', () => {
  withFakeClock((advance) => {
    const { io, room, a, b } = resurgenceRoom({ durationSec: 300 });
    room.damagePlayer(b, 999, a, 'assault_rifle', false);
    advance(300 * 1000 - 100);
    tick(room);
    room.damagePlayer(a, 999, b, 'assault_rifle', false); // 100 ms antes del fin
    advance(200);
    tick(room);
    const over = io.events.find((e) => e.name === S2C.GAME_OVER);
    assert.ok(over, 'sin GAME_OVER');
    assert.equal(over.data.teams.winner, null, '1 a 1 y 1 muerte cada una: empate');
    assert.equal(room.phase, 'ended');
    advance(RESPAWN_DELAY_MS + 100);
    tick(room);
    assert.equal(a.alive, false, 'no reaparece tras el fin');
    room.damagePlayer(b, 999, a, 'assault_rifle', false);
    assert.deepEqual(room.teamMatch?.score ?? { A: 1, B: 1 }, { A: 1, B: 1 }, 'nada suma tras el fin');
  });
});

test('resurgence: sin fuego amigo', () => {
  withFakeClock(() => {
    const { room, a } = resurgenceRoom({ fillBots: true });
    const ally = [...room.players.values()].find((p) => p.team === 'A' && p.id !== 'a1');
    const hp = ally.hp;
    room.damagePlayer(ally, 30, a, 'assault_rifle', false);
    assert.equal(ally.hp, hp);
  });
});

test('resurgence: la configuración llega saneada desde el cliente', () => {
  const s = sanitizers[C2S.SET_RESURGENCE_CONFIG];
  assert.equal(s({ config: { teamSize: 9 } }).config.teamSize, 4);
  assert.equal(s('x'), null);
});

test('resurgence: las cajas de los caídos no se acumulan (se quitan las más viejas)', () => {
  withFakeClock((advance) => {
    const { io, room, a, b } = resurgenceRoom();
    const crates = () => Array.from(room.loot.values()).filter((it) => it.type === 'crate').length;
    for (let i = 0; i < 40; i++) {
      room.damagePlayer(b, 999, a, 'assault_rifle', false);
      advance(RESPAWN_DELAY_MS + 50);
      tick(room);
    }
    assert.ok(crates() <= 20, `cajas en el suelo: ${crates()}`);
    const removed = io.events.filter((e) => e.name === S2C.CRATE_TAKEN && e.data.contents.length === 0);
    assert.ok(removed.length >= 20, 'el cliente se entera de las cajas quitadas');
  });
});

test('resurgence: las escuadras empiezan en los extremos opuestos del escenario', () => {
  withFakeClock(() => {
    const { room } = resurgenceRoom({ teamSize: 4, fillBots: true });
    const b = room.map.playBounds;
    for (const p of room.players.values()) {
      assert.ok(p.x > b.minX + 4 && p.x < b.maxX - 4 && p.z > b.minZ + 4 && p.z < b.maxZ - 4, `${p.name} fuera del área`);
      if (p.team === 'A') assert.ok(p.z <= b.minZ + 0.25 * (b.maxZ - b.minZ), `${p.name} (A) en z=${p.z}`);
      else assert.ok(p.z >= b.maxZ - 0.25 * (b.maxZ - b.minZ), `${p.name} (B) en z=${p.z}`);
    }
  });
});

test('resurgence: los drones también se usan: la baja da el Halcón, se despliegan y hay regalos con drones entre las bases', () => {
  withFakeClock(() => {
    const { room, a, b } = resurgenceRoom();
    room.damagePlayer(b, 999, a, 'assault_rifle', false);
    assert.deepEqual({ ...a.droneItems }, { atlas: 0, halcon: 1 }, 'la baja da el Halcón (modo TEST)');
    a.droneItems = { atlas: 1, halcon: 1 };
    room.handleDroneUse('a1', 'atlas');
    room.handleDroneUse('a1', 'halcon');
    assert.equal(room.drones.size, 2, 'los dos drones en el aire');
    assert.equal(room.vehicles.size, 0, 'sin vehículos');
    // Tres regalos con drones (un Halcón y dos Atlas), dentro del escenario y cerca del centro entre las dos bases
    const gifts = [...room.loot.values()].filter((g) => g.droneGift);
    assert.deepEqual(gifts.map((g) => g.contents[0].type).sort(), ['drone_atlas', 'drone_atlas', 'drone_halcon']);
    const b0 = room.map.playBounds;
    const c = room.teamMatch.bases.center;
    const span = Math.hypot(b0.maxX - b0.minX, b0.maxZ - b0.minZ);
    for (const g of gifts) {
      assert.ok(g.x > b0.minX && g.x < b0.maxX && g.z > b0.minZ && g.z < b0.maxZ, 'dentro del escenario');
      assert.ok(Math.hypot(g.x - c.x, g.z - c.z) < span * 0.35, `cerca del centro (a ${Math.hypot(g.x - c.x, g.z - c.z).toFixed(0)} m)`);
    }
  });
});
