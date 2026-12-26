// test/channelPackets.test.js
// Los paquetes del canal UDP (client/js/net/channelPackets.js): lo que se lee es lo mismo que llega por Socket.IO, y uno roto
// no rompe nada. Que Rust los lea y los escriba igual lo prueba `cargo test -p cocora-server`.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { MAX_STEPS, readStatePacket, writeInputPacket } from '../client/js/net/channelPackets.js';
import { WorldTickDecoder } from '../shared/snapshotCodec.js';
import { statePacket } from '../tools/rust/vectoresCanal.mjs';
import { frozenTicks } from './helpers/ticksCongelados.mjs';

/** Como lo deja Socket.IO en el navegador: el JSON por su lado y las tablas en ArrayBuffer. */
const bySocket = (msg) => Object.fromEntries(Object.entries(msg).flatMap(([k, v]) => {
  if (v === undefined) return [];
  return [[k, v instanceof ArrayBuffer ? v : JSON.parse(JSON.stringify(v))]];
}));

let sent;
before(() => { sent = frozenTicks().slice(0, 120); });

test('los ticks llegan como por Socket.IO, y el decodificador da el mismo mundo', () => {
  assert.ok(sent.some((m) => m.k) && sent.some((m) => !m.k) && sent.some((m) => m.pb));
  const [socket, channel] = [new WorldTickDecoder(), new WorldTickDecoder()];
  for (let i = 0; i < sent.length; i += 3) {
    const ticks = sent.slice(i, i + 3).map((msg) => ({ n: msg.n, msg }));
    const packet = readStatePacket(statePacket({ matchId: 7, echo: 0xfffffff0, heldMs: 65535, ticks }));
    assert.deepEqual({ ...packet, ticks: packet.ticks.length }, { matchId: 7, echo: 0xfffffff0, heldMs: 65535, ticks: ticks.length });
    packet.ticks.forEach(({ n, msg }, k) => {
      assert.equal(n, ticks[k].n);
      assert.deepEqual(msg, bySocket(ticks[k].msg));
      assert.deepEqual(channel.decode(msg), socket.decode(bySocket(ticks[k].msg)));
    });
  }
});

test('un paquete de estado cortado, de otra versión o con un largo que no es da null', () => {
  const packet = statePacket({ matchId: 1, echo: 2, heldMs: 3, ticks: sent.slice(0, 2).map((msg) => ({ n: msg.n, msg })) });
  for (let cut = 0; cut < packet.byteLength; cut++) assert.equal(readStatePacket(packet.slice(0, cut)), null, `cortado en ${cut}`);
  const changed = (at, value) => {
    const copy = packet.slice(0);
    new Uint8Array(copy)[at] = value;
    return readStatePacket(copy);
  };
  assert.equal(changed(0, 2), null, 'versión 2');
  assert.equal(changed(11, 3), null, 'un tick de más');
  assert.equal(changed(11, 1), null, 'un tick de menos');
  assert.equal(changed(19, 255), null, 'el cuerpo no cabe');
  assert.equal(changed(23, 255), null, 'el JSON no cabe');
  assert.equal(changed(24, 0), null, 'el JSON no se lee');
});

test('un paquete de entrada ocupa lo justo, y sin entrada solo confirma', () => {
  assert.equal(writeInputPacket({ number: 1, matchId: 2, ack: -1, input: null }).byteLength, 14);
  const step = { seq: 9, moveX: 1, moveZ: -0, yaw: 0.5, pitch: 0, buttons: 3 };
  const full = writeInputPacket({ number: 1, matchId: 2, ack: 5, input: { yaw: 1, pitch: 0, steps: Array(MAX_STEPS).fill(step) } });
  assert.equal(full.byteLength, 14 + 17 + 37 * 12, 'cabe en un paquete de red');
  assert.ok(Object.is(new DataView(full).getFloat64(14 + 17 + 12, true), 0), 'sin el signo de -0, como en JSON');
});
