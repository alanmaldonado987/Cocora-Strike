// Cola de entradas del servidor: los pasos del cliente se consumen a ritmo fijo en el tick (fluidez para los demás
// jugadores y sin speedhack enviando más pasos de los que permite el tiempo real).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { INPUT_QUEUE_MAX, BURST_EXTRA_PER_TICK } from '../server/room/playerActions.js';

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
  return { room, p };
}

function steps(from, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ seq: from + i, moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 });
  return out;
}

test('cola de entradas: los pasos se encolan y el tick consume 3 por tick (50 ms)', () => {
  const { room, p } = createRoomWithPlayer();
  room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(1, 6) });
  assert.equal(p.inputQueue.length, 6, 'al llegar no se simula nada');
  assert.equal(p.lastProcessedSeq || 0, 0);
  room.runQueuedInputSteps(p);
  assert.equal(p.lastProcessedSeq, 3);
  room.runQueuedInputSteps(p);
  assert.equal(p.lastProcessedSeq, 6);
  assert.equal(p.inputQueue.length, 0);
});

test('cola de entradas: un cliente que envía de más no avanza más rápido que el tiempo real', () => {
  const { room, p } = createRoomWithPlayer();
  // 10 ticks (0,5 s de tiempo real) pero el cliente manda 120 pasos (2 s): speedhack x4
  const startX = p.x;
  let seq = 1;
  for (let t = 0; t < 10; t++) {
    room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(seq, 12) });
    seq += 12;
    room.runQueuedInputSteps(p);
  }
  // Como mucho 3 pasos por tick + 1 de recuperación (<= 40 pasos de 1/60 s): caminando a 5,5 m/s son ~3,7 m.
  // Con el speedhack x4 habría recorrido ~11 m. Los pasos sobrantes se descartan (la cola está acotada).
  const moved = p.x - startX;
  assert.ok(moved > 1.5 && moved < 4.2, `recorrió ${moved.toFixed(2)} m en 0,5 s`);
  assert.ok(p.inputQueue.length <= INPUT_QUEUE_MAX, 'la cola está acotada');
});

test('cola de entradas: un paquete que llega tarde se recupera sin perder pasos', () => {
  const { room, p } = createRoomWithPlayer();
  // Tick sin datos (paquete retrasado por el Wi-Fi) y luego llegan 6 pasos juntos
  room.runQueuedInputSteps(p);
  room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(1, 6) });
  room.runQueuedInputSteps(p);
  assert.equal(p.lastProcessedSeq, 6, 'el crédito del tick vacío permite ponerse al día');
});

test('cola de entradas: pasos repetidos o fuera de orden se ignoran y la ruta x/y/z ya no mueve al jugador', () => {
  const { room, p } = createRoomWithPlayer();
  room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(1, 3) });
  room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(2, 3) });
  assert.deepEqual(p.inputQueue.map((s) => s.seq), [1, 2, 3, 4]);
  const before = { x: p.x, y: p.y, z: p.z };
  room.handlePlayerInput('p1', { x: p.x + 10, y: p.y + 5, z: p.z, isVaulting: true });
  assert.deepEqual({ x: p.x, y: p.y, z: p.z }, before, 'posición declarada por el cliente ignorada');
});

test('tick programado: un error dentro del tick no detiene la sala', () => {
  const { room } = createRoomWithPlayer();
  const realTick = room.tick;
  let calls = 0;
  room.tick = () => {
    calls++;
    throw new Error('fallo simulado');
  };
  const realError = console.error;
  console.error = () => {};
  try {
    room._tickNextAt = performance.now() - 120; // tres ticks debidos
    assert.doesNotThrow(() => room.runScheduledTicks());
    assert.ok(calls >= 2, `se intentaron los ticks pendientes (${calls})`);
  } finally {
    console.error = realError;
    room.tick = realTick;
  }
});

