// Reanimar a distancia: los bots se acercan hasta ~0.9 m del cuerpo antes de empezar; quien reanima desde más lejos
// acerca solo a la vista su cuerpo de rodillas (como mucho REVIVE_SHIFT_MAX) para que la mano llegue al pecho, y el
// cliente ofrece reanimar desde una distancia a la que eso basta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_TEAM_CONFIG } from '../shared/teamMode.js';
import { GameRoom } from '../server/gameRoom.js';
import { BOT_REVIVE_START_M, REVIVE_RANGE } from '../server/room/teams.js';
import { WATER_LEVEL } from '../shared/config.js';
import { isSwimmingAt } from '../shared/mapData.js';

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
    // (frena en el último tramo de su ruta: bots.js con arrive)
    assert.ok(g.speed > 7 && g.arrive && g.arrive.speed < 3 && g.arrive.within >= 2 && Math.abs(g.arrive.dist - 1.95) < 0.01, JSON.stringify(g));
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
  // (el cliente la reexporta de shared/revive.js: la misma regla con la que el servidor mueve la caja de impacto)
  const mod = await import('../client/js/player/reviveTarget.js');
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
  // (la regla y el fundido, los de shared/revive.js: los mismos que mueven la caja de impacto en el servidor)
  assert.match(src, /function stepReviveShift\(dt\) \{[\s\S]*?reviveShiftGoal\(0, 0, _reviveGoal\.x, _reviveGoal\.z, _shiftGoal\)[\s\S]*?stepReviveShiftToward\(_shiftCur, _shiftGoal, dt, grounded\)/);
  assert.match(src, /reviveYawFor\(_reviveGoal\.x - st\.reviveShiftX, _reviveGoal\.z - st\.reviveShiftZ, REVIVE_HIP_SIDE\)/);
  const fn = /function stepReviveShift\(dt\) \{[\s\S]*?\n {2}\}\n/.exec(src)[0];
  assert.doesNotMatch(fn, /root\.position/);
});

/** Orilla de agua de nadar: un punto en tierra (sin nadar) y otro en el agua a `gap` m hacia el agua. */
function bankOf(map, gap) {
  for (let z = -300; z <= 300; z += 7) {
    for (let x = -400; x <= 400; x += 0.5) {
      const y = map.getGroundHeightAt(x, z, 60);
      if (!Number.isFinite(y) || isSwimmingAt(map, x, y, z)) continue;
      for (const dir of [1, -1]) {
        const wx = x + dir * gap;
        const wy = Math.min(map.getGroundHeightAt(wx, z, 60), WATER_LEVEL - 1);
        // El agua empieza ya en el paso siguiente (a menos de medio metro)
        const sx = x + dir * 0.3;
        if (isSwimmingAt(map, wx, wy, z) && isSwimmingAt(map, sx, Math.min(map.getGroundHeightAt(sx, z, 60), WATER_LEVEL - 1), z)) {
          return { land: { x, y, z }, water: { x: wx, y: wy, z } };
        }
      }
    }
  }
  return null;
}

test('bots: con el cuerpo en agua de nadar o el paso siguiente en ella, reviven desde la orilla; lejos, ese cuerpo no se busca', () => {
  withFakeClock(() => {
    const { room, h, ally } = roomWithDownedAlly();
    const bank = bankOf(room.map, 1.5);
    assert.ok(bank, 'hay una orilla en el mapa');
    h.deathPos = { ...bank.water };
    Object.assign(ally, { x: bank.land.x, y: bank.land.y, z: bank.land.z, isSwimming: false, onGround: true });
    assert.ok(room.reviveStepSwims(ally, h.deathPos, 2.4));
    const g = room.botTeamGoal(ally);
    assert.equal(g.kind, 'revive');
    assert.equal(g.speed, 0, 'no da el paso al agua');
    assert.deepEqual(g.goal, { x: ally.x, z: ally.z });
    assert.equal(ally.reviving?.targetId, 'h', 'revive desde donde está (a 1.5 m)');
    // Lejos (a 6 m, el agua en medio): no va a nado hacia él
    room.cancelRevive(ally);
    const dx = bank.water.x - bank.land.x;
    ally.x = bank.water.x - Math.sign(dx) * 0.5;
    ally.y = room.map.getGroundHeightAt(ally.x, ally.z, 60);
    h.deathPos = { x: bank.water.x + Math.sign(dx) * 6, y: bank.water.y, z: bank.water.z };
    if (isSwimmingAt(room.map, h.deathPos.x, h.deathPos.y, h.deathPos.z) || room.reviveStepSwims(ally, h.deathPos, 7.2)) {
      const far = room.botTeamGoal(ally);
      assert.notEqual(far?.kind, 'revive', 'ese cuerpo no se busca a nado');
    }
  });
});

test('bots.js: frena solo en el último tramo de la ruta; un enemigo o una ronda nueva reinician la espera junto al cuerpo', () => {
  const bots = fs.readFileSync(new URL('../server/room/bots.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(bots, /if \(reviveArrive && \(!waypoint \|\| waypoint === desiredGoal\) && reviveArrive\.dist <= reviveArrive\.within\) \{\n\s*moveSpeed = Math\.min\(moveSpeed, reviveArrive\.speed\);/);
  assert.match(bots, /\} else if \(nearestEnemy\) \{\n\s*if \(bot\.reviving\) this\.cancelRevive\(bot\);[\s\S]*?ai\.reviveNearId = null;\n\s*ai\.reviveNearSince = 0;/);
  const teams = fs.readFileSync(new URL('../server/room/teams.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(teams, /p\.ai\.nextDecisionAt = 0;\n\s*p\.ai\.reviveNearId = null;\n\s*p\.ai\.reviveNearSince = 0;/);
});

