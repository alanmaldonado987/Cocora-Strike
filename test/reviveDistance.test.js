// Reanimar a distancia: los bots se acercan hasta ~0.9 m del cuerpo antes de empezar; quien reanima desde más lejos
// acerca solo a la vista su cuerpo de rodillas (como mucho REVIVE_SHIFT_MAX) para que la mano llegue al pecho, y el
// cliente ofrece reanimar desde una distancia a la que eso basta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_TEAM_CONFIG } from '../shared/teamMode.js';
import { GameRoom } from '../server/gameRoom.js';
import { BOT_REVIVE_START_M, REVIVE_RANGE } from '../server/room/teams.js';

const read = (rel) => fs.readFileSync(new URL(`../client/js/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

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

/** Sala de Equipos 2v2 con un humano: el humano cae y queda su bot aliado. */
function roomWithDownedAlly() {
  const io = { emit() {}, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.addHumanPlayer({ id: 'h', emit() {} }, 'Humano');
  room.setPlayerTeam('h', 'A');
  room.setTeamConfig({ ...DEFAULT_TEAM_CONFIG, preset: '2v2', fillBots: true, planeDrop: false, revive: true });
  room.startGame({ teams: true });
  const h = room.players.get('h');
  const ally = [...room.players.values()].find((p) => p.isBot && p.team === h.team);
  const enemy = [...room.players.values()].find((p) => p.isBot && p.team !== h.team);
  room.damagePlayer(h, 999, enemy, 'rifle');
  assert.equal(h.alive, false);
  assert.ok(h.deathPos);
  Object.assign(ally, { x: h.deathPos.x, y: h.deathPos.y, z: h.deathPos.z, state: 'ground', alive: true });
  return { room, h, ally };
}

test('bots: van hasta BOT_REVIVE_START_M del cuerpo (frenando al llegar) y solo entonces empiezan a revivir', () => {
  withFakeClock(() => {
    const { room, h, ally } = roomWithDownedAlly();
    assert.ok(BOT_REVIVE_START_M <= 0.95 && BOT_REVIVE_START_M >= 0.7);
    // A 1.95 m (donde antes empezaba) sigue acercándose, despacio
    ally.x = h.deathPos.x + 1.95;
    let g = room.botTeamGoal(ally);
    assert.equal(g.kind, 'revive');
    assert.ok(g.speed > 0 && g.speed < 3, `frena al llegar (${g.speed})`);
    assert.equal(ally.reviving ?? null, null);
    // Lejos, a la carrera
    ally.x = h.deathPos.x + 8;
    g = room.botTeamGoal(ally);
    assert.ok(g.speed > 7);
    // A 0.85 m empieza
    ally.x = h.deathPos.x + 0.85;
    g = room.botTeamGoal(ally);
    assert.equal(g.speed, 0);
    assert.equal(ally.reviving?.targetId, 'h');
  });
});

test('bots: si algo no les deja acercarse, empiezan igual tras un momento cerca (sin pasar de REVIVE_RANGE)', () => {
  withFakeClock((advance) => {
    const { room, h, ally } = roomWithDownedAlly();
    ally.x = h.deathPos.x + 1.6;
    room.botTeamGoal(ally);
    advance(800);
    room.botTeamGoal(ally);
    assert.equal(ally.reviving ?? null, null, 'aún esperando a acercarse');
    advance(800);
    room.botTeamGoal(ally);
    assert.equal(ally.reviving?.targetId, 'h', 'atascado: empieza');
    assert.ok(1.6 <= REVIVE_RANGE * 0.75);
  });
});

test('reviveShiftFor: nada cerca, lo que falte después y como mucho REVIVE_SHIFT_MAX', async () => {
  const src = read('player/reviveTarget.js');
  const shared = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(src.replace("from 'three'", `from '${shared}'`)).toString('base64')}`);
  const { reviveShiftFor, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX } = mod;
  assert.ok(REVIVE_SHIFT_MAX <= 0.9, 'tope pequeño');
  assert.equal(reviveShiftFor(0.5, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX), 0);
  assert.equal(reviveShiftFor(REVIVE_SHIFT_FROM, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX), 0);
  assert.ok(Math.abs(reviveShiftFor(REVIVE_SHIFT_FROM + 0.3, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX) - 0.3) < 1e-9);
  assert.equal(reviveShiftFor(5, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX), REVIVE_SHIFT_MAX);
  assert.equal(reviveShiftFor(NaN, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX), 0);
  // El cliente ofrece reanimar desde donde, con el tope, la mano llega: pecho a ~0.25 m de la raíz del caído y alcance
  // medido en el arnés de ~1.87 m de la raíz al pecho con el cuerpo acercado REVIVE_SHIFT_MAX (sin acercar, ~1.0 m)
  const range = Number(/export const CLIENT_REVIVE_RANGE = ([\d.]+);/.exec(read('ui/teamHud.js'))[1]);
  assert.ok(range + 0.25 - REVIVE_SHIFT_MAX <= 1.0, `rango ${range}`);
  assert.ok(range < REVIVE_RANGE, 'margen para la latencia con el servidor');
  // Los bots, sin apenas acercar el cuerpo
  assert.ok(BOT_REVIVE_START_M + 0.25 - REVIVE_SHIFT_FROM <= 0.4);
});

test('soldierAvatar: solo se acerca el cuerpo de rodillas (la raíz no se mueve), suave, y el giro sale desde ahí', () => {
  const src = read('player/soldierAvatar.js');
  assert.match(src, /stepReviveShift\(dt\);\n\s*body\.position\.x = st\.reviveShiftX;\n\s*body\.position\.z = st\.reviveShiftZ;/);
  assert.match(src, /function stepReviveShift\(dt\) \{[\s\S]*?reviveShiftFor\(d, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX\)[\s\S]*?Math\.min\(1, dt \* REVIVE_SHIFT_RATE\)/);
  assert.match(src, /reviveYawFor\(_reviveGoal\.x - st\.reviveShiftX, _reviveGoal\.z - st\.reviveShiftZ, REVIVE_HIP_SIDE\)/);
  const fn = /function stepReviveShift\(dt\) \{[\s\S]*?\n {2}\}\n/.exec(src)[0];
  assert.doesNotMatch(fn, /root\.position/);
});
