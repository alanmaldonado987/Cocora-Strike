// test/worldChannel.test.js
// El lado del navegador del canal UDP: cuándo se abre y se deja (client/js/net/rtcChannel.js), y qué se manda y se aplica por
// cada camino (worldChannel.js y network.js). El WebRTC es de mentira; con el de Chrome lo prueba test/rustCanal.test.js.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { describe, test } from 'node:test';
import { C2S, S2C } from '../shared/protocol.js';
import { statePacket } from '../tools/rust/vectoresCanal.mjs';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { createRtcChannel, OPEN_TIMEOUT_MS, REOPEN_MS } = await import('../client/js/net/rtcChannel.js');
const { WorldChannel } = await import('../client/js/net/worldChannel.js');
const { NetworkManager } = await import('../client/js/net/network.js');

/** Deja correr las promesas pendientes. */
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

function fakeSocket() {
  const handlers = {};
  const sent = [];
  return {
    sent,
    connected: true,
    io: { opts: {}, engine: { transport: { name: 'websocket' }, once() {} }, timeout() {} },
    on: (ev, fn) => (handlers[ev] ??= []).push(fn),
    emit: (ev, data) => sent.push({ ev, data }),
    fire: (ev, data) => { for (const fn of handlers[ev] ?? []) fn(data); },
    offers: () => sent.filter((m) => m.ev === C2S.CHANNEL_OFFER).length
  };
}

/** RTCPeerConnection de mentira; las creadas quedan en `peers`. */
function fakeRtc() {
  const peers = [];
  class Peer {
    constructor() {
      peers.push(this);
      this.closed = false;
      this.localDescription = null;
    }

    createDataChannel(name, options) {
      this.options = options;
      this.channel = { readyState: 'connecting', sent: [], send(b) { this.sent.push(b); } };
      return this.channel;
    }

    async setLocalDescription() { this.localDescription = { sdp: `oferta ${peers.length}` }; }

    async setRemoteDescription(d) {
      if (d.sdp === 'mala') throw new Error('sdp');
      this.answer = d;
    }

    close() { this.closed = true; }

    open() {
      this.channel.readyState = 'open';
      this.channel.onopen();
    }
  }
  return { Peer, peers };
}

function rtcRig(RTC) {
  const { Peer, peers } = fakeRtc();
  const socket = fakeSocket();
  const log = [];
  const rtc = createRtcChannel({
    socket, RTC: RTC === undefined ? Peer : RTC, onPacket: (b) => log.push(b), onOpen: () => log.push('abre'), onClose: () => log.push('cierra')
  });
  return { rtc, socket, peers, log };
}

describe('abrir y dejar el canal', () => {
  test('ofrece solo cuando el servidor dice que lo atiende, y sin orden ni reenvíos', async () => {
    const { rtc, socket, peers, log } = rtcRig();
    await settle();
    assert.equal(socket.offers(), 0, 'el servidor de Node nunca lo dice');
    socket.fire(S2C.CHANNEL_READY);
    await settle();
    assert.deepEqual(socket.sent, [{ ev: C2S.CHANNEL_OFFER, data: { sdp: 'oferta 1' } }]);
    assert.deepEqual(peers[0].options, { ordered: false, maxPacketLifeTime: 100 });
    socket.fire(S2C.CHANNEL_ANSWER, { sdp: 'respuesta' });
    assert.deepEqual(peers[0].answer, { type: 'answer', sdp: 'respuesta' });
    assert.equal(rtc.open, false);
    peers[0].open();
    assert.equal(rtc.open, true);
    assert.deepEqual(log, ['abre']);
    rtc.close();
    socket.fire('disconnect');
  });

  test('un navegador sin WebRTC no ofrece nada', async () => {
    const { socket } = rtcRig(null);
    socket.fire(S2C.CHANNEL_READY);
    await settle();
    assert.equal(socket.offers(), 0);
  });

  test('si no abre a tiempo no insiste; en la próxima conexión vuelve a intentarlo', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { rtc, socket, peers, log } = rtcRig();
    socket.fire(S2C.CHANNEL_READY);
    await settle();
    t.mock.timers.tick(OPEN_TIMEOUT_MS);
    assert.ok(peers[0].closed);
    t.mock.timers.tick(60_000);
    await settle();
    assert.equal(socket.offers(), 1);
    socket.fire('disconnect');
    socket.fire(S2C.CHANNEL_READY);
    await settle();
    assert.equal(socket.offers(), 2);
    peers[1].open();
    assert.ok(rtc.open);
    assert.deepEqual(log, ['abre'], 'el que nunca abrió no avisa que se cerró');
  });

  test('si vence el plazo con el canal abierto y el aviso aún en la cola, sirve', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { rtc, socket, peers, log } = rtcRig();
    socket.fire(S2C.CHANNEL_READY);
    await settle();
    peers[0].channel.readyState = 'open';
    t.mock.timers.tick(OPEN_TIMEOUT_MS);
    peers[0].channel.onopen();
    assert.ok(rtc.open);
    assert.deepEqual(log, ['abre']);
  });

  test('si se cae después de servir, abre otro; con la conexión cortada, no', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { rtc, socket, peers, log } = rtcRig();
    socket.fire(S2C.CHANNEL_READY);
    await settle();
    peers[0].open();
    peers[0].channel.onclose();
    assert.equal(rtc.open, false);
    peers[0].channel.onmessage({ data: 'tarde' });
    assert.deepEqual(log, ['abre', 'cierra'], 'lo del canal viejo ya no cuenta');
    t.mock.timers.tick(REOPEN_MS);
    await settle();
    assert.equal(socket.offers(), 2);
    peers[1].open();
    socket.fire('disconnect');
    t.mock.timers.tick(60_000);
    await settle();
    assert.equal(socket.offers(), 2);
  });

  test('una respuesta que el navegador no acepta deja jugar por el WebSocket', async () => {
    const { rtc, socket, peers } = rtcRig();
    socket.fire(S2C.CHANNEL_READY);
    await settle();
    socket.fire(S2C.CHANNEL_ANSWER, { sdp: 'mala' });
    await settle();
    assert.ok(peers[0].closed);
    assert.equal(rtc.open, false);
  });
});

