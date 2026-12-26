// El cliente de Socket.IO de hoy contra el servidor de Rust (rust/cocora-server). Fase 2a de docs/MIGRACION_RUST.md: si
// esto pasa, el servidor se puede cambiar sin tocar client/.
// Sin el binario compilado (cargo build -p cocora-server --manifest-path rust/Cargo.toml), las pruebas se saltan.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRNG } from '../shared/math.js';
import { connect, frozenClient, memoryMb, nextEvent, serverBinary, startServer } from '../tools/rust/pruebaSocket.mjs';

/** El tope de un mensaje (`MAX_CLIENT_MESSAGE_BYTES` de rust/cocora-server/src/limpieza.rs). */
const MAX_CLIENT_MESSAGE_BYTES = 64 * 1024;
const TICK_MS = 50;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Socket.IO en Rust', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: true }, () => {
  let server;
  before(async () => { server = await startServer(['--eco']); });
  after(() => server.stop());

  test('/health contesta', async () => {
    const res = await fetch(`${server.url}/health`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).status, 'ok');
  });

  test('anuncia el latido y el tope de mensaje que esperan los navegadores', async () => {
    const res = await fetch(`${server.url}/socket.io/?EIO=4&transport=polling`);
    const open = JSON.parse((await res.text()).slice(1));
    assert.equal(open.pingInterval, 10000);
    assert.equal(open.pingTimeout, 20000);
    assert.equal(open.maxPayload, MAX_CLIENT_MESSAGE_BYTES);
    assert.deepEqual(open.upgrades, ['websocket']);
  });

  for (const transport of ['websocket', 'polling']) {
    describe(transport, () => {
      let socket;
      before(async () => { socket = await connect(server.url, { transports: [transport], upgrade: false }); });
      after(() => socket.close());

      test('un objeto vuelve igual', async () => {
        const sent = {
          name: 'Ñandú «1»', yaw: -1.2345678901234567, seq: 4294967295, tiny: 5e-324, huge: 1.7976931348623157e308,
          ok: true, none: null, steps: [{ seq: 1, dt: 0.05 }, { seq: 2, dt: 1 / 60 }]
        };
        const reply = nextEvent(socket, 'eco', (d) => d.name === sent.name);
        socket.emit('eco', sent);
        assert.deepEqual(await reply, sent);
      });

      test('2.000 decimales al azar vuelven con los mismos bits', async () => {
        const rng = createRNG(7);
        const sent = Array.from({ length: 2000 }, () => (rng() - 0.5) * 10 ** Math.floor(rng() * 40 - 20) + rng() / 2 ** 31);
        const reply = nextEvent(socket, 'eco', (d) => d?.length === sent.length);
        socket.emit('eco', sent);
        assert.deepEqual((await reply).filter((x, i) => !Object.is(x, sent[i])), []);
      });

      test('el world_tick trae sus bytes', async () => {
        const { n, b } = await nextEvent(socket, 'world_tick');
        const bytes = new Uint8Array(b);
        assert.equal(bytes.length, 800);
        assert.ok(bytes.every((byte, i) => byte === (n + i) % 256), 'los bytes que mandó el servidor');
      });

      test('1.000 mensajes seguidos vuelven en orden', async () => {
        const got = [];
        const done = nextEvent(socket, 'eco', (d) => typeof d === 'number' && got.push(d) === 1000);
        for (let i = 0; i < 1000; i++) socket.emit('eco', i);
        await done;
        assert.deepEqual(got, Array.from({ length: 1000 }, (_, i) => i));
      });

      test('un mensaje de más del tope cierra esa conexión y no las otras', async () => {
        const big = await connect(server.url, { transports: [transport], upgrade: false });
        const almost = 'x'.repeat(MAX_CLIENT_MESSAGE_BYTES - 100);
        const reply = nextEvent(big, 'eco');
        big.emit('eco', almost);
        assert.equal(await reply, almost, 'justo debajo del tope pasa');
        const closed = nextEvent(big, 'disconnect');
        big.emit('eco', 'x'.repeat(MAX_CLIENT_MESSAGE_BYTES + 1));
        await closed;
        const other = nextEvent(socket, 'eco', (d) => d === 'sigo aquí');
        socket.emit('eco', 'sigo aquí');
        await other;
      });
    });
  }

  test('empieza por sondeo y sube a WebSocket, como el respaldo del cliente', async () => {
    const socket = await connect(server.url, { transports: ['polling', 'websocket'] });
    // Un solo oyente para todos: si dos ticks llegan juntos, esperar uno y luego el otro se salta el segundo
    const seen = [];
    socket.on('world_tick', ({ n }) => seen.push(n));
    if (socket.io.engine.transport.name !== 'websocket') {
      await new Promise((resolve) => socket.io.engine.once('upgrade', resolve));
    }
    const last = (await nextEvent(socket, 'world_tick')).n + 3;
    await nextEvent(socket, 'world_tick', ({ n }) => n >= last);
    assert.deepEqual(seen, seen.map((_, i) => seen[0] + i), 'no se pierde ningún tick al subir');
    socket.close();
  });
});

// Con ticks de 200 KB, 10 s sin leer serían 40 MB en la cola: con los de verdad (unos 800 bytes) cabrían en la del sistema
// y no se vería nada.
test('un cliente que deja de leer 10 s no llena la memoria ni retrasa a los otros, y vuelve con un fotograma clave', {
  skip: serverBinary() ? false : 'falta compilar cocora-server'
}, async () => {
  const server = await startServer(['--eco', '--bytes-tick', '200000']);
  try {
    const healthy = await connect(server.url, { transports: ['websocket'] });
    await nextEvent(healthy, 'world_tick', ({ n }) => n > 20);
    const client = frozenClient(server.url, 10_000);
    client.ticks.catch(() => {}); // si algo de aquí abajo falla antes, manda ese error
    await client.frozen;
    const memoryBefore = await memoryMb(server.pid);
    const gaps = [];
    const seen = [];
    let last = performance.now();
    healthy.on('world_tick', ({ n }) => {
      const now = performance.now();
      gaps.push(now - last);
      seen.push(n);
      last = now;
    });
    let peak = 0;
    for (let i = 0; i < 9; i++) {
      await wait(1000);
      peak = Math.max(peak, await memoryMb(server.pid));
    }
    assert.ok(peak - memoryBefore < 20, `la memoria subió ${(peak - memoryBefore).toFixed(1)} MB`);
    assert.ok(seen.every((n, i) => i === 0 || n === seen[i - 1] + 1), 'al otro cliente no le falta ningún tick');
    gaps.sort((a, b) => a - b);
    assert.ok(gaps[Math.floor(gaps.length * 0.95)] < TICK_MS * 2, `ticks a tiempo: p95 ${gaps[Math.floor(gaps.length * 0.95)].toFixed(0)} ms`);

    const ticks = await client.ticks;
    const jump = ticks.findIndex((t, i) => i > 0 && t.n !== ticks[i - 1].n + 1);
    assert.ok(jump > 0, 'se saltó ticks mientras no leía');
    assert.equal(ticks[jump].k, true, 'después del hueco, un fotograma clave');
    assert.ok(ticks.slice(jump + 1).every((t, i) => !t.k && t.n === ticks[jump + i].n + 1), 'y sigue normal');
    healthy.close();
  } finally {
    server.stop();
  }
});
