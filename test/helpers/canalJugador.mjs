// test/helpers/canalJugador.mjs
// Una conexión de Socket.IO que además usa el canal UDP como lo hace el cliente (client/js/net/network.js): el world_tick
// llega por él y los pasos salen por él, repetidos hasta que el servidor los confirme. Se le puede dar a un AutoPlayer.
import { MAX_STEPS, readStatePacket, writeInputPacket } from '../../client/js/net/channelPackets.js';
import { C2S, S2C } from '../../shared/protocol.js';
import { pipeChannel } from './canalChrome.mjs';

export class ChannelSocket {
  /**
   * @param {any} socket
   * @param {{ loses?: (n: number) => boolean }} [opts] loses: si se pierde el paquete recibido número n
   */
  constructor(socket, { loses = () => false } = {}) {
    this.socket = socket;
    this.loses = loses;
    this.listeners = [];
    this.received = 0;
    this.number = 0;
    this.applied = -1;
    this.matchId = 0;
    this.steps = [];
    this.silent = false;
    /** Cuántos de los próximos paquetes que mande se pierden. */
    this.losing = 0;
    /** Sus pasos salen, pero no le llega nada. */
    this.deaf = false;
    /** Cada world_tick entregado: por dónde llegó, su número y si es clave. */
    this.ticks = [];
    socket.on(S2C.GAME_STARTED, (d) => {
      this.matchId = d.matchId;
      this.applied = -1;
      this.steps = [];
    });
    socket.on(S2C.WORLD_TICK, (msg) => {
      this.applied = msg.n;
      this.deliver('ws', msg);
    });
  }

  /** @param {import('@playwright/test').Page} page @param {(sdp: string) => string} [route] como en pipeChannel */
  async open(page, route) {
    this.pipe = await pipeChannel(page, this.socket, (buffer) => this.receive(buffer), route);
  }

  get connected() {
    return this.socket.connected;
  }

  on(ev, listener) {
    if (ev === S2C.WORLD_TICK) this.listeners.push(listener);
    else this.socket.on(ev, listener);
  }

  once(ev, listener) {
    this.socket.once(ev, listener);
  }

  emit(ev, data, ...rest) {
    if (ev !== C2S.PLAYER_INPUT || !this.pipe) {
      this.socket.emit(ev, data, ...rest);
      return;
    }
    this.steps = [...this.steps, ...data.steps].slice(-MAX_STEPS);
    this.send({ ...data, steps: this.steps });
  }

  send(input = null) {
    if (this.silent) return;
    const packet = writeInputPacket({ number: ++this.number, matchId: this.matchId, ack: this.applied, input });
    if (this.losing > 0) this.losing--;
    else this.pipe?.send(packet);
  }

  receive(buffer) {
    if (this.deaf || this.loses(this.received++)) return;
    const packet = readStatePacket(buffer);
    this.last = packet;
    if (packet.matchId !== this.matchId) return;
    for (const { n, msg } of packet.ticks) {
      if (n !== this.applied + 1) continue; // (repetido, o el anterior viene por el WebSocket)
      this.applied = n;
      this.deliver('udp', msg);
    }
    this.send();
  }

  deliver(by, msg) {
    this.ticks.push({ by, n: msg.n, k: Boolean(msg.k), at: performance.now() });
    for (const listener of this.listeners) listener(msg);
  }
}
