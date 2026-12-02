// Modo práctica: muñecos de tiro con vida infinita, zona que no se cierra y cargadores llenos al empezar
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { DUMMY_COUNT, dummyLayout } from '../server/room/dummies.js';

function practiceRoom() {
  const events = [];
  const io = { emit(ev, d) { events.push([ev, d]); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.startGame({ practice: true });
  return { r, events, me: r.players.get('h1') };
}
const dummies = (r) => [...r.players.values()].filter((p) => p.isDummy);

test('práctica: los muñecos aparecen delante del jugador al aterrizar', () => {
  const { r, me } = practiceRoom();
  assert.equal(dummies(r).length, 0, 'en el avión todavía no hay muñecos');
  Object.assign(me, { state: 'ground', x: 0, z: 0, yaw: 0 });
  r.maybeSpawnPracticeDummies(me);
  const ds = dummies(r);
  assert.equal(ds.length, DUMMY_COUNT);
  assert.ok(DUMMY_COUNT >= 20, 'muchos muñecos');
  // yaw 0 → adelante es +z: todos quedan delante (algunos pueden acercarse si caían en el río)
  for (const d of ds) {
    assert.ok(d.z > 0, `${d.name} delante`);
    assert.equal(d.alive, true);
    assert.equal(d.state, 'ground');
  }
  // Solo una vez: otro aterrizaje no los vuelve a crear
  r.maybeSpawnPracticeDummies(me);
  assert.equal(dummies(r).length, DUMMY_COUNT);
});

test('práctica: los muñecos tienen vida infinita y no cuentan como vivos', () => {
  const { r, events, me } = practiceRoom();
  Object.assign(me, { state: 'ground', x: 0, z: 0, yaw: 0 });
  r.placePracticeDummies(me);
  const d = dummies(r)[0];
  for (let i = 0; i < 20; i++) r.damagePlayer(d, 80, me, 'gun');
  assert.equal(d.alive, true);
  assert.equal(d.hp, d.maxHp);
  const dmg = events.filter(([ev, e]) => ev === S2C.PLAYER_DAMAGED && e.targetId === d.id);
  assert.equal(dmg.length, 20, 'cada impacto se avisa (marcador de impacto y número de daño)');
  assert.equal(dmg[0][1].hp, d.maxHp - 80);
  assert.equal(me.kills, 0);
  assert.equal(r.getAliveCount(), 1, 'solo el humano cuenta como vivo');
  // Si el humano muere, la práctica termina aunque los muñecos sigan en pie
  r.damagePlayer(me, 999, null, 'storm');
  assert.equal(r.phase, 'ended');
});

test('práctica: «traer los muñecos aquí» los mueve sin crear más; al volver a la sala desaparecen', () => {
  const { r, me } = practiceRoom();
  Object.assign(me, { state: 'ground', x: 0, z: 0, yaw: 0, alive: true });
  r.placePracticeDummies(me);
  Object.assign(me, { x: 50, z: 50, yaw: Math.PI / 2 });
  r.handlePracticeDummiesHere('h1');
  const ds = dummies(r);
  assert.equal(ds.length, DUMMY_COUNT);
  assert.ok(ds.every((d) => d.x > 50), 'yaw π/2 → adelante es +x');
  r.resetToLobby(false);
  assert.equal(dummies(r).length, 0);
});

test('práctica: la zona no se cierra', () => {
  const { r } = practiceRoom();
  const radius = r.storm.radius;
  for (let i = 0; i < 6000; i++) r.updateStorm(0.1); // 10 minutos
  assert.equal(r.storm.radius, radius);
});

test('práctica: GAME_STARTED trae los cargadores llenos del humano', () => {
  const { events } = practiceRoom();
  const started = events.find(([ev]) => ev === S2C.GAME_STARTED)[1];
  const w = started.practiceLoadouts.h1.weapons;
  assert.ok(w.pistol.unlocked && w.pistol.mag > 0);
  assert.ok(w.assault_rifle.mag > 0);
  assert.ok(w.rocket_launcher.reserve > 0);
});

test('dummyLayout: filas cada vez más lejos', () => {
  const spots = dummyLayout({ x: 0, z: 0, yaw: 0 });
  assert.equal(spots.length, DUMMY_COUNT);
  assert.ok(Math.max(...spots.map((s) => s.z)) >= 100, 'hay blancos a distancia de francotirador');
});
