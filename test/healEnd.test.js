// Resultado de la curación de los demás: el servidor manda en el campo frío `healEnd` ("done#n" | "cancel#n") cómo
// acabó la última, y el cliente lo usa en vez de deducirlo de la vida y las curas (fallaba si el objeto bajaba por otra
// causa al cortarla, o si isHealing caía antes de que llegara el cambio de vida o de curas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameRoom } from '../server/gameRoom.js';
import { PLAYER_COLD_FIELDS, WorldTickEncoder, WorldTickDecoder } from '../shared/snapshotCodec.js';
import { remoteHealDone, healEndVerdict } from '../client/js/player/healTimeline.js';

function createRoom() {
  const io = { emit() {}, to() { return { emit() {} }; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  return room;
}

function groundPlayer(room, id) {
  const p = room.createFreshParticipant(id, 'Curandero');
  room.players.set(id, p);
  room.phase = 'playing';
  Object.assign(p, { alive: true, state: 'ground', x: 40, z: 10, y: room.map.getTerrainHeightAt(40, 10), onGround: true, isSwimming: false });
  Object.assign(p, { hp: 30, medkits: 2, bandages: 2 });
  return p;
}

function withClock(fn) {
  const realNow = Date.now;
  const clock = { now: 1_000_000 };
  Date.now = () => clock.now;
  try {
    fn(clock);
  } finally {
    Date.now = realNow;
  }
}

test('healEndVerdict: solo un valor nuevo decide; vacío, el mismo o desconocido no', () => {
  assert.equal(healEndVerdict('done#4', 'cancel#3'), true);
  assert.equal(healEndVerdict('cancel#4', 'done#3'), false);
  assert.equal(healEndVerdict('done#3', 'done#3'), null, 'el de la curación anterior');
  assert.equal(healEndVerdict('', ''), null);
  assert.equal(healEndVerdict(undefined, ''), null, 'servidor anterior');
  assert.equal(healEndVerdict('raro#1', ''), null);
});

test('remoteHealDone: con healEnd manda el servidor; sin él, la deducción de siempre', () => {
  const base = { healHp: 40, healItems: 3, healEndBase: 'done#1' };
  // Cortada mientras gastaba un objeto por otra causa (lo soltó): antes contaba como curada
  assert.equal(remoteHealDone({ ...base, hp: 40, medkits: 1, bandages: 1, healEnd: 'cancel#2' }), false);
  // isHealing cayó antes de que llegara la vida o la cura gastada: antes contaba como cortada
  assert.equal(remoteHealDone({ ...base, hp: 40, medkits: 2, bandages: 1, healEnd: 'done#2' }), true);
  // Aún sin el resultado nuevo (o servidor anterior): como antes
  assert.equal(remoteHealDone({ ...base, hp: 60, medkits: 2, bandages: 1, healEnd: 'done#1' }), true);
  assert.equal(remoteHealDone({ healHp: 40, healItems: 3, hp: 40, medkits: 2, bandages: 1 }), false);
});

test('servidor: healEnd "done#n" al curar, "cancel#n" al cortar, al morir curándose y al acabar sin efecto', () => {
  withClock((clock) => {
    const room = createRoom();
    const p = groundPlayer(room, 'h1');
    const seen = [];
    const note = () => seen.push(room.serializePlayers()[p.id].healEnd);
    note();
    room.handleHeal(p.id, 'bandage');
    note();
    clock.now += 3100;
    room.tick();
    note();
    room.handleHeal(p.id, 'medkit');
    clock.now += 500;
    room.handleCancelHeal(p.id);
    note();
    // Sin efecto: la vida ya llena al acabar
    room.handleHeal(p.id, 'bandage');
    p.hp = p.maxHp;
    clock.now += 3100;
    room.tick();
    note();
    assert.equal(seen[0], '');
    assert.equal(seen[1], '', 'curándose aún no cambia');
    assert.match(seen[2], /^done#\d+$/);
    assert.match(seen[3], /^cancel#\d+$/);
    assert.match(seen[4], /^cancel#\d+$/);
    assert.notEqual(seen[3], seen[4], 'cada curación, un valor distinto');
    // Muere curándose
    p.hp = 30;
    room.handleHeal(p.id, 'bandage');
    const before = p.healEnd;
    room.damagePlayer(p, 999, null, 'storm');
    assert.equal(p.alive, false);
    assert.match(p.healEnd, /^cancel#/);
    assert.notEqual(p.healEnd, before);
  });
});

test('modo Equipos: curándose al empezar una ronda nueva, healEnd dice "cancel#n"', () => {
  withClock(() => {
    const io = { emit() {}, to() { return { emit() {} }; } };
    const room = new GameRoom(io);
    clearInterval(room.tickInterval);
    room.addHumanPlayer({ id: 'a1', emit() {} }, 'A');
    room.addHumanPlayer({ id: 'b1', emit() {} }, 'B');
    room.setPlayerTeam('a1', 'A');
    room.setPlayerTeam('b1', 'B');
    room.startGame({ teams: true });
    const p = room.players.get('a1');
    Object.assign(p, { hp: 30, bandages: 2, state: 'ground', onGround: true, isSwimming: false });
    room.handleHeal('a1', 'bandage');
    assert.ok(p.healingUntil > 0, 'se está curando');
    const before = p.healEnd || '';
    room.startTeamRound();
    assert.equal(p.healingUntil, 0);
    assert.match(p.healEnd, /^cancel#\d+$/);
    assert.notEqual(p.healEnd, before);
  });
});

test('códec: healEnd es un campo frío y llega al cambiar (y se conserva entre fotogramas)', () => {
  assert.ok(PLAYER_COLD_FIELDS.includes('healEnd'));
  withClock((clock) => {
    const room = createRoom();
    const p = groundPlayer(room, 'h1');
    const enc = new WorldTickEncoder();
    const dec = new WorldTickDecoder();
    const tick = (i) => dec.decode(enc.encode({ t: i * 50, interest: [], players: room.serializePlayers(), wildlife: null, vehicles: [], plane: room.plane, storm: {}, aliveCount: 1, projectiles: [] }));
    assert.equal(tick(0).players.h1.healEnd, '');
    room.handleHeal(p.id, 'medkit');
    clock.now += 4100;
    room.tick();
    const done = tick(1).players.h1.healEnd;
    assert.match(done, /^done#/);
    assert.equal(tick(2).players.h1.healEnd, done);
  });
});

test('remoteAvatarState: lo dibujado curándose guarda el healEnd de entonces; al acabar decide healEnd; un "curó" tardío corrige', async () => {
  const { applyRemoteHealDrawn, noteRemoteHealEnd } = await import('../client/js/net/remoteAvatarState.js');
  const told = [];
  const entry = { avatar: { setHealDone: (d) => told.push(d) }, healEnd: 'done#1' };
  // Curándose (lo dibujado) con el resultado anterior
  let r = applyRemoteHealDrawn(entry, { isHealing: true, hp: 40, medkits: 1, bandages: 2, healEnd: 'done#1' });
  assert.deepEqual(r, { healing: true, healDone: false, changed: true });
  // Lo último recibido: la cortó soltando una venda a la vez (las curas bajan por otra causa)
  entry.hp = 40;
  entry.medkits = 1;
  entry.bandages = 1;
  noteRemoteHealEnd(entry, 'cancel#2');
  r = applyRemoteHealDrawn(entry, { isHealing: false });
  assert.equal(r.healDone, false, 'manda healEnd: cortada');
  assert.deepEqual(told, [false]);
  // Otra: isHealing cae antes de que llegue el resultado (vida y curas sin cambiar todavía) => cortada; llega "curó"
  applyRemoteHealDrawn(entry, { isHealing: true, hp: 40, medkits: 1, bandages: 1, healEnd: 'cancel#2' });
  r = applyRemoteHealDrawn(entry, { isHealing: false });
  assert.equal(r.healDone, false);
  noteRemoteHealEnd(entry, 'done#3');
  assert.equal(entry.healVerdict, true);
  assert.deepEqual(told, [false, false, true], 'se corrige el avatar');
  noteRemoteHealEnd(entry, 'done#3');
  assert.equal(told.length, 3, 'el mismo valor no repite');
});

test('network.js usa remoteAvatarState para la curación de los demás', () => {
  const src = fs.readFileSync(new URL('../client/js/net/network.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /noteRemoteHealEnd\(entry, pData\.healEnd\);/);
  assert.match(src, /const heal = applyRemoteHealDrawn\(entry, data\);\n\s*if \(heal\.changed\) this\.callbacks\.onRemoteHeal\?\.\(entry, heal\.healing, heal\.healDone\);/);
});

test('applyRemoteHealDrawn no crea objetos por fotograma: devuelve siempre el mismo', async () => {
  const { applyRemoteHealDrawn } = await import('../client/js/net/remoteAvatarState.js');
  const e1 = { avatar: {} };
  const e2 = { avatar: {} };
  const a = applyRemoteHealDrawn(e1, { isHealing: true, hp: 10 });
  assert.equal(a.changed, true);
  const b = applyRemoteHealDrawn(e2, { isHealing: false });
  assert.equal(a, b, 'el mismo objeto');
  assert.deepEqual({ ...b }, { healing: false, healDone: false, changed: false });
});
