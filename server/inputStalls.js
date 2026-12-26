// server/inputStalls.js
// Registro de atascos y ráfagas de los pasos de entrada de cada jugador (server/room/playerActions.js, runQueuedInputSteps).
// El servidor solo mueve a un humano con los pasos que manda su juego: si dejan de llegar se queda quieto y, cuando llegan
// juntos, se pone al día más rápido de lo normal. Los demás lo ven «pegarse» y luego «lanzarse». Esto solo mide: no cambia
// el movimiento. Cada atasco sale en logs/tirones-AAAA-MM-DD.log y al final de la partida hay un resumen por jugador
// (también en la consola).

import fs from 'node:fs';
import path from 'node:path';

/** Ticks seguidos sin pasos (150 ms) para contarlo como atasco: uno o dos son el vaivén normal de la red. */
export const STALL_MIN_TICKS = 3;
/** Atascos que se escriben uno por uno por jugador y partida; el resumen los cuenta todos. */
export const MAX_LINES_PER_PLAYER = 40;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const nameOf = (p) => String(p.name || 'sin nombre').replace(/[^\p{L}\p{N} _.-]/gu, '?').slice(0, 20);
const r1 = (n) => Math.round(n * 10) / 10;

/** Escribe en logs/tirones-AAAA-MM-DD.log; si la carpeta no deja, se queda solo con la consola. */
export function createStallFile({ dir, now = () => new Date(), warn = console.warn }) {
  let broken = false;
  return (text) => {
    if (broken) return;
    try {
      const d = now();
      const file = path.join(dir, `tirones-${dayOf(d)}.log`);
      fs.mkdirSync(dir, { recursive: true });
      if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_FILE_BYTES) return;
      fs.appendFileSync(file, `[${timeOf(d)}] ${text}\n`);
    } catch (err) {
      broken = true;
      warn(`[tirones] no se puede escribir en ${dir}: ${err?.message || err}`);
    }
  };
}

/**
 * @param {{ tickMs: number, stepsPerTick: number, settledQueue: number, write?: (line: string) => void, log?: (line: string) => void }} opts
 *   settledQueue: con la cola en este tamaño o menos, el jugador ya se puso al día.
 */
export function createInputStalls({ tickMs, stepsPerTick, settledQueue, write = () => {}, log = console.log }) {
  /** @type {Map<string, any>} cuenta de la partida en curso, por id de jugador */
  const stats = new Map();
  const of = (p) => {
    let s = stats.get(p.id);
    if (!s) {
      s = { name: nameOf(p), emptyTicks: 0, x: p.x, z: p.z, speed: 0, burst: null, ticks: 0, stalls: 0, stallMs: 0, worstMs: 0, maxSteps: 0, fastTicks: 0, dropped: 0, lines: 0 };
      stats.set(p.id, s);
    }
    return s;
  };

  return {
    /** Un tick sin pasos de un jugador que está jugando. */
    empty(p) {
      const s = of(p);
      s.ticks++;
      if (s.emptyTicks === 0) {
        s.x = p.x;
        s.z = p.z;
        s.speed = Math.hypot(p.vx || 0, p.vz || 0);
      }
      s.emptyTicks++;
    },

    /** Un tick con pasos, ya simulados. `ran`: cuántos corrieron; `queued`: cuántos había antes; `left`: cuántos quedan. */
    ran(p, ran, queued, left) {
      const s = of(p);
      s.ticks++;
      if (ran > s.maxSteps) s.maxSteps = ran;
      if (ran > stepsPerTick + 1) s.fastTicks++;
      if (s.emptyTicks >= STALL_MIN_TICKS && !s.burst) {
        s.burst = { gapMs: s.emptyTicks * tickMs, arrived: queued, ticks: 0, steps: 0, max: 0, speed: s.speed, x: s.x, z: s.z };
      }
      s.emptyTicks = 0;
      const b = s.burst;
      if (!b) return;
      b.ticks++;
      b.steps += ran;
      if (ran > b.max) b.max = ran;
      if (left > settledQueue) return;
      // Se puso al día: cuánto estuvo quieto, cuánto recorrió después y a cuántas veces el ritmo normal
      s.burst = null;
      s.stalls++;
      s.stallMs += b.gapMs;
      if (b.gapMs > s.worstMs) s.worstMs = b.gapMs;
      if (s.lines++ >= MAX_LINES_PER_PLAYER) return;
      const dist = Math.hypot(p.x - b.x, p.z - b.z);
      const rate = b.steps / (b.ticks * stepsPerTick);
      write(
        `${s.name} · quieto ${b.gapMs} ms (iba a ${r1(b.speed)} m/s) · llegaron ${b.arrived} pasos juntos · se puso al día en ${b.ticks * tickMs} ms` +
          ` a ×${r1(rate)} del ritmo normal (máx ${b.max} pasos en un tick) · recorrió ${r1(dist)} m`
      );
    },

    /** Pasos tirados porque la cola se llenó: el jugador rebota a donde lo tiene el servidor. */
    dropped(p, n) {
      of(p).dropped += n;
    },

    /** Fin de la partida: una línea por jugador, y vuelta a empezar. */
    endMatch(matchId) {
      const lines = [];
      for (const s of stats.values()) {
        if (s.ticks === 0) continue;
        lines.push(
          s.stalls === 0 && s.dropped === 0
            ? `${s.name}: sin atascos`
            : `${s.name}: ${s.stalls} atascos, ${s.stallMs} ms quieto en total, el peor ${s.worstMs} ms, hasta ${s.maxSteps} pasos en un tick,` +
                ` ${s.fastTicks} ticks acelerado (${r1((s.fastTicks * 100) / s.ticks)} %), ${s.dropped} pasos tirados`
        );
      }
      stats.clear();
      if (lines.length === 0) return;
      const text = `RESUMEN de la partida ${matchId ?? '?'} · ${lines.join(' | ')}`;
      write(text);
      log(`[tirones] ${text}`);
    }
  };
}
