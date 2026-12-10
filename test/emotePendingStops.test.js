// Un baile pedido que aún espera en el servidor (emotePending: todavía no simuló el paso con que se pidió) se quita
// igual que uno en curso con cada acción que corta el baile, y al empezar la partida o volver a la sala.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameRoom } from '../server/gameRoom.js';

function room() {
  const io = { emit() {}, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  r.startGame({ practice: true });
  const me = r.players.get('h1');
  const y = r.map.getTerrainHeightAt(40, 10);
  Object.assign(me, { state: 'ground', x: 40, y, z: 10, vx: 0, vz: 0, onGround: true, alive: true, isSwimming: false, hp: 50 });
  return { r, me };
}

const pend = (me) => {
  me.emotePending = { id: 'salsa', seq: (me.lastProcessedSeq || 0) + 50, until: Date.now() + 1500 };
};

test('curarse, recargar y recibir un golpe quitan el baile pedido en espera', () => {
  const { r, me } = room();
  pend(me);
  r.handleHeal('h1', 'bandage');
  assert.equal(me.emotePending, null, 'curarse');
  r.cancelHealForPlayer(me);
  pend(me);
  me.equipped = 'assault_rifle';
  me.weapons.assault_rifle ??= { mag: 0, reserve: 90 };
  me.weapons.assault_rifle.mag = 0;
  me.reserveAmmo = 90;
  r.startReloadForPlayer(me);
  assert.equal(me.emotePending, null, 'recargar');
  pend(me);
  r.damagePlayer(me, 5, r.players.get('h2'), 'pistol');
  assert.equal(me.emotePending, null, 'un golpe');
});

test('empezar la partida y volver a la sala quitan el baile pedido en espera', () => {
  const { r, me } = room();
  pend(me);
  r.resetToLobby(false);
  assert.equal(me.emotePending, null, 'vuelta a la sala');
  pend(me);
  r.startGame({ practice: true });
  assert.equal(me.emotePending, null, 'partida nueva');
});

test('disparar, el dron, el detonador, subirse y reanimar miran también el baile pedido', () => {
  const src = (rel) => fs.readFileSync(new URL(`../server/room/${rel}`, import.meta.url), 'utf8');
  assert.match(src('combat.js'), /if \(shooter\.emote \|\| shooter\.emotePending\) this\.stopEmote\(shooter\);/);
  assert.match(src('combat.js'), /if \(\(victim\.emote \|\| victim\.emotePending\) && !victim\.isDummy\) this\.stopEmote\(victim\);/);
  assert.match(src('drones.js'), /if \(p\.emote \|\| p\.emotePending\) this\.stopEmote\?\.\(p\);/);
  assert.match(src('placedExplosives.js'), /if \(p\.emote \|\| p\.emotePending\) this\.stopEmote\?\.\(p\);/);
  assert.match(src('vehicles.js'), /if \(p\.emote \|\| p\.emotePending\) this\.stopEmote\?\.\(p\);/);
  assert.match(src('teams.js'), /if \(reviver\.emote \|\| reviver\.emotePending\) this\.stopEmote\(reviver\);/);
  // Ningún corte que mire solo el baile en curso
  for (const f of ['combat.js', 'drones.js', 'placedExplosives.js', 'vehicles.js', 'teams.js', 'playerActions.js']) {
    assert.doesNotMatch(src(f), /if \(\w+\.emote\) this\.stopEmote/, f);
  }
});

test('modo Equipos: una ronda nueva quita el baile en curso y el pedido en espera', () => {
  const io = { emit() {}, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'a1', emit() {} }, 'A');
  r.addHumanPlayer({ id: 'b1', emit() {} }, 'B');
  r.setPlayerTeam('a1', 'A');
  r.setPlayerTeam('b1', 'B');
  r.startGame({ teams: true });
  const a = r.players.get('a1');
  const b = r.players.get('b1');
  a.emote = 'salsa#3';
  a.emoteUntil = Infinity;
  pend(b);
  r.startTeamRound();
  assert.equal(a.emote, '');
  assert.equal(a.emoteUntil, 0);
  assert.equal(b.emotePending, null);
});
