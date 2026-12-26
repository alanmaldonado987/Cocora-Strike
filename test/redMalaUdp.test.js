// test/redMalaUdp.test.js
// La red mala de UDP de las medidas (tools/rust/redMalaUdp.mjs): lo que se pierde no llega nunca, y lo demás llega tarde, en
// los dos sentidos.
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { startBadUdp } from '../tools/rust/redMalaUdp.mjs';

const PACKETS = 1000;
const LOSS_PCT = 3;
const DELAY_MS = 30;

async function open() {
  const socket = dgram.createSocket('udp4');
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  return socket;
}

test('de mil paquetes faltan los que tocaba perder, y los demás tardan el retardo, de ida y de vuelta', async () => {
  // Uno de cada cien, siempre los mismos: el azar de verdad haría fallar la proporción a veces
  let calls = 0;
  const random = () => (calls++ % 100 === 7 ? 0 : 0.99);
  const [server, client] = [await open(), await open()];
  const network = await startBadUdp(server.address().port, { delayMs: DELAY_MS, lossPct: LOSS_PCT, random });
  const there = new Map();
  const back = new Map();
  const sentAt = [];
  let from;
  server.on('message', (b, r) => {
    from ??= r;
    assert.equal(r.port, from.port, 'cada cliente llega siempre desde el mismo puerto');
    there.set(b.readUInt32LE(), performance.now());
  });
  client.on('message', (b) => back.set(b.readUInt32LE(), performance.now()));
  const sendAll = async (to) => {
    for (let i = 0; i < PACKETS; i++) {
      const b = Buffer.alloc(4);
      b.writeUInt32LE(i);
      sentAt[i] = performance.now();
      to(b);
      if (i % 20 === 19) await wait(5);
    }
    await wait(DELAY_MS + 200);
  };
  const check = (got) => {
    const missing = Array.from({ length: PACKETS }, (_, i) => i).filter((i) => !got.has(i));
    assert.deepEqual(missing, Array.from({ length: PACKETS / 100 }, (_, i) => i * 100 + 7));
    const late = [...got].map(([i, at]) => at - sentAt[i]);
    assert.ok(Math.min(...late) >= DELAY_MS - 2, `uno tardó ${Math.min(...late)} ms`);
  };
  try {
    await sendAll((b) => client.send(b, network.port, '127.0.0.1'));
    check(there);
    await sendAll((b) => server.send(b, from.port, '127.0.0.1'));
    check(back);
  } finally {
    network.close();
    server.close();
    client.close();
  }
});