/** Un WorldChannel con el canal y el reloj en la mano. */
function worldRig() {
  const rtc = { open: false, sent: [], send: (b) => rtc.sent.push(b), close: () => { rtc.open = false; hooks.onClose(); } };
  let hooks;
  let now = 0;
  const applied = [];
  const lost = [];
  const world = new WorldChannel({
    socket: null,
    onTick: (msg) => applied.push(msg.n),
    onClose: (reply) => lost.push(reply),
    clock: () => now,
    createChannel: (h) => { hooks = h; return rtc; }
  });
  world.setMatch(7);
  return {
    world, rtc, applied, lost,
    open: () => { rtc.open = true; hooks.onOpen(); },
    wait: (ms) => { now += ms; },
    /** Llega un paquete con esos ticks. */
    packet: (ns, { matchId = 7, echo = 0, heldMs = 0 } = {}) => hooks.onPacket(
      statePacket({ matchId, echo, heldMs, ticks: ns.map((n) => ({ n, msg: { n, t: n * 50 } })) })
    ),
    /** El paquete número `i` que se mandó. */
    out: (i) => {
      const v = new DataView(rtc.sent.at(i));
      return { number: v.getUint32(5, true), matchId: v.getUint32(1, true), ack: v.getInt32(9, true), size: v.byteLength };
    }
  };
}

const steps = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ seq: from + i, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }));

