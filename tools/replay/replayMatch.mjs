// tools/replay/replayMatch.mjs
// Reproductor de partidas grabadas con COCORA_GRABAR=1 (server/recording). Crea una sala con la misma semilla de azar,
// aplica las mismas entradas a la misma hora y, tras cada tick, compara el resumen del estado con el grabado. Es la prueba
// de que el servidor es reproducible (fase 0 de la migración a Rust) y la vara para medir el servidor de Rust.
//
//   npm run repetir -- recordings/<archivo>.cocorarec.gz
//
// Sale con código 0 si todos los ticks coinciden y con 1 en el primero distinto.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants, gunzipSync } from 'node:zlib';
import { GameRoom } from '../../server/gameRoom.js';
import { applyRoomInput } from '../../server/roomInputs.js';
import { stateDigest } from '../../server/recording/stateDigest.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** io que no manda nada (la repetición no tiene clientes). */
function silentIo() {
  const io = { emit() {}, to() { return io; }, except() { return io; } };
  return io;
}

/**
 * Lee la grabación; tolera un final cortado (el servidor se cerró sin vaciar el gzip).
 * @returns {Promise<{ lines: any[], truncated: boolean }>} truncated: le falta el final o lo que sigue a una línea ilegible
 */
async function readRecording(file) {
  const raw = await fs.readFile(file);
  let truncated = false;
  let text;
  try {
    text = gunzipSync(raw).toString('utf8');
  } catch (err) {
    if (err?.code !== 'Z_BUF_ERROR') throw err;
    // Al gzip le falta el cierre
    truncated = true;
    text = gunzipSync(raw, { finishFlush: constants.Z_SYNC_FLUSH }).toString('utf8');
  }
  const lines = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      lines.push(JSON.parse(line));
    } catch {
      truncated = true; // a medias (la última) o dañada
      break;
    }
  }
  return { lines, truncated };
}

/**
 * Malla de navegación de los bots como la vio la partida grabada: la misma malla (NavService real), pero solo desde el
 * tick en que estaba lista en vivo (el hilo de Recast la entrega cuando puede).
 */
async function createReplayNav() {
  const { NavService } = await import('../../server/nav/navService.js');
  const real = new NavService({ log: {} });
  const gate = {
    open: false,
    real,
    request: (seed, mapId) => real.request(seed, mapId),
    getNav: (seed, mapId) => (gate.open ? real.getNav(seed, mapId) : null),
    dispose: () => real.dispose()
  };
  return gate;
}

/**
 * @param {string} file grabación (.cocorarec.gz)
 * @param {{ onTick?: (tick: number) => void | Promise<void> }} [opts] onTick: tras cada tick, y se espera
 * @returns {Promise<{ ticks: number, inputErrors: number, tickErrors: number, truncated: boolean,
 *   firstDivergence: null | { tick: number, expected: string, got: string } }>}
 */
export async function replayRecording(file, { onTick } = {}) {
  const { lines, truncated } = await readRecording(file);
  const header = lines[0];
  if (!header || header.k !== 'h') throw new Error(`${file}: no es una grabación de partida (falta la cabecera)`);
  if (header.physics === 'rapier') {
    const { initPhysicsEngine } = await import('../../shared/physics/rapierWorld.js');
    await initPhysicsEngine({ loadAsset: (rel) => fs.readFile(path.join(ROOT_DIR, 'client', 'assets', 'models', rel)) });
  }
  let ms = header.startMs ?? 0;
  const room = new GameRoom(silentIo(), { randomSeed: header.seed, clock: () => ms });
  clearTimeout(room.tickInterval);
  if (room.nextSeed !== header.nextSeed) {
    throw new Error(`la semilla del mapa no coincide (grabada ${header.nextSeed}, repetida ${room.nextSeed})`);
  }
  const nav = header.nav ? await createReplayNav() : null;
  if (nav) room.enableNavigation(nav);

  let ticks = 0;
  // Como en vivo: un mensaje que falla se registra y se sigue (guardedHandler), y un tick que falla también
  // (runScheduledTicks); la partida no se detiene por eso
  let inputErrors = 0;
  let tickErrors = 0;
  try {
    for (let i = 1; i < lines.length; i++) {
      const rec = lines[i];
      if (rec.k === 'i') {
        ms = rec.ms;
        try {
          room.input(rec.ev, rec.id, rec.d, () => applyRoomInput(room, rec.ev, rec.id, rec.d));
        } catch {
          inputErrors++;
        }
      } else if (rec.k === 't') {
        ms = rec.ms;
        room._tickClockMs = rec.tt ?? undefined;
        if (nav) {
          nav.open = rec.nav;
          if (rec.nav && !room.botNavMesh()) await nav.real.request(room.seed, room.map?.mapId ?? room.mapId);
        }
        try {
          room.tick();
        } catch {
          tickErrors++;
        }
        ticks++;
        const got = stateDigest(room);
        if (got !== rec.dg) return { ticks, inputErrors, tickErrors, truncated, firstDivergence: { tick: rec.t, expected: rec.dg, got } };
        await onTick?.(rec.t);
      }
    }
  } finally {
    nav?.dispose();
  }
  return { ticks, inputErrors, tickErrors, truncated, firstDivergence: null };
}

// Uso por consola
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error('Uso: npm run repetir -- <archivo .cocorarec.gz>');
    process.exit(2);
  }
  const t0 = Date.now();
  const r = await replayRecording(file);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.firstDivergence) {
    const d = r.firstDivergence;
    console.log(`DISTINTA en el tick ${d.tick} (grabado ${d.expected}, repetido ${d.got}); ${r.ticks} ticks repetidos en ${secs} s`);
    process.exit(1);
  }
  const errors = r.inputErrors || r.tickErrors ? `; con errores: ${r.inputErrors} entradas, ${r.tickErrors} ticks` : '';
  console.log(`OK: ${r.ticks} ticks idénticos (${secs} s)${errors}`);
  process.exit(0);
}
