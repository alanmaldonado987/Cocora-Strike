// tools/rust/redMalaUdp.mjs
// Una red UDP mala entre el navegador y el servidor: un intermediario que entrega cada paquete tarde y pierde algunos de
// verdad, en los dos sentidos. Es la pareja de redMala.mjs, que hace lo mismo con TCP. Con variación también se desordenan.
import dgram from 'node:dgram';
import { once } from 'node:events';

const HERE = '127.0.0.1';

/**
 * @param {number} target puerto UDP del servidor, en este equipo
 * @param {{ delayMs?: number, jitterMs?: number, lossPct?: number, random?: () => number }} [opts] retardo de cada sentido y
 *   su variación, y cuántos paquetes de cada cien se pierden (`random` decide cuáles: uno por paquete)
 * @returns {Promise<{ port: number, bytes: { up: number, down: number }, close: () => void }>} bytes: lo que mandó cada lado
 */
export async function startBadUdp(target, { delayMs = 0, jitterMs = 0, lossPct = 0, random = Math.random } = {}) {
  const bytes = { up: 0, down: 0 };
  let closed = false;
  /** Hacia el servidor, un puerto propio por cliente: así los distingue. @type {Map<number, Promise<dgram.Socket>>} */
  const uplinks = new Map();

  const deliver = (packet, socket, port) => {
    if (random() * 100 < lossPct) return;
    setTimeout(() => {
      if (!closed) socket.send(packet, port, HERE);
    }, delayMs + (Math.random() * 2 - 1) * jitterMs);
  };
  const open = async () => {
    const socket = dgram.createSocket('udp4');
    socket.on('error', () => {}); // (en Windows, el otro lado ya cerró su puerto)
    socket.bind(0, HERE);
    await once(socket, 'listening');
    return socket;
  };

  const front = await open();
  front.on('message', async (packet, from) => {
    bytes.up += packet.length;
    let uplink = uplinks.get(from.port);
    if (!uplink) {
      uplink = open();
      uplinks.set(from.port, uplink);
      (await uplink).on('message', (reply) => {
        bytes.down += reply.length;
        deliver(reply, front, from.port);
      });
    }
    deliver(packet, await uplink, target);
  });

  return {
    port: front.address().port,
    bytes,
    close() {
      closed = true;
      front.close();
      for (const uplink of uplinks.values()) uplink.then((s) => s.close());
    }
  };
}
