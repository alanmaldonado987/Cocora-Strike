// client/js/net/wasmReport.js
// Informe de cada jugador para la sesión en la LAN: con ?simwasm o ?protowasm, al acabar la partida o salir de ella manda
// una línea MEDIDA al registro del servidor (core/errorLog.js). main.js le pasa las cuentas y las muestras. Lógica pura.
// Lo que no se midió no va en el informe: un 0 se leería como «todo bien».

/** Con menos tiempo jugando (ms) no se manda: las cuentas por minuto no dirían nada. */
const MIN_PLAYED_MS = 60_000;
/** Nombre en el informe y cuenta del simulador. Cada mapa crea otro, con las cuentas en 0. */
const SIM_FIELDS = [['pasos', 'steps'], ['fallbacks', 'fallbacks'], ['fallas', 'failures'], ['distintos', 'mismatches']];
/** Cuentas acumuladas por la página: las del decodificador y las veces que se pasó del canal UDP al WebSocket o al revés. */
const PAGE_FIELDS = [
  ['protoTablas', 'protoTables'], ['protoDistintos', 'protoMismatches'], ['protoFallbacks', 'protoFallbacks'],
  ['cambiosTransporte', 'channelSwitches']
];
/** Con alguna por encima de 0 el informe se manda aunque se haya jugado poco: una falla no se calla. */
const FAILURE_FIELDS = ['fallas', 'distintos', 'protoDistintos'];

const round2 = (v) => Math.round(v * 100) / 100;

/**
 * Percentil por rango más cercano (q entre 0 y 1). null sin valores.
 * @param {number[]} values
 * @param {number} q
 */
export function percentile(values, q) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];
}

/**
 * `totals`: { sim, steps, fallbacks, failures, mismatches, corrections, protoTables, protoMismatches, protoFallbacks,
 * channelSwitches },
 * sin valor lo que no exista; `sim` es el simulador del que salen las cuentas, para saber si cambió. `info`:
 * { modo, proto, mapa, calidad, jugador, transporte }, con modo y proto en 'js', 'wasm' o 'sombra', y transporte en 'udp' o
 * 'ws'.
 * @param {{ send: (fields: Record<string, any>) => void, now?: () => number }} o
 */
export function createWasmReport({ send, now = () => performance.now() }) {
  /** La partida en curso, o null. */
  let match = null;

  /** Suma el tiempo y las correcciones desde la última vez, si en ese tramo se podía jugar. */
  function settle(corrections) {
    const t = now();
    if (match.isPlaying) {
      match.playedMs += t - match.since;
      match.corrections += corrections - match.lastCorrections;
    }
    match.since = t;
    match.lastCorrections = corrections;
  }

  /**
   * Fin de la partida o salida: manda la resta de las cuentas. La segunda llamada no hace nada.
   * @param {Record<string, any>} totals
   * @param {Record<string, string>} info
   */
  function finish(totals, info) {
    if (!match) return;
    settle(totals.corrections);
    const { base, playedMs, corrections, fps, ping } = match;
    match = null;
    const otherSim = totals.sim !== base.sim || SIM_FIELDS.some(([, k]) => totals[k] < base[k]);
    const minutes = playedMs / 60_000;
    const fields = { ...info, minutos: round2(minutes) };
    for (const [name, k] of SIM_FIELDS) if (totals[k] != null) fields[name] = totals[k] - (otherSim ? 0 : base[k] ?? 0);
    for (const [name, k] of PAGE_FIELDS) if (totals[k] != null) fields[name] = totals[k] - (base[k] ?? 0);
    // Distintos solo dice algo si se comparó: en sombra y con algún paso (o tabla) que sí dio el WASM
    if (info.modo !== 'sombra' || !(fields.pasos > fields.fallbacks)) delete fields.distintos;
    if (info.proto !== 'sombra' || !(fields.protoTablas > fields.protoFallbacks)) delete fields.protoDistintos;
    if (playedMs < MIN_PLAYED_MS && !FAILURE_FIELDS.some((name) => fields[name] > 0)) return;
    fields.correcciones = corrections;
    if (minutes > 0) fields.correccionesMin = round2(corrections / minutes);
    const samples = [['pingP50', ping, 0.5], ['pingP99', ping, 0.99], ['fpsP50', fps, 0.5], ['fpsP5', fps, 0.05]];
    for (const [name, values, q] of samples) if (values.length) fields[name] = Math.round(percentile(values, q));
    send(fields);
  }

  return {
    /**
     * La partida ya se ve. Con una en curso (otra ronda) no hace nada.
     * @param {Record<string, any>} totals
     * @param {number} [matchKey] de qué partida es (closeIfOther)
     */
    begin(totals, matchKey) {
      match ??= {
        key: matchKey, base: totals, since: now(), playedMs: 0, corrections: 0, lastCorrections: totals.corrections,
        isPlaying: true, skipFps: false, fps: [], ping: []
      };
    },
    /**
     * Llega otra partida sin que la anterior acabara (un corte se llevó el final y la vuelta a la sala): se cierra con
     * las cuentas y los datos de ahora, así que se llama antes de armar la nueva.
     * @param {number} matchKey
     * @param {Record<string, any>} totals
     * @param {Record<string, string>} info
     */
    closeIfOther(matchKey, totals, info) {
      if (match && match.key !== matchKey) finish(totals, info);
    },
    finish,
    /**
     * ¿Se puede jugar? (vivo y con la pestaña a la vista). Muerto u oculto, el tiempo, las correcciones y los FPS no
     * cuentan.
     * @param {boolean} isPlaying
     * @param {number} corrections las de la página hasta ahora
     */
    playing(isPlaying, corrections) {
      if (!match) return;
      settle(corrections);
      match.isPlaying = isPlaying;
      if (!isPlaying) match.skipFps = true; // la próxima ventana de FPS abarca la pausa
    },
    fps(value) {
      if (!match?.isPlaying) return;
      if (match.skipFps) match.skipFps = false;
      else match.fps.push(value);
    },
    ping(ms) {
      match?.ping.push(ms);
    }
  };
}
