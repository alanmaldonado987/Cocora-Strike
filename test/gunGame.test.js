// Modo Carrera de armas (shared/gunGameMode.js y server/room/gunGame.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C, C2S } from '../shared/protocol.js';
import { PLAYER_STATE } from '../shared/config.js';
import { RESPAWN_DELAY_MS } from '../shared/resurgenceMode.js';
import {
  GUN_GAME_WEAPON_IDS,
  buildGunGameOrder,
  gunGameWeaponAt,
  isGunGameWinningKill,
  gunGameStandings,
  sanitizeGunGameConfig
} from '../shared/gunGameMode.js';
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

/** Sala con dos humanos en Carrera de armas. */
function gunGameRoom(config = {}) {
  const io = createFakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.addHumanPlayer({ id: 'a1', emit() {} }, 'Uno');
  room.addHumanPlayer({ id: 'b1', emit() {} }, 'Dos');
  room.setGunGameConfig({ fillBots: false, ...config });
  room.startGame({ gunGame: true });
  return { io, room, a: room.players.get('a1'), b: room.players.get('b1') };
}

const tick = (room) => room.updateTeamMatch(0.05, Date.now());

test('carrera de armas: el orden tiene todas las armas menos el Javelin, sin repetir, y el machete al final', () => {
  let s = 1;
  const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const order = buildGunGameOrder(rng);
  assert.ok(!order.includes('javelin'));
  assert.ok(!order.includes('hmg_m2'), 'la M2 solo dispara emplazada');
  assert.equal(order.at(-1), 'fists');
  assert.equal(order.length, GUN_GAME_WEAPON_IDS.length + 1);
  assert.equal(new Set(order).size, order.length);
  for (const id of ['pistol', 'assault_rifle', 'sniper', 'rocket_launcher', 'lmg_m60', 'heavy_sniper', 'sawed_off']) {
    assert.ok(order.includes(id), id);
  }
  const other = buildGunGameOrder(() => 0.5);
  assert.notDeepEqual(order, other, 'otro azar, otro orden');
  assert.equal(gunGameWeaponAt(order, 99), 'fists');
  assert.equal(gunGameWeaponAt(order, -1), order[0]);
});

test('carrera de armas: solo gana una baja con el machete en el último nivel', () => {
  const order = ['pistol', 'smg', 'fists'];
  assert.equal(isGunGameWinningKill(order, 2, 'fists'), true);
  assert.equal(isGunGameWinningKill(order, 2, 'explosion'), false);
  assert.equal(isGunGameWinningKill(order, 1, 'fists'), false);
});

test('carrera de armas: clasificación por nivel, bajas y menos muertes', () => {
  const rows = [
    { id: 'a', level: 3, kills: 3, deaths: 5 },
    { id: 'b', level: 5, kills: 5, deaths: 9 },
    { id: 'c', level: 3, kills: 4, deaths: 1 },
    { id: 'd', level: 3, kills: 4, deaths: 0 }
  ];
  assert.deepEqual(gunGameStandings(rows).map((r) => r.id), ['b', 'd', 'c', 'a']);
});

test('carrera de armas: empieza en un escenario, sin bandos, con la primera arma y sin botín', () => {
  withFakeClock(() => {
    const { io, room, a, b } = gunGameRoom({ fillBots: true, players: 6 });
    const tm = room.teamMatch;
    assert.equal(tm.kind, 'gungame');
    assert.equal(room.map.mapId, 'pueblo_atomico');
    assert.equal(a.team, null);
    assert.equal(b.team, null);
    assert.equal(a.equipped, tm.order[0]);
    assert.ok(a.weapons[tm.order[0]]?.unlocked);
    assert.ok(a.weapons.fists, 'machete');
    assert.equal([...room.players.values()].length, 6, '2 humanos + 4 bots');
    for (const p of room.players.values()) assert.equal(p.team, null);
    assert.equal(room.loot.size, 0, 'sin botín');
    assert.equal(room.vehicles.size, 0);
    assert.equal(room.plane, null);
    const started = io.events.find((e) => e.name === S2C.GAME_STARTED);
    assert.equal(started.data.teams.kind, 'gungame');
    assert.deepEqual(started.data.teams.order, tm.order);
  });
});

