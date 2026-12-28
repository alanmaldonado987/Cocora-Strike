// client/js/net/worldChannel.js
// Qué se manda y qué se aplica del canal UDP (rtcChannel.js). El servidor repite en cada paquete los ticks que este cliente no
// ha confirmado, y el cliente repite los pasos que el servidor no ha simulado: una pérdida se repone con el paquete siguiente
// y nada espera un reenvío. También ordena lo que llega por los dos caminos: cada tick se aplica una vez.

import { MAX_STEPS, readStatePacket, writeInputPacket } from './channelPackets.js';
import { createRtcChannel } from './rtcChannel.js';

/** Si hace menos que esto salió un paquete, que ya confirmaba, el recibido no se contesta aparte. */
const ACK_AFTER_MS = 40;
/** Paquetes de los que se recuerda cuándo salieron, para el ping: a 30 por segundo, 2 s. */
const SENT_KEPT = 64;

export class WorldChannel {
  /**
   * @param {{ socket: any, onTick: (msg: any) => void, onClose?: (reply?: (ms?: number) => void) => void, enabled?: boolean, clock?: () => number,
   *   createChannel?: typeof createRtcChannel }} o onTick: un world_tick como los de Socket.IO; onClose: se cayó y lo que
   *   iba por él pudo perderse; si alguien esperaba un ping, recibe a quién contestarle
   */
  constructor({ socket, onTick, onClose, enabled = true, clock = () => performance.now(), createChannel = createRtcChannel }) {
    this.onTick = onTick;
    this.clock = clock;
    this.matchId = 0;
    /** Último tick aplicado, por cualquiera de los dos caminos. */
    this.applied = -1;
    /** Este canal ya trajo ticks: el servidor lo está usando. */
    this.delivering = false;
    /** En esta conexión hubo canal: pueden quedar ticks repetidos en el otro camino. */
    this.used = false;
    /** Veces que se pasó de un camino al otro (informe MEDIDA). */
    this.switches = 0;
    this.number = 0;
    this.sentAt = new Float64Array(SENT_KEPT);
    this.lastSentAt = -Infinity;
    /** @type {{ after: number, reply: (ms: number) => void } | null} */
    this.pingWaiting = null;
    this.rtc = enabled
      ? createChannel({
        socket,
        onPacket: (buffer) => this.receive(buffer),
        onOpen: () => {
          this.used = true;
          this.delivering = false;
          this.switches++;
        },
        onClose: () => {
          this.switches++;
          const reply = this.pingWaiting?.reply;
          this.pingWaiting = null;
          onClose?.(reply);
        }
      })
      : null;
  }

  get open() {
    return Boolean(this.rtc?.open);
  }

  /** Conexión nueva: hasta saber en qué partida se está, lo que llegue por el canal no se aplica. */
  reset() {
    this.used = false;
    this.applied = -1;
    this.matchId = 0;
  }

  /** @param {number | null | undefined} matchId la partida en curso, o nada en la sala */
  setMatch(matchId) {
    if ((matchId ?? 0) === this.matchId) return;
    this.matchId = matchId ?? 0;
    this.applied = -1;
  }

  /**
   * Un world_tick llegó por el WebSocket.
   * @param {{ n: number, k?: number }} msg k: es un fotograma clave, que va por aquí aunque haya canal
   * @returns {boolean} si hay que aplicarlo
   */
  acceptFromSocket({ n, k }) {
    if (this.used && n <= this.applied) return false; // venía en camino cuando el canal abrió
    this.applied = n;
    // Uno normal, más nuevo que los del canal: el servidor dejó de usarlo, quizá porque no le llega lo que se manda por él
    if (!k && this.open && this.delivering) this.rtc?.close();
    return true;
  }

  /** @param {ArrayBuffer} buffer */
  receive(buffer) {
    const packet = readStatePacket(buffer);
    if (!packet) return;
    this.answerPing(packet);
    if (packet.matchId === this.matchId) {
      for (const { n, msg } of packet.ticks) {
        // Repetido, o le falta el anterior: viene aún por el WebSocket, y este vuelve en el paquete siguiente
        if (n !== this.applied + 1) continue;
        this.applied = n;
        this.delivering = true;
        this.onTick(msg);
      }
    }
    // Se contesta aquí y no con un reloj: los de una pestaña oculta corren una vez por segundo o menos
    if (this.clock() - this.lastSentAt >= ACK_AFTER_MS) this.send(null);
  }

  /** @param {Parameters<typeof writeInputPacket>[0]['input']} input */
  send(input) {
    const now = this.clock();
    this.number++;
    this.sentAt[this.number % SENT_KEPT] = now;
    this.lastSentAt = now;
    this.rtc?.send(writeInputPacket({ number: this.number, matchId: this.matchId, ack: this.applied, input }));
  }

  /**
   * Manda los pasos nuevos con los que el servidor aún no simuló.
   * @param {{ yaw: number, pitch: number }} view
   * @param {Array<Record<string, any>>} unacked en orden; los nuevos son los `fresh` últimos
   * @param {number} fresh
   */
  sendSteps(view, unacked, fresh) {
    // Tras un fotograma lento hay más nuevos de los que caben en uno
    for (let i = Math.max(0, unacked.length - Math.max(fresh, MAX_STEPS)); i < unacked.length; i += MAX_STEPS) {
      this.send({ ...view, steps: unacked.slice(i, i + MAX_STEPS) });
    }
  }

  /** Mide el ping con el próximo paquete que se mande. @param {(ms: number) => void} reply */
  askPing(reply) {
    this.pingWaiting = { after: this.number, reply };
  }

  /** Lo que tardó en ir y volver el paquete que el servidor dice haber recibido, sin lo que esperó allá al siguiente tick. */
  answerPing({ echo, heldMs }) {
    const waiting = this.pingWaiting;
    if (!waiting || echo <= waiting.after || echo > this.number || this.number - echo >= SENT_KEPT) return;
    this.pingWaiting = null;
    waiting.reply(Math.max(0, this.clock() - this.sentAt[echo % SENT_KEPT] - heldMs));
  }
}
