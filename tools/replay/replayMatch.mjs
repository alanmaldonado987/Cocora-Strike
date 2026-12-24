// tools/replay/replayMatch.mjs
// Reproductor de partidas grabadas con COCORA_GRABAR=1 (server/recording). Crea una sala con la misma semilla de azar,
// aplica las mismas entradas a la misma hora y, tras cada tick, compara el resumen del estado con el grabado. Es la prueba
// de que el servidor es reproducible (fase 0 de la migración a Rust) y la vara para medir el servidor de Rust.
//
//   npm run repetir -- recordings/<archivo>.cocorarec.gz [--traza <tick>]
//
// Con --traza deja el estado completo de ese tick en un .json junto a la grabación, para compararlo con el de Rust.
// Sale con código 0 si todos los ticks coinciden, con 1 en el primero distinto y con 2 si no se puede comparar.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { constants, gunzipSync } from 'node:zlib';
import { GameRoom } from '../../server/gameRoom.js';
import { applyRoomInput, offlineSocket } from '../../server/roomInputs.js';
import { RECORDING_VERSION } from '../../server/recording/matchRecorder.js';
import { rowsDigest, stateRows, traceRows } from '../../server/recording/stateDigest.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** `code` del error de una grabación con otra versión: no es una falla de la partida. */
export const OLD_RECORDING = 'OLD_RECORDING';

/** En `to`, delante de los ids: el aviso va a todos menos a ellos. */
export const ALL_EXCEPT = '!';

/**
 * io de la repetición: no hay clientes. Si se pide, cuenta cada aviso.
 * @param {(to: null | string[], ev: string, data: any) => void} [onEmit] `to`: a quién va (null: a todos los de la sala;
 *   [ALL_EXCEPT, ...ids]: a todos menos a esos)
 */
export function offlineIo(onEmit = () => {}) {
  const channel = (to) => ({
    emit: (ev, data) => onEmit(to, ev, data),
    to: (ids) => channel([ids].flat()),
    except: (ids) => channel([ALL_EXCEPT, ...[ids].flat()])
  });
  return channel(null);
}

/**
 * Socket de la repetición: lo que la sala le contesta directamente a quien entra o vuelve también cuenta como aviso.
 * @param {string} id
 * @param {(to: null | string[], ev: string, data: any) => void} [onEmit]
 */