describe('qué se aplica y qué se manda', () => {
  test('el mismo tick por los dos caminos se aplica una vez, y uno repetido en varios paquetes también', () => {
    const r = worldRig();
    assert.equal(r.world.acceptFromSocket({ n: 1, k: 1 }), true);
    r.open();
    r.packet([2, 3]);
    assert.equal(r.world.acceptFromSocket({ n: 2 }), false, 'venía en camino cuando abrió');
    r.packet([2, 3, 4]);
    r.packet([3]);
    assert.deepEqual(r.applied, [2, 3, 4]);
  });

  test('lo de otra partida no se aplica, y la nueva empieza desde su primer tick', () => {
    const r = worldRig();
    r.open();
    r.world.acceptFromSocket({ n: 499, k: 1 });
    r.packet([500]);
    r.packet([1, 2], { matchId: 8 });
    assert.deepEqual(r.applied, [500]);
    assert.equal(r.out(-1).ack, 500, 'y no se confirma');
    r.world.setMatch(8);
    r.packet([1, 2], { matchId: 8 });
    assert.deepEqual(r.applied, [500], 'falta su fotograma clave');
    r.world.acceptFromSocket({ n: 0, k: 1 });
    r.packet([1, 2], { matchId: 8 });
    assert.deepEqual(r.applied, [500, 1, 2]);
    r.world.setMatch(8);
    r.packet([2], { matchId: 8 });
    assert.deepEqual(r.applied, [500, 1, 2], 'el mismo aviso dos veces no lo repite');
  });

  test('un tick al que le falta el anterior espera: puede venir aún por el WebSocket', () => {
    const r = worldRig();
    assert.equal(r.world.acceptFromSocket({ n: 1, k: 1 }), true);
    r.open();
    r.packet([3, 4]);
    assert.deepEqual(r.applied, []);
    assert.equal(r.out(-1).ack, 1);
    assert.equal(r.world.acceptFromSocket({ n: 2 }), true);
    r.packet([3, 4, 5]);
    assert.deepEqual(r.applied, [3, 4, 5]);
  });

  test('los fotogramas clave van por el WebSocket sin dejar el canal; si por ahí llega uno normal, el servidor ya no lo usa', () => {
    const r = worldRig();
    r.open();
    r.world.acceptFromSocket({ n: 0, k: 1 });
    assert.equal(r.world.acceptFromSocket({ n: 1 }), true, 'todavía no llega nada por el canal');
    assert.ok(r.world.open);
    r.packet([2]);
    assert.equal(r.world.acceptFromSocket({ n: 5, k: 1 }), true);
    r.packet([6]);
    assert.deepEqual(r.applied, [2, 6]);
    assert.ok(r.world.open);
    assert.equal(r.world.acceptFromSocket({ n: 7 }), true);
    assert.equal(r.world.open, false);
    assert.equal(r.world.switches, 2);
  });

  test('confirma lo aplicado, y si acaba de mandar pasos no contesta aparte', () => {
    const r = worldRig();
    r.open();
    r.world.acceptFromSocket({ n: 8, k: 1 });
    r.wait(100);
    r.packet([9]);
    assert.deepEqual(r.out(-1), { number: 1, matchId: 7, ack: 9, size: r.out(-1).size });
    r.wait(33);
    r.world.send({ yaw: 0, pitch: 0, steps: steps(1, 2) });
    r.wait(10);
    r.packet([10]);
    assert.equal(r.rtc.sent.length, 2);
    r.wait(30);
    r.packet([11]);
    assert.equal(r.out(-1).ack, 11);
  });

  test('repite los pasos sin confirmar: los 12 últimos, y todos los nuevos tras un fotograma lento', () => {
    const r = worldRig();
    r.open();
    const seen = [];
    r.world.send = (input) => seen.push(input.steps.map((s) => s.seq));
    r.world.sendSteps({ yaw: 0, pitch: 0 }, steps(1, 4), 2);
    r.world.sendSteps({ yaw: 0, pitch: 0 }, steps(1, 40), 2);
    r.world.sendSteps({ yaw: 0, pitch: 0 }, steps(1, 40), 15);
    assert.deepEqual(seen.map((s) => [s[0], s.at(-1)]), [[1, 4], [29, 40], [26, 37], [38, 40]]);
  });

  test('el ping no cuenta lo que el paquete esperó en el servidor', () => {
    const r = worldRig();
    r.open();
    r.world.send(null);
    const pings = [];
    r.world.askPing((ms) => pings.push(ms));
    r.packet([1], { echo: 1 }); // de antes de preguntar
    r.world.send(null);
    const { number } = r.out(-1);
    r.wait(70);
    r.packet([2], { echo: number, heldMs: 30 });
    r.packet([3], { echo: number, heldMs: 80 });
    assert.deepEqual(pings, [40]);
  });

  test('si el canal se cae con un ping en camino, quien preguntó no se queda sin respuesta', () => {
    const r = worldRig();
    r.open();
    const reply = () => {};
    r.world.askPing(reply);
    r.rtc.close();
    assert.deepEqual(r.lost, [reply]);
  });
});

describe('NetworkManager', () => {
  function network(options) {
    const { Peer, peers } = fakeRtc();
    const socket = fakeSocket();
    const before = [globalThis.window, globalThis.RTCPeerConnection];
    globalThis.window = { io: () => socket };
    globalThis.RTCPeerConnection = Peer;
    try {
      const net = new NetworkManager({ add() {}, remove() {} }, {}, options);
      net._joined = true;
      return { net, socket, peers };
    } finally {
      [globalThis.window, globalThis.RTCPeerConnection] = before;
      if (!before[0]) delete globalThis.window;
      if (!before[1]) delete globalThis.RTCPeerConnection;
    }
  }
  const player = (n) => ({ active: true, alive: true, state: 'ground', yaw: 0, pitch: 0, pendingNetSteps: steps(n - 1, n), unackedSteps: steps(1, n) });
  const inputs = (socket) => socket.sent.filter((m) => m.ev === C2S.PLAYER_INPUT).map((m) => m.data.steps.map((s) => s.seq));

  test('los pasos van por el canal mientras esté abierto; si se cae, los que iban en camino salen por el WebSocket', async () => {
    const { net, socket, peers } = network();
    assert.equal(net.transport, 'ws');
    socket.fire(S2C.CHANNEL_READY);
    await settle();
    peers[0].open();
    assert.equal(net.transport, 'udp');
    net.sendPlayerState(player(30));
    assert.equal(peers[0].channel.sent.length, 1);
    assert.deepEqual(inputs(socket), []);
    net.channel.rtc.close();
    socket.fire('disconnect');
    assert.equal(net.transport, 'ws');
    net.lastSendTime = 0;
    const p = player(32);
    p.flushPendingNetworkSteps = () => p.pendingNetSteps.splice(0, 12);
    net.sendPlayerState(p);
    assert.deepEqual(inputs(socket).map((s) => [s[0], s.at(-1)]), [[9, 20], [21, 32]]);
  });

  test('con ?sincanal no se ofrece', async () => {
    const { net, socket } = network({ useChannel: false });
    socket.fire(S2C.CHANNEL_READY);
    await settle();
    assert.equal(socket.offers(), 0);
    assert.equal(net.transport, 'ws');
  });
});
