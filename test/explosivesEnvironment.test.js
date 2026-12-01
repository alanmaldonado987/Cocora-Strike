// test/explosivesEnvironment.test.js
// Efectos de los explosivos en el entorno: las explosiones cercanas rompen puertas y el fuego quema (también a
// quien sale de él durante unos segundos, y a las puertas de madera).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLAST_ENV_CONFIG } from '../shared/mapData.js';
import { GameRoom } from '../server/gameRoom.js';

function makeRoom(botCount = 0) {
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
  room.addHumanPlayer({ id: 'p1', emit() {} }, 'Tester');
  room.startGame({ autoFillBots: botCount > 0, botCount, botDifficulty: 'easy' });
  clearInterval(room.tickInterval);
  return { room, events, p: room.players.get('p1') };
}

function placeOnGround(room, e, x, z) {
  e.x = x;
  e.z = z;
  e.y = room.map.getGroundHeightAt(x, z, 60);
  e.state = 'ground';
  e.onGround = true;
}

/** Punto a `dist` metros delante de la puerta (fuera de la casa), a ras de suelo. */
function besideDoor(room, door, dist) {
  const s = -(door.swingSign || 1);
  const x = door.axis === 'x' ? door.x + s * dist : door.x;
  const z = door.axis === 'x' ? door.z : door.z + s * dist;
  return { x, y: room.map.getGroundHeightAt(x, z, door.y + 1) + 0.1, z };
}

test('explosivos: una granada a 5 m rompe la puerta', () => {
  const { room, p, events } = makeRoom();
  const door = room.map.doors[0];
  assert.ok(door && !door.destroyed);
  const at = besideDoor(room, door, 5);
  const now = Date.now();
  room.detonate(room.spawnProjectile('v2:granada-fragmentacion', p, at.x, at.y, at.z, 0, 0, 0, now), now);
  assert.equal(door.destroyed, true);
  assert.ok(events.some((e) => e.ev === 'door_state_changed' && e.payload.destroyed));
});

test('explosivos: una granada lejos (12 m) no toca la puerta', () => {
  const { room, p } = makeRoom();
  const door = room.map.doors[0];
  const at = besideDoor(room, door, 12);
  const now = Date.now();
  room.detonate(room.spawnProjectile('v2:granada-fragmentacion', p, at.x, at.y, at.z, 0, 0, 0, now), now);
  assert.equal(door.hp, door.maxHp);
});

test('fuego: el molotov que estalla en alto quema igual en el suelo y quien sale sigue ardiendo', () => {
  const { room, p, events } = makeRoom(1);
  const bot = [...room.players.values()].find((q) => q.isBot);
  placeOnGround(room, p, 60, 10);
  placeOnGround(room, bot, 61, 10);
  bot.ai = null;
  const now = Date.now();
  // Estalla a 1.9 m del suelo (choque contra una pared o un jugador)
  room.detonate(room.spawnProjectile('v2:molotov', p, 61, bot.y + 1.9, 10, 0, 0, 0, now), now);
  const area = room.areaEffects.find((a) => a.kind === 'fire');
  assert.ok(area);
  assert.ok(Math.abs(area.y - bot.y) < 0.5, `el fuego quedó a ${area.y - bot.y} m del suelo`);
  for (let i = 0; i < 20; i++) room.updateAreaEffects(0.05, now + i * 50);
  assert.ok(bot.hp < 100, 'el bot en el fuego pierde vida');
  assert.ok(p.hp < 100, 'el jugador en el borde del fuego pierde vida');
  assert.ok(events.some((e) => e.ev === 'player_burning' && e.payload.playerId === 'p1'));
  // Sale del fuego: sigue ardiendo y luego se apaga
  placeOnGround(room, p, 80, 10);
  const hpOut = p.hp;
  for (let i = 20; i < 60; i++) room.updateAreaEffects(0.05, now + i * 50);
  assert.ok(p.hp < hpOut, 'sigue quemándose al salir');
  const hpAfterBurn = p.hp;
  const late = now + 60 * 50 + BLAST_ENV_CONFIG.burnMs + 500;
  for (let i = 0; i < 20; i++) room.updateAreaEffects(0.05, late + i * 50);
  assert.equal(p.hp, hpAfterBurn, 'se apaga pasado el tiempo de ardor');
});

test('fuego: quema las puertas de madera que toca', () => {
  const { room, p } = makeRoom();
  const door = room.map.doors[0];
  const at = besideDoor(room, door, 1);
  const now = Date.now();
  room.detonate(room.spawnProjectile('v2:molotov', p, at.x, at.y, at.z, 0, 0, 0, now), now);
  for (let i = 0; i < 140; i++) room.updateAreaEffects(0.05, now + i * 50);
  assert.equal(door.destroyed, true, `vida de la puerta: ${door.hp}`);
});