export function replaySocket(id, onEmit = () => {}) {
  return { ...offlineSocket(id), emit: (ev, data) => onEmit([id], ev, data) };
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
 * tick en que estaba lista en vivo (el hilo de Recast la entrega cuando puede). Las que pide la sala por adelantado no se
 * arman: `deliver` pide la del mapa que se juega. También la usan las partidas de guion (test/helpers/scriptedMatch.mjs).
 */
export async function createReplayNav() {
  const { NavService } = await import('../../server/nav/navService.js');
  const real = new NavService({ log: {} });
  const gate = {
    open: false,
    request: async () => null,
    /** Antes de un tick con (`open`) o sin malla. */
    async deliver(room, open) {
      gate.open = open;
      if (open && !room.botNavMesh()) await real.request(room.seed, room.map?.mapId ?? room.mapId);
    },
    getNav: (seed, mapId) => (gate.open ? real.getNav(seed, mapId) : null),
    dispose: () => real.dispose()
  };
  return gate;
}

/**
 * @param {string} file grabación (.cocorarec.gz)
 * @param {{ onTick?: (tick: number) => void | Promise<void>, traceTick?: number,
 *   onEmit?: (tick: number, to: null | string[], ev: string, data: any) => void }} [opts] onTick: tras cada tick, y se
 *   espera. traceTick: tick del que se devuelve el estado completo. onEmit: cada aviso a los clientes, con el tick en
 *   curso (el de una entrada es el siguiente); los datos hay que copiarlos en ese momento
 * @returns {Promise<{ ticks: number, inputErrors: number, tickErrors: number, truncated: boolean,
 *   trace: null | Record<string, any>, firstDivergence: null | { tick: number, expected: string, got: string } }>}
 */
export async function replayRecording(file, { onTick, traceTick, onEmit } = {}) {
  const { lines, truncated } = await readRecording(file);
  const header = lines[0];
  if (!header || header.k !== 'h') throw new Error(`${file}: no es una grabación de partida (falta la cabecera)`);
  if (header.v !== RECORDING_VERSION) {
    throw Object.assign(new Error(`grabación de una versión anterior (v${header.v}): no se puede comparar`), { code: OLD_RECORDING });
  }
  if (header.physics === 'rapier') {
    const { initPhysicsEngine } = await import('../../shared/physics/rapierWorld.js');
    await initPhysicsEngine({ loadAsset: (rel) => fs.readFile(path.join(ROOT_DIR, 'client', 'assets', 'models', rel)) });
  }
  let ms = header.startMs ?? 0;
  let ticks = 0;
  const note = onEmit && ((to, ev, data) => onEmit(ticks + 1, to, ev, data));
  const io = offlineIo(note);
  const room = new GameRoom(io, { randomSeed: header.seed, clock: () => ms });
  clearTimeout(room.tickInterval);
  if (room.nextSeed !== header.nextSeed) {
    throw new Error(`la semilla del mapa no coincide (grabada ${header.nextSeed}, repetida ${room.nextSeed})`);
  }
  const nav = header.nav ? await createReplayNav() : null;
  if (nav) room.enableNavigation(nav);

  // Como en vivo: un mensaje que falla se registra y se sigue (guardedHandler), y un tick que falla también
  // (runScheduledTicks); la partida no se detiene por eso
  let inputErrors = 0;
  let tickErrors = 0;
  let trace = null;
  try {
    for (let i = 1; i < lines.length; i++) {
      const rec = lines[i];
      if (rec.k === 'i') {
        ms = rec.ms;
        try {
          room.input(rec.ev, rec.id, rec.d, () => applyRoomInput(room, rec.ev, rec.id, rec.d, replaySocket(rec.id, note)));
        } catch {
          inputErrors++;
        }
      } else if (rec.k === 't') {
        ms = rec.ms;
        room._tickClockMs = rec.tt ?? undefined;
        room._emitWorldTick = rec.em;
        await nav?.deliver(room, rec.nav);
        try {
          room.tick();
        } catch {
          tickErrors++;
        }
        ticks++;
        const rows = stateRows(room);
        if (rec.t === traceTick) trace = traceRows(room);
        const got = rowsDigest(rows);
        if (got !== rec.dg) return { ticks, inputErrors, tickErrors, truncated, trace, firstDivergence: { tick: rec.t, expected: rec.dg, got } };
        await onTick?.(rec.t);
      }
    }
  } finally {
    nav?.dispose();
  }
  return { ticks, inputErrors, tickErrors, truncated, trace, firstDivergence: null };
}

// ---------- Uso por consola ----------

/** @param {string[]} args @returns {Promise<number>} código de salida */
async function runFromConsole(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { traza: { type: 'string' } } });
  const [file, ...rest] = positionals;
  const traceTick = values.traza === undefined ? undefined : Number(values.traza);
  if (!file || rest.length > 0 || (traceTick !== undefined && !(Number.isInteger(traceTick) && traceTick > 0))) {
    console.error('Uso: npm run repetir -- <archivo .cocorarec.gz> [--traza <tick>]');
    return 2;
  }
  const t0 = Date.now();
  const r = await replayRecording(file, { traceTick });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.trace) {
    const out = `${file.replace(/\.cocorarec\.gz$/, '')}.tick${traceTick}.json`;
    await fs.writeFile(out, `${JSON.stringify(r.trace, null, 1)}\n`);
    console.log(`Estado del tick ${traceTick} en ${out}`);
  } else if (traceTick !== undefined) {
    console.error(`La grabación no llega al tick ${traceTick}`);
  }
  if (r.firstDivergence) {
    const d = r.firstDivergence;
    console.log(`DISTINTA en el tick ${d.tick} (grabado ${d.expected}, repetido ${d.got}); ${r.ticks} ticks repetidos en ${secs} s`);
    return 1;
  }
  const errors = r.inputErrors || r.tickErrors ? `; con errores: ${r.inputErrors} entradas, ${r.tickErrors} ticks` : '';
  console.log(`OK: ${r.ticks} ticks idénticos (${secs} s)${errors}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exit(await runFromConsole(process.argv.slice(2)));
  } catch (err) {
    console.error(err?.message ?? err);
    process.exit(err?.code === OLD_RECORDING ? 2 : 1);
  }
}
