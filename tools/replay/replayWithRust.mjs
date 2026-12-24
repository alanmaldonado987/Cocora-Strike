// tools/replay/replayWithRust.mjs
// Repite una partida grabada (replayMatch.mjs) y da cada paso de las personas dos veces: con stepPlayer, que es el que
// cuenta, y con el WASM (client/js/net/wasmSim.js) sobre una copia. Compara estado, eventos y vehículo bit a bit. Es la
// prueba con la que se decide si sigue la migración a Rust (docs/MIGRACION_RUST.md): ante la duda, no aprueba.
//
//   node tools/replay/replayWithRust.mjs recordings/<archivo>.cocorarec.gz [--nativo]
//
// (`npm run repetir:rust -- …` es lo mismo, si npm no pierde el `--`: en PowerShell algunas versiones lo hacen, y sin
// --nativo no se prueba Rust nativo.)
//
// Con --nativo, las mismas llamadas pasan además por Rust nativo (simLog.mjs), que debe dar lo mismo que el WASM.
//
// Sale con 0 si todo es igual, con 1 si algo difiere o quedó sin probar (también si la grabación está cortada) y con 2 si
// falta el archivo o el WASM.
//
// Va antes que cualquier import de server/ (stepSpyLoader.mjs): si server/ ya está cargado no se ve ningún paso, y sin
// pasos no aprueba.

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { createPlayerKinematicState } from '../../shared/physics/playerController.js';
import { CAMPOS_ESTADO, CAMPOS_EVENTOS, CAMPOS_VEHICULO } from '../rust/huellaSim.mjs';
import { MAP_HASHES, mapHash } from './mapHash.mjs';
import { loggedSimCliente, NativeReplay } from './simLog.mjs';
import { setStepObserver } from './stepSpy.mjs';

export { mapHash };

register('../perf/loader.mjs', import.meta.url);
register('./stepSpyLoader.mjs', import.meta.url);
const { createWasmSim, loadWasmSim } = await import('../../client/js/net/wasmSim.js');

const WASM_JS = new URL('../../shared/wasm/cocora_wasm.js', import.meta.url);
const WASM_BYTES = new URL('../../shared/wasm/cocora_wasm_bg.wasm', import.meta.url);

/** Con qué nace un jugador. El servidor crea algunos de estos campos más tarde: mientras faltan, equivalen a esto. */
const BIRTH_STATE = createPlayerKinematicState();
const NO_DEFAULTS = Object.freeze({});
/** Para preguntarle a wasmSim.js si un campo de la salida es un objeto (`sim.same`): cualquiera sirve. */
const AN_OBJECT = Object.freeze({});
/** `code` del error cuando el WASM falta o no carga: la consola sale con 2. */
const NO_WASM = 'SIN_WASM';

// ---------- Comparar un paso ----------

/** ¿Un objeto literal? Los demás (arreglos, mapas) solo son iguales si son el mismo. */
function isPlainObject(v) {
  return v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
}

function diffValue(js, rust, at) {
  if (Object.is(js, rust)) return null;
  if (isPlainObject(js) && isPlainObject(rust)) return diffFields(js, rust, at, Object.keys(js));
  return { path: at, js, rust };
}

/**
 * Compara todas las claves de los dos objetos, primero las de `order`. No solo las que Rust conoce: si stepPlayer
 * escribiera una nueva, la copia no la tendría y se vería aquí.
 */
function diffFields(js, rust, at, order, defaults = NO_DEFAULTS) {
  for (const key of new Set([...order, ...Object.keys(js), ...Object.keys(rust)])) {
    const diff = diffValue(orDefault(js, key, defaults), orDefault(rust, key, defaults), `${at}.${key}`);
    if (diff) return diff;
  }
  return null;
}

/** El valor de `key`, o el de `defaults` si falta (null no es faltar). */
function orDefault(obj, key, defaults) {
  return obj[key] === undefined ? defaults[key] : obj[key];
}

/**
 * Primera diferencia entre dos pasos, o null. Los números se comparan bit a bit (0 y -0 son distintos).
 * @param {{ state: any, events: any, vehicle: any }} js lo que dejó stepPlayer
 * @param {{ state: any, events: any, vehicle: any }} rust lo que dejó el WASM
 * @returns {{ path: string, js: any, rust: any } | null}
 */
export function diffStep(js, rust) {
  return diffParts(js, rust, BIRTH_STATE);
}

/**
 * Como diffStep, con la salida de Rust sin pasar por wasmSim.js (`readRawOutput`): Rust devuelve siempre todos los campos,
 * así que aquí uno que falte no equivale a nada.
 */
function diffRawStep(js, raw) {
  return diffParts({ ...js, state: fillBirthState({ ...js.state }) }, raw, NO_DEFAULTS);
}

