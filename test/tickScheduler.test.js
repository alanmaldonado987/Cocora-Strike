// test/tickScheduler.test.js
// Ritmo del tick del servidor (auditoría C13): cada tick tiene su hora fija, el retraso de un disparo no se arrastra
// (con setInterval se sumaba y tocaban dos ticks seguidos cada pocas vueltas) y, tras un atasco, solo el último tick
// debido manda instantánea.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueTicks, delayUntil, createTickStats } from '../server/room/tickScheduler.js';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';

const TICK = 50;

test('dueTicks: a su hora un tick; un poco antes (tolerancia) también; antes de eso, ninguno', () => {
  assert.deepEqual(dueTicks(1000, 1000, TICK, 4, 4), { ticks: 1, nextAt: 1050, resync: false });
  assert.deepEqual(dueTicks(997, 1000, TICK, 4, 4), { ticks: 1, nextAt: 1050, resync: false });
  assert.deepEqual(dueTicks(990, 1000, TICK, 4, 4), { ticks: 0, nextAt: 1000, resync: false });
  // Tarde pero dentro del mismo tick: la hora del siguiente no se mueve (no se arrastra el retraso)
  assert.deepEqual(dueTicks(1012, 1000, TICK, 4, 4), { ticks: 1, nextAt: 1050, resync: false });
  // Atasco de 120 ms: tres ticks debidos
  assert.deepEqual(dueTicks(1120, 1000, TICK, 4, 4), { ticks: 3, nextAt: 1150, resync: false });
  // Pausa larga: se retoma desde ahora con un solo tick
  assert.deepEqual(dueTicks(1400, 1000, TICK, 4, 4), { ticks: 1, nextAt: 1450, resync: true });
});

test('temporizador de Windows (~15.6 ms de grano): sin ticks dobles por deriva y 20 ticks por segundo de media', () => {
  // Simulación: cada setTimeout dispara en el siguiente múltiplo de 15.625 ms después de lo pedido (lo medido en el
  // portátil). Con setInterval(50) salían vueltas de ~62.5 ms y cada ~4 una con dos ticks (dos instantáneas juntas).
  const Q = 15.625;
  const fireAt = (now, delay) => Math.ceil((now + delay) / Q) * Q;
  let now = 0;
  let nextAt = TICK;
  let at = fireAt(now, TICK);
  let ticks = 0;
  let doubles = 0;
  const emits = [];
  while (at < 60_000) {
    now = at;
    const due = dueTicks(now, nextAt, TICK, 4, 4);
    nextAt = due.nextAt;
    ticks += due.ticks;
    if (due.ticks > 1) doubles++;
    if (due.ticks > 0) emits.push(now);
    at = fireAt(now, delayUntil(now, nextAt));
  }
  assert.equal(doubles, 0, 'ninguna vuelta con dos ticks');
  assert.ok(Math.abs(ticks - 1200) <= 1, `${ticks} ticks en 60 s`);
  const gaps = emits.slice(1).map((t, i) => t - emits[i]);
  assert.ok(Math.min(...gaps) >= 30, `instantáneas separadas (mín ${Math.min(...gaps)} ms)`);
  assert.ok(Math.max(...gaps) <= 70, `sin huecos largos (máx ${Math.max(...gaps)} ms)`);

  // Lo de antes, para comparar: setInterval(50) con acumulador
  let acc = 0;
  let last = 0;
  let oldDoubles = 0;
  for (let t = fireAt(0, TICK); t < 60_000; t = fireAt(t, TICK)) {
    acc += t - last;
    last = t;
    let n = 0;
    while (acc >= TICK - 4) {
      acc -= TICK;
      n++;
    }
    if (n > 1) oldDoubles++;
  }
  assert.ok(oldDoubles > 100, `antes: ${oldDoubles} vueltas con dos ticks en 60 s`);
});

test('delayUntil nunca es negativo y pide 1 ms de menos', () => {
  assert.equal(delayUntil(1000, 1050), 49);
  assert.equal(delayUntil(1000, 1000.5), 0);
  assert.equal(delayUntil(1100, 1050), 0);
});

test('medidas del tick: p50/p95/máximo de duración y retraso, recuperaciones y pausas', () => {
  const st = createTickStats(4);
  assert.equal(st.snapshot().samples, 0);
  for (const [d, l] of [[1, 0], [2, 1], [3, 2], [10, 9], [4, 3]]) st.record(d, l);
  st.noteCatchup(3, false);
  st.noteCatchup(1, true);
  const s = st.snapshot();
  assert.equal(s.samples, 4, 'anillo de 4');
  assert.equal(s.tickMs.max, 10);
  assert.equal(s.lateMs.p50, 2); // quedan 1, 2, 3 y 9
  assert.equal(s.catchups, 1);
  assert.equal(s.resyncs, 1);
});

test('GameRoom: tras un atasco se simulan los ticks debidos pero sale una sola instantánea', () => {
  const sent = [];
  const io = { emit(ev) { sent.push(ev); }, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.phase = 'playing';
  const p = room.createFreshParticipant('p1', 'Ritmo');
  Object.assign(p, { alive: true, state: 'ground', x: 40, z: 10, y: room.map.getFloorBelowY(40, 200, 10), onGround: true });
  room.players.set('p1', p);
  const realTick = room.tick.bind(room);
  let ticks = 0;
  room.tick = () => {
    ticks++;
    realTick();
  };
  const clock0 = room._tickClockMs;
  room._tickNextAt = performance.now() - 120;
  sent.length = 0;
  room.runScheduledTicks();
  assert.equal(ticks, 3);
  assert.equal(sent.filter((e) => e === S2C.WORLD_TICK).length, 1, 'una instantánea, no tres a la vez');
  assert.equal(room._tickClockMs - clock0, 150, 'la hora del tick avanza por cada tick simulado');
  assert.equal(room._emitWorldTick, true);
  assert.equal(room.tickStats.snapshot().catchups, 1);

  // Un tick a su hora sí manda la suya
  room._tickNextAt = performance.now();
  sent.length = 0;
  room.runScheduledTicks();
  assert.equal(sent.filter((e) => e === S2C.WORLD_TICK).length, 1);
  // Llamado a mano (tests) sin armar otro temporizador
  assert.equal(typeof room.tick, 'function');
});

test('GameRoom: si la vuelta del temporizador falla, se registra, no sale del callback y el siguiente tick queda armado', () => {
  const io = { emit() {}, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  const first = room.tickInterval;
  room.runScheduledTicks = () => {
    throw new Error('fallo fuera del tick');
  };
  const logged = [];
  const realError = console.error;
  console.error = (...a) => logged.push(a);
  try {
    assert.doesNotThrow(() => room._onTickTimer(), 'un throw en el callback de setTimeout tumbaría Node');
    clearTimeout(room.tickInterval);
    room._onTickTimer();
  } finally {
    console.error = realError;
    clearTimeout(room.tickInterval);
  }
  assert.notEqual(room.tickInterval, first, 'temporizador nuevo');
  assert.equal(logged.length, 1, 'registrado (uno cada 5 s como mucho)');
});
