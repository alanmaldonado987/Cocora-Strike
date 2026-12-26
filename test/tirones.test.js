// Registro de atascos y ráfagas de los pasos de entrada (server/inputStalls.js): solo mide, no cambia el movimiento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { createInputStalls, STALL_MIN_TICKS, MAX_LINES_PER_PLAYER } from '../server/inputStalls.js';

function createRoomWithPlayer() {
  const io = { emit() {}, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.phase = 'playing';
  const p = room.createFreshParticipant('p1', 'Cola');
  const x = 40;
  const z = 10;
  Object.assign(p, { alive: true, state: 'ground', x, z, y: room.map.getFloorBelowY(x, 200, z), onGround: true });
  room.players.set('p1', p);
  const file = [];
  const consola = [];
  room.inputStalls = createInputStalls({ tickMs: 50, stepsPerTick: 3, settledQueue: 9, write: (l) => file.push(l), log: (l) => consola.push(l) });
  return { room, p, file, consola };
}

function steps(from, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ seq: from + i, moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 });
  return out;
}

/** Juega `ticks` ticks mandando 3 pasos por tick, como un cliente sano. */
function playSmooth(room, p, seq, ticks) {
  for (let t = 0; t < ticks; t++) {
    room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(seq, 3) });
    seq += 3;
    room.runQueuedInputSteps(p);
  }
  return seq;
}

test('tirones: un cliente sano no deja ninguna línea y el resumen dice «sin atascos»', () => {
  const { room, p, file, consola } = createRoomWithPlayer();
  playSmooth(room, p, 1, 40);
  assert.equal(file.length, 0);
  room.inputStalls.endMatch(7);
  assert.equal(file.length, 1);
  assert.match(file[0], /RESUMEN de la partida 7 · Cola: sin atascos/);
  assert.match(consola[0], /^\[tirones\] RESUMEN/);
});

test('tirones: medio segundo sin pasos y luego todos juntos queda escrito con cuánto estuvo quieto y a qué ritmo se puso al día', () => {
  const { room, p, file } = createRoomWithPlayer();
  let seq = playSmooth(room, p, 1, 20);
  for (let t = 0; t < 10; t++) room.runQueuedInputSteps(p); // 500 ms sin pasos
  room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(seq, 30) });
  seq += 30;
  for (let t = 0; t < 12 && file.length === 0; t++) room.runQueuedInputSteps(p);
  assert.equal(file.length, 1, 'una línea por atasco');
  assert.match(file[0], /^Cola · quieto 500 ms \(iba a [\d.]+ m\/s\) · llegaron 30 pasos juntos/);
  const rate = Number(/a ×([\d.]+) del ritmo normal/.exec(file[0])?.[1]);
  assert.ok(rate > 1.5, `se puso al día más rápido de lo normal (×${rate})`);
  const dist = Number(/recorrió ([\d.]+) m/.exec(file[0])?.[1]);
  assert.ok(dist > 0.5, `se movió al ponerse al día (${dist} m)`);
  room.inputStalls.endMatch(1);
  assert.match(file[1], /Cola: 1 atascos, 500 ms quieto en total, el peor 500 ms/);
});

test('tirones: uno o dos ticks sin pasos son el vaivén normal y no cuentan', () => {
  const { room, p, file } = createRoomWithPlayer();
  let seq = playSmooth(room, p, 1, 10);
  for (let t = 0; t < STALL_MIN_TICKS - 1; t++) room.runQueuedInputSteps(p);
  room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(seq, 9) });
  seq += 9;
  playSmooth(room, p, seq, 10);
  room.inputStalls.endMatch(1);
  assert.equal(file.length, 1);
  assert.match(file[0], /sin atascos/);
});

test('tirones: los pasos que se tiran por la cola llena salen en el resumen, y cada partida empieza de cero', () => {
  const { room, p, file } = createRoomWithPlayer();
  room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(1, 12) });
  for (let k = 1; k < 7; k++) room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(1 + k * 12, 12) });
  room.runQueuedInputSteps(p);
  room.inputStalls.endMatch(1);
  assert.match(file[0], /24 pasos tirados/);
  room.inputStalls.endMatch(2);
  assert.equal(file.length, 1, 'sin jugadores medidos no hay resumen');
});

test('tirones: fuera de la partida no se mide, y las líneas por jugador tienen tope', () => {
  const { room, p, file } = createRoomWithPlayer();
  room.phase = 'lobby';
  let seq = playSmooth(room, p, 1, 5);
  for (let t = 0; t < 10; t++) room.runQueuedInputSteps(p);
  room.inputStalls.endMatch(1);
  assert.equal(file.length, 0, 'en la sala de espera no cuenta');

  room.phase = 'playing';
  seq = playSmooth(room, p, seq, 3); // hasta su primer mensaje de la partida no se le cuenta el silencio
  for (let n = 0; n < MAX_LINES_PER_PLAYER + 5; n++) {
    for (let t = 0; t < 4; t++) room.runQueuedInputSteps(p);
    seq = playSmooth(room, p, seq, 6);
  }
  assert.equal(file.length, MAX_LINES_PER_PLAYER);
  room.inputStalls.endMatch(1);
  assert.match(file.at(-1), new RegExp(`Cola: ${MAX_LINES_PER_PLAYER + 5} atascos`));
});