function diffParts(js, rust, stateDefaults) {
  const state = diffFields(js.state, rust.state, 'state', CAMPOS_ESTADO, stateDefaults);
  if (state) return state;
  const events = diffFields(js.events, rust.events, 'events', CAMPOS_EVENTOS);
  if (events) return events;
  if (!js.vehicle || !rust.vehicle) return diffValue(js.vehicle ?? null, rust.vehicle ?? null, 'vehicle');
  return diffFields(js.vehicle, rust.vehicle, 'vehicle', CAMPOS_VEHICULO);
}

// ---------- Mapas ----------

/** ¿El mapa que genera Rust es el de JS? Si no se puede saber, no. */
function isSameMap(wasmModule, mapId, seed) {
  try {
    const expected = mapHash(mapId, seed);
    return JSON.parse(MAP_HASHES[mapId].rust(wasmModule, seed)).mapa === expected;
  } catch (err) {
    console.warn(`[repetir:rust] no se pudo comparar el mapa ${mapId}:`, err?.message ?? err);
    return false;
  }
}

// ---------- Repetir ----------

/** Copia superficial en la que el WASM puede escribir: también se copian los `fields` que son objetos. */
function copyFor(source, fields) {
  const copy = { ...source };
  for (const key of fields) if (copy[key] !== null && typeof copy[key] === 'object') copy[key] = structuredClone(copy[key]);
  return copy;
}

/** Pone en `state` los campos que el servidor aún no creó. */
function fillBirthState(state) {
  for (const key in BIRTH_STATE) if (state[key] === undefined) state[key] = BIRTH_STATE[key];
  return state;
}

/**
 * Lo que devolvió Rust en el último paso, campo por campo. wasmSim.js no escribe de vuelta lo que viene ausente ni casi
 * nada del paseo de la rueda (al cliente no le hace falta): comparar solo la copia escrita taparía esos errores.
 *
 * Lo que no pasa por Rust (el nombre, las armas) sale de `written`, la copia sobre la que se dio el paso.
 * @param {any} sim
 * @param {{ state: any, vehicle: any }} written
 * @returns {{ state: any, events: any, vehicle: any }}
 */
function readRawOutput(sim, written) {
  const { stateKeys, stateReadOnly, rideAt, rideKeys, nState, eventKeys, eventIsVehicle, vehicleKeys } = sim.layout;
  const valueAt = (i) => sim.value(i, undefined);

  const state = { ...written.state };
  stateKeys.forEach((key, i) => {
    // (`downed` y `shield` no los devuelve: Rust no los cambia)
    if (stateReadOnly[i] && sim.same(i, undefined)) return;
    state[key] = valueAt(i);
  });
  // El paseo, solo si es en la rueda: Rust no modela las demás atracciones y las deja ausentes
  const ride = written.state.ridingAttraction;
  if (sim.same(rideAt, AN_OBJECT)) {
    state.ridingAttraction = { ...ride };
    rideKeys.forEach((key, i) => { state.ridingAttraction[key] = valueAt(rideAt + 1 + i); });
  } else if (ride?.type === 'ferris' || !sim.same(rideAt, undefined)) {
    state.ridingAttraction = undefined;
  }

  const events = { vehicle: {} };
  eventKeys.forEach((key, i) => { (eventIsVehicle[i] ? events.vehicle : events)[key] = valueAt(nState + i); });

  const vehicleAt = nState + eventKeys.length;
  if (sim.outLen === vehicleAt) return { state, events, vehicle: null };
  const vehicle = { ...written.vehicle };
  vehicleKeys.forEach((key, i) => { vehicle[key] = valueAt(vehicleAt + i); });
  return { state, events, vehicle };
}

/** Da cada paso en Rust sobre una copia, luego el de verdad, y lleva las cuentas. */
class StepChecker {
  /** @param {{ SimCliente: any, memory: WebAssembly.Memory }} wasm */
  constructor(wasm) {
    this.wasm = wasm;
    /** El simulador de `map`; null si no se pudo crear. */
    this.sim = null;
    this.map = null;
    /** Mapas distintos por los que pasó la partida. */
    this.maps = new Map();
    /** Último tick terminado: los pasos se dan dentro del siguiente. */
    this.ticksDone = 0;
    this.steps = 0;
    this.fallbacks = 0;
    this.failures = 0;
    this.mismatches = 0;
    this.first = null;
    this.observe = this.observe.bind(this);
  }

  /** El observador de stepSpy.mjs. */
  observe(real, state, input, dt, map, options) {
    this.steps++;
    const rust = this.stepInRust(state, input, dt, map, options);
    let events;
    try {
      events = real(state, input, dt, map, options);
    } catch (err) {
      // La sala sigue (como en vivo), pero ese paso no se pudo comparar
      this.fail('stepPlayer lanzó un error', err);
      throw err;
    }
    if (rust) this.compare(state.id, { state, events, vehicle: options.vehicle }, rust);
    return events;
  }