test('carrera de armas: una baja sube al arma siguiente ya mismo, sin caja del muerto', () => {
  withFakeClock(() => {
    const { io, room, a, b } = gunGameRoom();
    const order = room.teamMatch.order;
    room.damagePlayer(b, 999, a, order[0], false);
    assert.equal(b.alive, false);
    assert.equal(room.gunGameLevel(a), 1);
    assert.equal(a.equipped, order[1]);
    assert.ok(a.weapons[order[1]].unlocked && !a.weapons[order[0]].unlocked, 'cambia el arma');
    assert.equal(room.loot.size, 0, 'sin caja');
    const lvl = io.events.find((e) => e.name === S2C.GUN_GAME_LEVEL);
    assert.equal(lvl.data.playerId, 'a1');
    assert.equal(lvl.data.weapon, order[1]);
    assert.equal(lvl.data.loadout.equipped, order[1]);
    assert.equal(room.phase, 'playing');
  });
});

test('carrera de armas: muerte propia no sube a nadie y se reaparece con el arma del nivel', () => {
  withFakeClock((advance) => {
    const { io, room, a, b } = gunGameRoom();
    room.teamMatch.levels.set('b1', 3);
    room.damagePlayer(b, 999, null, 'fall', false);
    assert.equal(room.gunGameLevel(a), 0);
    advance(RESPAWN_DELAY_MS + 100);
    tick(room);
    assert.equal(b.alive, true);
    assert.equal(b.state, PLAYER_STATE.GROUND);
    assert.equal(b.equipped, room.teamMatch.order[3]);
    assert.ok(io.events.some((e) => e.name === S2C.RESURGENCE_RESPAWN && e.data.playerId === 'b1'));
    assert.ok(io.events.some((e) => e.name === S2C.GUN_GAME_STATE && e.data.deaths.b1 === 1));
  });
});

test('carrera de armas: la baja con el machete en el último nivel gana la partida', () => {
  withFakeClock(() => {
    const { io, room, a, b } = gunGameRoom();
    const last = room.teamMatch.order.length - 1;
    room.teamMatch.levels.set('a1', last);
    room.applyGunGameLoadout(a);
    assert.equal(a.equipped, 'fists');
    room.damagePlayer(b, 999, a, 'fists', false);
    tick(room);
    const over = io.events.find((e) => e.name === S2C.GAME_OVER);
    assert.ok(over, 'sin GAME_OVER');
    assert.equal(over.data.winnerId, 'a1');
    assert.equal(over.data.teams.kind, 'gungame');
    assert.equal(over.data.teams.reason, 'knife');
    assert.equal(over.data.ranking[0].id, 'a1');
    assert.equal(room.phase, 'ended');
  });
});

test('carrera de armas: al acabar el tiempo gana quien va más adelante', () => {
  withFakeClock((advance) => {
    const { io, room, a, b } = gunGameRoom({ durationSec: 300 });
    room.damagePlayer(a, 999, b, room.teamMatch.order[0], false);
    advance(300 * 1000 + 100);
    tick(room);
    const over = io.events.find((e) => e.name === S2C.GAME_OVER);
    assert.equal(over.data.winnerId, 'b1');
    assert.equal(over.data.teams.reason, 'time');
    assert.equal(over.data.teams.standings[0].level, 1);
  });
});

test('carrera de armas: no se puede soltar el arma del nivel', () => {
  withFakeClock(() => {
    const { room, a } = gunGameRoom();
    assert.equal(room.handleDropWeapon('a1'), null);
    assert.equal(a.weapons[room.teamMatch.order[0]].unlocked, true);
  });
});

test('carrera de armas: un bot sin enemigos a la vista va a por el más cercano (sin bandos)', () => {
  withFakeClock(() => {
    const { room } = gunGameRoom({ fillBots: true, players: 4 });
    const bot = [...room.players.values()].find((p) => p.isBot);
    const goal = room.botTeamGoal(bot);
    assert.equal(goal?.kind, 'hunt');
  });
});

test('carrera de armas: la configuración llega saneada desde el cliente', () => {
  const s = sanitizers[C2S.SET_GUN_GAME_CONFIG];
  assert.equal(s({ config: { players: 99 } }).config.players, 8);
  assert.equal(s({ config: { mapId: 'cocora' } }).config.mapId, 'pueblo_atomico', 'solo escenarios');
  assert.equal(s('x'), null);
  assert.equal(sanitizeGunGameConfig({ durationSec: 300 }).durationSec, 300);
  assert.equal(sanitizers[C2S.START_GAME]({ gunGame: true }).gunGame, true);
});
