// test/healDuration.test.js
// Curarse dura según el objeto (la venda 3 s, el botiquín 4 s; shared/config.js healDurationMs): el servidor fija
// healingUntil y envía esa duración, los bots usan la misma, va lento toda la curación y cancelar sigue funcionando.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { HEAL_CONFIG, healDurationMs } from '../shared/mapData.js';
import { S2C } from '../shared/protocol.js';
import { HEAL_PHASES, healCues, sampleHeal, createHealSample } from '../client/js/player/healTimeline.js';

const EXPECTED = { bandage: 3000, medkit: 4000 };

function createRoom(sent) {
  const io = { emit() {}, to(id) { return { emit: (ev, d) => sent.push({ id, ev, d }) }; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  return room;
}

function groundPlayer(room, id) {
  const p = room.createFreshParticipant(id, 'Curandero');
  room.players.set(id, p);
  room.phase = 'playing';
  Object.assign(p, { alive: true, state: 'ground', x: 40, z: 10, y: room.map.getTerrainHeightAt(40, 10), onGround: true, isSwimming: false });
  p.hp = 30;
  p.medkits = 2;
  p.bandages = 2;
  return p;
}

test('duración por objeto: la venda 3 s, el botiquín 4 s (y el respaldo para lo desconocido)', () => {
  assert.deepEqual({ bandage: healDurationMs('bandage'), medkit: healDurationMs('medkit') }, EXPECTED);
  assert.equal(healDurationMs(null), HEAL_CONFIG.durationMs);
  assert.equal(healDurationMs('pocion'), HEAL_CONFIG.durationMs);
});

test('servidor: healingUntil y el durationMs de HEAL_STARTED según el objeto; lento toda la curación; cancelar', () => {
  for (const item of ['bandage', 'medkit']) {
    const sent = [];
    const room = createRoom(sent);
    const p = groundPlayer(room, `h_${item}`);
    const realNow = Date.now;
    let now = 1_000_000;
    Date.now = () => now;
    try {
      room.handleHeal(p.id, item);
      assert.equal(p.healingItem, item);
      assert.equal(p.healingUntil, now + EXPECTED[item], `${item}: healingUntil`);
      const started = sent.find((m) => m.ev === S2C.HEAL_STARTED);
      assert.equal(started?.d.durationMs, EXPECTED[item], `${item}: HEAL_STARTED`);
      // Casi al final sigue curándose (y lento: playerController usa isHealing); después, curado
      now += EXPECTED[item] - 100;
      room.tick();
      assert.ok(p.healingUntil > now, `${item}: aún curándose a ${EXPECTED[item] - 100} ms`);
      assert.equal(p.hp, 30, 'aún sin curar');
      assert.equal(room.serializePlayers()[p.id].isHealing, true, `${item}: isHealing (va lento) hasta el final`);
      now += 150;
      room.tick();
      assert.ok(p.hp > 30, `${item}: curado al acabar`);
      // Cancelar a medias: no cura
      p.hp = 30;
      now += 1000;
      room.handleHeal(p.id, item);
      now += 500;
      room.handleCancelHeal(p.id);
      assert.equal(p.healingUntil, 0);
      now += EXPECTED[item];
      room.tick();
      assert.equal(p.hp, 30, `${item}: cancelada no cura`);
    } finally {
      Date.now = realNow;
    }
  }
});

test('bots: se curan con la misma duración por objeto', () => {
  const room = createRoom([]);
  room.addHumanPlayer({ id: 'h1', join() {}, emit() {}, leave() {} }, 'Uno');
  room.startGame({ botCount: 2, botDifficulty: 'easy' });
  const bots = [...room.players.values()].filter((b) => b.isBot);
  const all = [...room.players.values()];
  const now = 5_000_000;
  const cases = [['medkit', 50], ['bandage', 70]];
  bots.slice(0, 2).forEach((b, i) => {
    const [item, hp] = cases[i];
    Object.assign(b, { x: 40 + i * 4, z: 10, y: room.map.getTerrainHeightAt(40 + i * 4, 10), state: 'ground', onGround: true, hp, healingUntil: 0 });
    b.medkits = item === 'medkit' ? 1 : 0;
    b.bandages = 1;
    room.updateBot(b, 0.05, now, all);
    assert.equal(b.healingItem, item);
    assert.equal(b.healingUntil, now + EXPECTED[item], `bot con ${item}`);
  });
  room.resetToLobby?.(true);
});

test('la historia se reparte sin prisa en la duración nueva: ninguna fase demasiado corta ni demasiado larga', () => {
  const s = createHealSample();
  for (const item of ['bandage', 'medkit']) {
    const dur = EXPECTED[item] / 1000;
    for (const ph of HEAL_PHASES[item]) {
      const sec = (ph.to - ph.from) * dur;
      assert.ok(sec >= 0.25 && sec <= 1.6, `${item}/${ph.name}: ${sec.toFixed(2)} s`);
    }
    // Los avisos de sonido dentro de la curación, en orden y separados (no se pisan)
    const cues = healCues(item, EXPECTED[item]);
    assert.ok(cues.at(-1).t < dur);
    for (let i = 1; i < cues.length; i++) assert.ok(cues[i].t - cues[i - 1].t >= 0.2, `${item}: ${cues[i - 1].event} → ${cues[i].event}`);
    sampleHeal(item, dur, dur, s);
    assert.equal(s.phase, 'stow');
  }
});

test('servidor: si la curación acaba sin efecto (vida ya llena), avisa HEAL_CANCELLED para que el cliente no siga lento', () => {
  const sent = [];
  const room = createRoom(sent);
  const p = groundPlayer(room, 'h_llena');
  const realNow = Date.now;
  let now = 2_000_000;
  Date.now = () => now;
  try {
    room.handleHeal(p.id, 'bandage');
    p.hp = p.maxHp; // otra fuente lo curó del todo mientras se vendaba
    now += EXPECTED.bandage + 50;
    room.tick();
    assert.equal(p.healingUntil, 0);
    assert.equal(p.bandages, 2, 'no gasta la venda');
    assert.ok(sent.some((m) => m.ev === S2C.HEAL_CANCELLED && m.id === p.id), 'avisa la cancelación');
    assert.ok(!sent.some((m) => m.ev === S2C.PLAYER_HEALED), 'no avisa curación');
  } finally {
    Date.now = realNow;
  }
});