  /**
   * @returns {{ written: any, raw: any } | null} lo que wasmSim.js dejó escrito y lo que devolvió Rust (null si el paso
   *   cayó a JS); null si no se pudo dar
   */
  stepInRust(state, input, dt, map, options) {
    try {
      this.useMap(map);
      if (!this.sim) return null;
      const copy = fillBirthState(copyFor(state, CAMPOS_ESTADO));
      const vehicle = options.vehicle && copyFor(options.vehicle, CAMPOS_VEHICULO);
      const eventsOut = options.eventsOut && structuredClone(options.eventsOut);
      this.sim.syncMap(map, state.x, state.z);
      const { fallbacks } = this.sim.stats;
      const events = this.sim.step(copy, input, dt, map, { ...options, eventsOut, vehicle });
      const written = { state: copy, events, vehicle };
      // Un paso que cayó a JS ya cuenta como tal, y la salida que hay es la del anterior
      const isFromRust = !this.sim.disabled && this.sim.stats.fallbacks === fallbacks;
      return { written, raw: isFromRust ? readRawOutput(this.sim, written) : null };
    } catch (err) {
      this.fail('no se pudo dar un paso en Rust', err);
      return null;
    }
  }

  compare(playerId, js, rust) {
    try {
      const diff = diffStep(js, rust.written) ?? (rust.raw && diffRawStep(js, rust.raw));
      if (!diff) return;
      this.mismatches++;
      // (copiado: la sala sigue cambiando el mismo jugador)
      this.first ??= { tick: this.ticksDone + 1, playerId, path: diff.path, js: structuredClone(diff.js), rust: structuredClone(diff.rust) };
    } catch (err) {
      // (si saliera de aquí, la sala lo tomaría por un error suyo y seguiría)
      this.fail('no se pudo comparar un paso', err);
    }
  }

  fail(what, err) {
    this.failures++;
    console.warn(`[repetir:rust] ${what} (tick ${this.ticksDone + 1}):`, err?.message ?? err);
  }

  /** Un simulador por objeto de mapa: la sala usa uno nuevo en cada partida. */
  useMap(map) {
    if (map === this.map) return;
    this.release();
    this.map = map;
    this.maps.set(`${map.mapId} ${map.seed}`, { mapId: map.mapId, seed: map.seed });
    this.sim = createWasmSim(this.wasm, map);
    if (!this.sim) this.fail('no hay simulador de Rust', new Error(`mapa ${map.mapId}`));
  }

  /** Suelta el simulador y suma sus cuentas. */
  release() {
    if (this.sim) {
      this.fallbacks += this.sim.stats.fallbacks;
      this.failures += this.sim.stats.failures;
      this.sim.free();
    }
    this.sim = null;
    this.map = null;
  }
}

const noWasmError = (message) => Object.assign(new Error(message), { code: NO_WASM });

/** Carga el módulo del WASM y lo que createWasmSim necesita de él. */
async function loadWasm() {
  if (!existsSync(WASM_JS) || !existsSync(WASM_BYTES)) throw noWasmError('falta el WASM: npm run wasm');
  const wasm = await loadWasmSim(WASM_JS.href, await readFile(WASM_BYTES));
  if (!wasm) throw noWasmError('el WASM no carga: npm run wasm');
  return { wasm, module: await import(WASM_JS.href) };
}

/**
 * Repite la grabación y compara cada paso con el de Rust.
 * @param {string} file grabación (.cocorarec.gz)
 * @param {{ wrapCore?: (SimCliente: any) => any, onTick?: (tick: number) => void | Promise<void>,
 *   native?: boolean | { command: string, args: string[], stallMs?: number } }} [opts]
 *   wrapCore: la clase que se usa en vez de SimCliente; onTick: tras cada tick, y se espera; native: repite también en Rust
 *   nativo (con otro programa, en las pruebas)
 * @returns {Promise<{ replay: Awaited<ReturnType<typeof import('./replayMatch.mjs').replayRecording>>, steps: number,
 *   fallbacks: number, failures: number, mismatches: number,
 *   first: null | { tick: number, playerId: string, path: string, js: any, rust: any },
 *   maps: Array<{ mapId: string, seed: number, equal: boolean }>,
 *   native: null | import('./simLog.mjs').NativeResult, isEqual: boolean, ok: boolean }>} native: null si no se pidió;
 *   isEqual: lo que se repitió es igual; ok: además se repitió entera
 */
