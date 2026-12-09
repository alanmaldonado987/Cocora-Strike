// server/room/tickScheduler.js
// Ritmo del tick del servidor (auditoría C13). Antes: setInterval(50 ms) con un acumulador. setInterval en Node se
// vuelve a armar desde que EMPIEZA cada vuelta, así que el retraso de cada disparo (1-2 ms con el portátil cargado) se
// sumaba: el acumulador llegaba a deber un tick cada ~25 y daba dos seguidos en la misma vuelta (dos instantáneas a la
// vez y luego un hueco de 100 ms: tirones de los rivales). Ahora cada tick tiene su hora fija (inicio + n·50 ms) y el
// temporizador se arma hasta la hora del siguiente: el retraso de un disparo no se arrastra.
// Tras un atasco de verdad (GC, disco) se simulan los ticks debidos, pero solo el último manda instantánea: las demás
// llegarían todas juntas y el cliente las vería como ráfaga.
//
// Lógica sin temporizadores (se prueba en Node): GameRoom pone el reloj y arma setTimeout.

/**
 * Ticks que tocan a la hora `now`.
 * @param {number} now performance.now()
 * @param {number} nextAt hora del siguiente tick
 * @param {number} tickMs
 * @param {number} earlyToleranceMs un disparo así de temprano ya cuenta como a su hora
 * @param {number} maxCatchup más ticks debidos que esto = pausa larga: se retoma desde ahora (un tick)
 * @returns {{ ticks: number, nextAt: number, resync: boolean }}
 */
export function dueTicks(now, nextAt, tickMs, earlyToleranceMs, maxCatchup) {
  const behind = now - nextAt + earlyToleranceMs;
  if (behind < 0) return { ticks: 0, nextAt, resync: false };
  const ticks = Math.floor(behind / tickMs) + 1;
  if (ticks > maxCatchup) return { ticks: 1, nextAt: now + tickMs, resync: true };
  return { ticks, nextAt: nextAt + ticks * tickMs, resync: false };
}

/**
 * Espera hasta el siguiente tick (ms). setTimeout de Node redondea a ms y casi nunca dispara antes: se pide 1 ms menos
 * (la tolerancia de dueTicks lo absorbe) para no llegar siempre tarde.
 * @param {number} now
 * @param {number} nextAt
 */
export function delayUntil(now, nextAt) {
  return Math.max(0, Math.floor(nextAt - now - 1));
}

/**
 * Medidas del tick (ms): cuánto tarda y con cuánto retraso empieza respecto a su hora. Para /health?perf.
 * @param {number} [size] muestras guardadas (1200 = 60 s a 20 Hz)
 */
export function createTickStats(size = 1200) {
  const dur = new Float64Array(size);
  const late = new Float64Array(size);
  let n = 0;
  let next = 0;
  let bursts = 0;
  let resyncs = 0;
  const pct = (arr) => {
    const s = Array.from(arr.subarray(0, n)).sort((a, b) => a - b);
    const q = (p) => +s[Math.min(n - 1, Math.floor(p * (n - 1)))].toFixed(2);
    return { p50: q(0.5), p95: q(0.95), max: q(1) };
  };
  return {
    /** @param {number} durationMs @param {number} lateMs */
    record(durationMs, lateMs) {
      dur[next] = durationMs;
      late[next] = lateMs;
      next = (next + 1) % size;
      if (n < size) n++;
    },
    /** Vuelta del temporizador con más de un tick (atasco) y pausas largas en que se retomó desde cero. */
    noteCatchup(ticks, resync) {
      if (ticks > 1) bursts++;
      if (resync) resyncs++;
    },
    snapshot() {
      if (n === 0) return { samples: 0, catchups: bursts, resyncs };
      return { samples: n, tickMs: pct(dur), lateMs: pct(late), catchups: bursts, resyncs };
    }
  };
}