test('cola de entradas: a 4 FPS con el Wi-Fi juntando 4 fotogramas (60 pasos) no se pierde ninguno', () => {
  const { room, p } = createRoomWithPlayer();
  assert.ok(INPUT_QUEUE_MAX >= 60);
  // 4 fotogramas de 0.25 s (15 pasos, en paquetes de 12 + 3) que llegan todos juntos tras un hueco de 1 s
  for (let t = 0; t < 20; t++) room.runQueuedInputSteps(p); // ticks sin datos
  let seq = 1;
  for (let f = 0; f < 4; f++) {
    room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(seq, 12) });
    room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(seq + 12, 3) });
    seq += 15;
  }
  assert.equal(p.inputQueue.length, 60, 'ningún paso descartado');
  let ticks = 0;
  let prev = 0;
  while ((p.lastProcessedSeq || 0) < 60 && ticks < 40) {
    room.runQueuedInputSteps(p);
    const done = p.lastProcessedSeq || 0;
    assert.ok(done - prev <= 3 * 3 + 1 + BURST_EXTRA_PER_TICK, `como mucho el crédito y la ráfaga por tick (${done - prev})`);
    prev = done;
    ticks++;
  }
  assert.equal(p.lastProcessedSeq, 60, 'se simulan todos (sin rebote)');
  assert.ok(ticks <= 11, `la ráfaga se vacía en ~0.5 s (${ticks} ticks; con solo +1 por tick eran ~2.5 s)`);
  // En toda la ventana (1 s de atasco + vaciado) no se simula más tiempo del real más el +1 de siempre
  assert.ok(60 <= (20 + ticks) * 3 + ticks, 'sin ventaja de velocidad media');
});

test('cola de entradas: enviando al doble durante 5 s no se consumen más de 4 pasos por tick', () => {
  const { room, p } = createRoomWithPlayer();
  let seq = 1;
  let consumed = 0;
  const TICKS = 100;
  for (let t = 0; t < TICKS; t++) {
    room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(seq, 6) }); // 6 pasos por tick = x2
    seq += 6;
    const queued = p.inputQueue.length;
    room.runQueuedInputSteps(p);
    const n = queued - p.inputQueue.length;
    assert.ok(n <= 3 + 1 + 9, `tick ${t}: ${n} pasos`);
    consumed += n;
  }
  // 3 por tick de tiempo real más 1 de recuperación con la cola llena (y el crédito inicial)
  assert.ok(consumed <= TICKS * 4 + 9, `consumidos ${consumed} en ${TICKS} ticks`);
  assert.ok(consumed >= TICKS * 3, 'al menos el tiempo real');
  assert.ok(p.inputQueue.length <= INPUT_QUEUE_MAX, 'lo que sobra se descarta (cola acotada)');
});

test('cola de entradas: atascar y soltar a ráfagas una y otra vez no da más velocidad media que el tiempo real', () => {
  const { room, p } = createRoomWithPlayer();
  let seq = 1;
  let consumed = 0;
  let ticks = 0;
  // 5 ciclos de: 10 ticks sin mandar nada y luego una ráfaga de 60 pasos (el doble de lo que tocaba)
  for (let cycle = 0; cycle < 5; cycle++) {
    for (let t = 0; t < 10; t++, ticks++) room.runQueuedInputSteps(p);
    for (let k = 0; k < 5; k++) {
      room.handlePlayerInput('p1', { yaw: 0, pitch: 0, steps: steps(seq, 12) });
      seq += 12;
    }
    for (let t = 0; t < 10; t++, ticks++) {
      const q = p.inputQueue.length;
      room.runQueuedInputSteps(p);
      consumed += q - p.inputQueue.length;
    }
  }
  // Tiempo real: 3 pasos por tick; como antes, +1 por tick con la cola cargada
  assert.ok(consumed <= ticks * 3 + ticks / 2 + 9, `consumidos ${consumed} en ${ticks} ticks`);
});