export async function replayWithRust(file, { wrapCore = (SimCliente) => SimCliente, onTick, native = false } = {}) {
  const { wasm, module } = await loadWasm();
  // Con el gancho ya registrado: trae server/
  const { replayRecording } = await import('./replayMatch.mjs');
  const Core = wrapCore(wasm.SimCliente);
  const nativeReplay = native ? new NativeReplay(native === true ? undefined : native) : null;
  const SimCliente = nativeReplay ? loggedSimCliente(Core, nativeReplay.write) : Core;
  const checker = new StepChecker({ SimCliente, memory: wasm.memory });
  setStepObserver(checker.observe);
  let replay;
  try {
    replay = await replayRecording(file, {
      onTick: async (tick) => {
        checker.ticksDone = tick;
        await onTick?.(tick);
        await nativeReplay?.drained();
      }
    });
  } finally {
    setStepObserver(null);
    checker.release();
    if (!replay) await nativeReplay?.abort();
  }
  const nativeResult = nativeReplay && await nativeReplay.finish();
  const { steps, fallbacks, failures, mismatches, first } = checker;
  const maps = [...checker.maps.values()].map(({ mapId, seed }) => ({ mapId, seed, equal: isSameMap(module, mapId, seed) }));
  // (un tick a medias puede dejar pasos sin dar; una entrada que falla se descarta entera, como en vivo)
  const isAllProven = steps > 0 && fallbacks === 0 && failures === 0 && mismatches === 0 && replay.tickErrors === 0;
  const isNativeEqual = !nativeResult || (nativeResult.error === null && nativeResult.steps === steps);
  const isEqual = replay.firstDivergence === null && isAllProven && maps.every((m) => m.equal) && isNativeEqual;
  // (el servidor cierra bien el archivo con Ctrl+C: si está cortado, no se sabe qué falta)
  return { replay, steps, fallbacks, failures, mismatches, first, maps, native: nativeResult, isEqual, ok: isEqual && !replay.truncated };
}

// ---------- Uso por consola ----------

/** Una línea por mapa y una de resumen. */
function printReport(r, secs) {
  for (const m of r.maps) console.log(`${m.mapId} (semilla ${m.seed}): ${m.equal ? 'mapa igual en Rust' : 'mapa DISTINTO en Rust'}`);
  const counts = `${r.steps} pasos en ${r.replay.ticks} ticks: ${r.mismatches} distintos, ${r.fallbacks} por JS, ${r.failures} fallos (${secs} s)`;
  const reasons = [];
  if (r.replay.firstDivergence) reasons.push(`la repetición se separa de la grabación en el tick ${r.replay.firstDivergence.tick}`);
  if (r.steps === 0) reasons.push('no se probó ningún paso');
  if (r.first) reasons.push(`primera diferencia en el tick ${r.first.tick}, jugador ${r.first.playerId}, ${r.first.path}: JS ${inspect(r.first.js)}, Rust ${inspect(r.first.rust)}`);
  const { ticks, truncated, inputErrors, tickErrors } = r.replay;
  if (inputErrors || tickErrors) reasons.push(`con errores al repetir: ${inputErrors} entradas, ${tickErrors} ticks`);
  reasons.push(describeNative(r.native));
  // Una falla en lo que sí se repitió no se tapa: grabar otra vez no la arregla
  const label = truncated
    ? `INCOMPLETA${r.isEqual ? '' : ' y FALLA'}: solo se repitieron ${ticks} ticks, la grabación está cortada o dañada; `
    : `${r.isEqual ? 'OK' : 'FALLA'}: `;
  console.log(label + [counts, ...reasons].join('; '));
}

/** @param {import('./simLog.mjs').NativeResult | null} native */
function describeNative(native) {
  if (!native) return 'Rust nativo sin probar (--nativo)';
  return native.error === null ? `Rust nativo: ${native.steps} pasos iguales` : `Rust nativo FALLA: ${native.error}`;
}

/** @param {string[]} args @returns {Promise<number>} código de salida */
async function runFromConsole(args) {
  const [file, ...rest] = args.filter((arg) => arg !== '--nativo');
  // (un argumento de más no se ignora: con «--natibo» se creería que el nativo se probó)
  if (!file || rest.length > 0) {
    console.error('Uso: node tools/replay/replayWithRust.mjs <archivo .cocorarec.gz> [--nativo]');
    return 2;
  }
  if (!existsSync(file)) {
    console.error(`No existe ${file}`);
    return 2;
  }
  const t0 = Date.now();
  try {
    const r = await replayWithRust(file, { native: args.includes('--nativo') });
    printReport(r, ((Date.now() - t0) / 1000).toFixed(1));
    return r.ok ? 0 : 1;
  } catch (err) {
    console.error(`FALLA: no se pudo repetir ${file}: ${err?.message ?? err}`);
    return err?.code === NO_WASM || err?.code === 'OLD_RECORDING' ? 2 : 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await runFromConsole(process.argv.slice(2)));
}
