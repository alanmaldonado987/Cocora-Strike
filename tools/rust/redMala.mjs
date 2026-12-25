// tools/rust/redMala.mjs
// Una red mala entre el cliente y el servidor, sin programas aparte ni permisos de administrador: un intermediario TCP que
// entrega cada trozo tarde y, a ratos, no entrega nada. Detenido tampoco lee, así que al servidor se le llena el búfer como
// con un teléfono sin señal. TCP no pierde datos: lo que en el Wi-Fi es un paquete perdido, aquí es más retardo para él y para
// lo que viene detrás, que espera la retransmisión.
import net from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';

/** Lo menos que tarda TCP en volver a mandar un paquete perdido (`TCP_RTO_MIN` de Linux). */
export const LOST_CHUNK_MS = 200;

/**
 * @param {string} target dirección del servidor
 * @param {{ delayMs?: number, jitterMs?: number, pauseMs?: number, pauseEveryMs?: number, lossPct?: number, random?: () => number }} [opts]
 *   retardo de cada sentido y su variación, una pausa de `pauseMs` cada `pauseEveryMs`, y cuántos trozos de cada cien se
 *   «pierden»: esperan LOST_CHUNK_MS más, o el doble del retardo si es mayor (`random` decide cuáles)
 * @returns {Promise<{ url: string, pause: (ms: number) => void, close: () => void }>} pause: detener la red ese tiempo
 */
export async function startBadNetwork(target, { delayMs = 0, jitterMs = 0, pauseMs = 0, pauseEveryMs = 0, lossPct = 0, random = Math.random } = {}) {
  const { hostname, port } = new URL(target);
  /** @type {Set<net.Socket>} */
  const sockets = new Set();
  let openAt = 0;
  let reopening = null;

  /** Lleva lo que sale de `from` a `to`: tarde y en orden, y nada durante una pausa. */
  const carry = (from, to) => {
    const queue = [];
    let ended = false;
    let delivering = false;
    const deliver = async () => {
      if (delivering) return;
      delivering = true;
      while (queue.length) {
        const left = Math.max(queue[0].at, openAt) - performance.now();
        if (left > 0) await wait(left);
        else to.write(queue.shift().chunk);
      }
      delivering = false;
      if (ended) to.end();
    };
    from.on('data', (chunk) => {
      const resent = random() * 100 < lossPct ? Math.max(LOST_CHUNK_MS, delayMs * 2) : 0;
      queue.push({ at: performance.now() + delayMs + (Math.random() * 2 - 1) * jitterMs + resent, chunk });
      deliver();
    });
    from.on('end', () => {
      ended = true;
      deliver();
    });
  };

  const proxy = net.createServer({ allowHalfOpen: true }, (client) => {
    const server = net.connect({ port: Number(port), host: hostname, allowHalfOpen: true });
    for (const [s, other] of [[client, server], [server, client]]) {
      sockets.add(s);
      s.setNoDelay(true);
      s.on('error', () => {}); // el cierre llega por 'close'
      s.on('close', () => {
        sockets.delete(s);
        if (s.errored) other.destroy();
      });
      carry(s, other);
    }
  });
  const pause = (ms) => {
    openAt = Math.max(openAt, performance.now() + ms);
    for (const s of sockets) s.pause();
    clearTimeout(reopening);
    reopening = setTimeout(() => {
      for (const s of sockets) s.resume();
    }, openAt - performance.now());
  };
  const timer = pauseEveryMs ? setInterval(() => pause(pauseMs), pauseEveryMs) : null;
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', () => resolve()));
  return {
    url: `http://127.0.0.1:${/** @type {net.AddressInfo} */ (proxy.address()).port}`,
    pause,
    close: () => {
      clearInterval(timer);
      clearTimeout(reopening);
      proxy.close();
      for (const s of sockets) s.destroy();
    }
  };
}
