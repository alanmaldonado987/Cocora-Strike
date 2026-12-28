// test/redMala.test.js
// La red mala de las medidas (tools/rust/redMala.mjs): lo que se «pierde» llega más tarde, en orden y sin faltar nada.
import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { LOST_CHUNK_MS, startBadNetwork } from '../tools/rust/redMala.mjs';

const MESSAGES = 300;
const SPACING_MS = 10;
const LOSS_PCT = 5;

/** Manda números de cuatro bytes, uno cada SPACING_MS. @returns {Promise<{ got: number[], late: number[] }>} late: cuánto tardó cada uno */
async function send(options) {
  const got = [];
  const late = [];
  const sentAt = [];
  let pending = Buffer.alloc(0);
  const receiver = net.createServer((s) => s.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    for (; pending.length >= 4; pending = pending.subarray(4)) {
      got.push(pending.readUInt32LE());
      late.push(performance.now() - sentAt[got.at(-1)]);
    }
  }));
  await new Promise((resolve) => receiver.listen(0, '127.0.0.1', () => resolve()));
  const { port } = /** @type {net.AddressInfo} */ (receiver.address());
  const network = await startBadNetwork(`http://127.0.0.1:${port}`, options);
  const sender = net.connect(Number(new URL(network.url).port), '127.0.0.1');
  sender.setNoDelay(true);
  try {
    await new Promise((resolve) => sender.once('connect', resolve));
    const began = performance.now();
    for (let i = 0; i < MESSAGES; i++) {
      const left = began + i * SPACING_MS - performance.now();
      if (left > 0) await wait(left);
      const message = Buffer.alloc(4);
      message.writeUInt32LE(i);
      sentAt.push(performance.now());
      sender.write(message);
    }
    while (got.length < MESSAGES && performance.now() - began < 20_000) await wait(20);
    return { got, late };
  } finally {
    sender.destroy();
    network.close();
    receiver.close();
  }
}

test('un trozo perdido espera LOST_CHUNK_MS y los de atrás esperan con él: nada falta ni se desordena', async () => {
  let chunks = 0;
  let dropped = 0;
  // Uno de cada veinte, siempre los mismos: el azar de verdad haría fallar la proporción a veces
  const random = () => {
    if (chunks++ % 20 !== 10) return 0.99;
    dropped++;
    return 0;
  };
  const { got, late } = await send({ lossPct: LOSS_PCT, random });
  assert.deepEqual(got, Array.from({ length: MESSAGES }, (_, i) => i));
  // Los que esperaron más que el anterior por una pérdida propia
  const lost = late.filter((ms, i) => ms >= LOST_CHUNK_MS - 5 && !(late[i - 1] >= LOST_CHUNK_MS - 5)).length;
  // Con el equipo cargado viajan varios mensajes por trozo y dos pérdidas seguidas se ven como una sola espera
  assert.ok(dropped > 0 && lost >= dropped / 2 && lost <= dropped, `${lost} esperas con ${dropped} pérdidas en ${chunks} trozos`);
  const held = late.filter((ms) => ms > 40).length;
  assert.ok(held > lost * 8, `solo ${held} esperaron detrás de ${lost}`);
});

test('con más retardo, lo perdido espera el doble de ese retardo; sin pérdidas no espera nada más', async () => {
  const slow = await send({ delayMs: 150, lossPct: 100 });
  assert.ok(Math.min(...slow.late) >= 440, `${Math.min(...slow.late)} ms`);
  const good = await send({ delayMs: 20 });
  assert.ok(good.late.filter((ms) => ms > LOST_CHUNK_MS).length === 0);
});
