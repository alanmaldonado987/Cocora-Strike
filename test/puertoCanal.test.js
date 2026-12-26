// test/puertoCanal.test.js
// startServer (tools/rust/pruebaSocket.mjs) arranca con el canal UDP aunque los puertos que siguen no sirvan en UDP: Windows
// reparte los TCP en orden y puede tener cientos de UDP seguidos reservados. Se salta sin el binario.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import net from 'node:net';
import { serverBinary, startServer } from '../tools/rust/pruebaSocket.mjs';

const TAKEN = 200;

test('con cientos de puertos UDP ocupados, el servidor abre igual su canal', { skip: serverBinary() ? false : 'falta compilar cocora-server' }, async () => {
  const next = await new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = /** @type {net.AddressInfo} */ (probe.address());
      probe.close(() => resolve(port + 1));
    });
  });
  const sockets = await Promise.all(Array.from({ length: TAKEN }, (_, i) => new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', () => resolve(socket)); // ya era de otro: también sirve
    socket.bind({ port: next + i, address: '127.0.0.1', exclusive: true }, () => resolve(socket));
  })));
  const server = await startServer(['--eco'], { env: { COCORA_CANAL: '1' } });
  try {
    assert.doesNotMatch(server.output(), /canal UDP: no se pudo abrir/);
  } finally {
    server.stop();
    for (const socket of sockets) socket.close();
  }
});
