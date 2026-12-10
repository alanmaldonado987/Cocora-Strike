// client/js/net/socketTransport.js
// Transporte de Socket.IO (auditoría A4): por defecto el cliente abría la conexión con sondeo HTTP (polling) y solo
// después intentaba pasar a WebSocket. En la LAN se vio jugar en sondeo: las instantáneas de 20 Hz llegaban a ráfagas,
// el retardo de interpolación subía a 250 ms y los rivales daban tirones. Ahora se conecta directo por WebSocket; solo
// si falla varias veces seguidas (un proxy o un cortafuegos que no deja pasar WebSocket) se vuelve al sondeo con subida,
// y en cuanto la conexión vuelve a ir por WebSocket las reconexiones siguientes vuelven a intentarlo directo.

/** Primer intento: WebSocket directo, sin sondeo previo. */
export const WEBSOCKET_ONLY = Object.freeze(['websocket']);
/** Respaldo: sondeo HTTP con subida a WebSocket cuando se pueda (lo de siempre de Socket.IO). */
export const POLLING_FALLBACK = Object.freeze(['polling', 'websocket']);
/** Fallos seguidos por WebSocket antes de probar con sondeo (uno solo puede ser el servidor reiniciándose). */
export const WEBSOCKET_FAILURES_BEFORE_POLLING = 2;
/**
 * Espera de cada intento solo por WebSocket (ms). Socket.IO espera 20 s por defecto: un proxy que se traga la conexión
 * sin cerrarla tenía al jugador 40 s mirando la pantalla antes de probar el sondeo.
 */
export const WEBSOCKET_CONNECT_TIMEOUT_MS = 5000;
/** Espera de Socket.IO con el sondeo de respaldo (la de siempre). */
export const POLLING_CONNECT_TIMEOUT_MS = 20000;

/** Opciones de io() para el primer intento. */
export function initialSocketOptions() {
  return { transports: [...WEBSOCKET_ONLY], upgrade: false, timeout: WEBSOCKET_CONNECT_TIMEOUT_MS };
}

/**
 * Decide el transporte de los reintentos. `opts` es el objeto de opciones del Manager de Socket.IO (socket.io.opts),
 * que lee en cada reconexión; `setTimeoutMs` cambia la espera de conexión del Manager (socket.io.timeout(ms): el
 * Manager la copia al crearse y no vuelve a leer opts.timeout).
 * @param {{ transports?: string[], upgrade?: boolean }} opts
 * @param {((ms: number) => void) | null} [setTimeoutMs]
 */
export function createTransportFallback(opts, setTimeoutMs = null) {
  let failures = 0;
  const useWebsocketOnly = () => {
    opts.transports = [...WEBSOCKET_ONLY];
    opts.upgrade = false;
    setTimeoutMs?.(WEBSOCKET_CONNECT_TIMEOUT_MS);
  };
  return {
    /** connect_error. @returns {boolean} si se pasa al sondeo desde ahora */
    onConnectError() {
      failures++;
      if (failures < WEBSOCKET_FAILURES_BEFORE_POLLING || opts.transports?.[0] === 'polling') return false;
      opts.transports = [...POLLING_FALLBACK];
      opts.upgrade = true;
      setTimeoutMs?.(POLLING_CONNECT_TIMEOUT_MS);
      return true;
    },
    /** Conectado (o subido a WebSocket) por `transport`: si es WebSocket, los reintentos vuelven a ir directos. */
    onTransport(transport) {
      if (transport !== 'websocket') return;
      failures = 0;
      useWebsocketOnly();
    },
    get usingPolling() {
      return opts.transports?.[0] === 'polling';
    }
  };
}

/**
 * Intervalo entre instantáneas recibidas (ms), para ?perf y las mediciones: a 20 Hz lo normal es 50 ms; con sondeo o un
 * servidor que se atasca llegan a ráfagas (intervalos de ~0 ms seguidos de huecos largos).
 * @param {number} [size] intervalos que se guardan
 */
export function createArrivalStats(size = 200) {
  const buf = new Float64Array(size);
  let n = 0;
  let next = 0;
  let last = null;
  return {
    /** @param {number} now performance.now() de la llegada */
    record(now) {
      if (last !== null) {
        buf[next] = now - last;
        next = (next + 1) % size;
        if (n < size) n++;
      }
      last = now;
    },
    reset() {
      n = 0;
      next = 0;
      last = null;
    },
    /** @returns {{ count: number, p50: number, p95: number, max: number, under10: number } | null} */
    stats() {
      if (n === 0) return null;
      const s = Array.from(buf.subarray(0, n)).sort((a, b) => a - b);
      const q = (p) => s[Math.min(n - 1, Math.floor(p * (n - 1)))];
      return { count: n, p50: q(0.5), p95: q(0.95), max: s[n - 1], under10: s.filter((d) => d < 10).length };
    }
  };
}
