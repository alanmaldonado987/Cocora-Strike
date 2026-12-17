// server/room/sendGate.js
// Cola de envío por conexión (fase 0 de la migración a Rust). Si la conexión de un jugador no da abasto (Wi-Fi con
// pérdidas: TCP retransmite y lo que se manda se queda esperando), seguir mandándole world_tick solo alarga la cola y él
// recibe el estado cada vez más tarde: los picos de varios segundos de ping. Mientras su cola esté llena se le salta el
// tick; al vaciarse recibe un fotograma clave (el diferencial que se perdió ya no le sirve) y sigue normal.

/** Paquetes de engine.io esperando para salir: con 20 ticks/s, 8 es casi medio segundo de retraso. */
export const MAX_QUEUED_PACKETS = 8;
/** Bytes esperando en el WebSocket (bufferedAmount): ~4 s de world_tick a 16 KB/s. */
export const MAX_QUEUED_BYTES = 64 * 1024;

/**
 * ¿La conexión tiene demasiado esperando para salir?
 * @param {any} socket socket de Socket.IO (o null)
 * @param {{ maxPackets?: number, maxBytes?: number }} [limits]
 * @returns {boolean}
 */
export function isCongested(socket, { maxPackets = MAX_QUEUED_PACKETS, maxBytes = MAX_QUEUED_BYTES } = {}) {
  const conn = socket?.conn;
  if (!conn) return false;
  if ((conn.writeBuffer?.length ?? 0) > maxPackets) return true;
  return (conn.transport?.socket?.bufferedAmount ?? 0) > maxBytes;
}

/** Decide tick a tick a quién no mandar el world_tick y quién acaba de recuperarse (necesita fotograma clave). */
export class SendGate {
  /** @param {{ isCongested?: (socket: any) => boolean }} [opts] */
  constructor({ isCongested: check = isCongested } = {}) {
    this.check = check;
    /** @type {Set<string>} */
    this.congested = new Set();
    this.skippedTicks = 0;
  }

  /**
   * @param {string[]} ids jugadores humanos de la sala
   * @param {(id: string) => any} socketOf su socket de ahora (null si está sin conexión)
   * @returns {{ skip: string[], recovered: string[] }}
   */
  split(ids, socketOf) {
    const skip = [];
    const recovered = [];
    for (const id of ids) {
      const busy = this.check(socketOf(id));
      if (busy) {
        this.congested.add(id);
        skip.push(id);
      } else if (this.congested.delete(id)) {
        recovered.push(id);
      }
    }
    this.skippedTicks += skip.length;
    return { skip, recovered };
  }

  /** El jugador se fue: no se le debe nada. */
  forget(id) {
    this.congested.delete(id);
  }

  /** Para /health?perf. */
  stats() {
    return { congested: this.congested.size, skippedTicks: this.skippedTicks };
  }
}
