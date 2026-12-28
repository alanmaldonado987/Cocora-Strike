// client/js/net/wasmSim.js
// Predicción con el WASM (fase 1f-1 de docs/MIGRACION_RUST.md): `step` da el paso de stepPlayer con SimCliente de
// rust/cocora-wasm, con la misma firma y el mismo retorno. El estado, la entrada, los eventos y el vehículo se aplanan
// en búferes que se reutilizan (el puente de rust/cocora-sim/src/puente.rs); `syncMap` copia al WASM los colisionadores
// que JS cambió cerca del jugador. Si un valor no se puede representar o el WASM falla, ese paso lo da stepPlayer.

import { createPlayerKinematicState, createStepEvents, stepPlayer } from '/shared/physics/playerController.js';
import { createVehicleEvents } from '/shared/physics/vehicleController.js';
import { BASCULE_CONTROL } from '/shared/map/maleconSouthLayout.js';
import { BRIDGE_SECTIONS } from '/shared/map/bridges.js';
import { encodeSpatialCellKey } from '/shared/spatial.js';

/** Tipo de cada campo del registro (`typeof` de JS), como `T_*` de puente.rs. */
const T_AUSENTE = 0;
const T_NULO = 1;
const T_NUM = 2;
const T_BOOL = 3;
const T_TEXTO = 4;
const T_OBJETO = 5;
/** Separa los textos del registro (`SEPARADOR` de rust/cocora-wasm/src/cliente.rs). */
const SEP = '\u0001';
/** Eventos que stepPlayer crea a medio camino y resetStepEvents no borra: son los únicos que el paso lee. */
const STICKY_EVENTS = Object.freeze(['diveStarted', 'diveLanded', 'climbedOutOfWater']);
/** Estado que Rust solo lee (`T_AUSENTE` en la salida): JS lo deja como estaba. */
const READ_ONLY_STATE = Object.freeze(['downed', 'shield']);
/**
 * Estado que el jugador del cliente puede no tener (controller.js no lo crea: lo ponen stepPlayer, cover.js o la
 * reconciliación más tarde) y que JS lee igual ausente que con su valor de createPlayerKinematicState: ausente, se
 * aplana como ese valor. Por qué da lo mismo, campo por campo:
 * - isDiving (false): solo se mira si es verdadero (`!state.isDiving`, `isProne || isDiving`, `isDiving ? …`).
 * - deployTimer, slideCooldownTimer (0): `(… || 0)` al empezar el paso, que los escribe siempre; antes, cover.js solo
 *   mira `deployTimer > 0`.
 * - coyoteTimer, jumpBufferTimer (0): `> 0` o `(… || 0)`; los `<= 0` van después de escribirlos en el mismo paso.
 * - airJumpUsed (false): solo `!state.airJumpUsed`, y el paso lo escribe al tocar el suelo o el agua.
 * - prevJumpHeld, prevCrouchHeld, prevSlideHeld, prevProneHeld, prevCoverHeld (false): solo `!state.prev…`.
 * - coverMode, coverSide, coverPeek (0): `> 0`, `=== LOW/WALL/OVER/SIDE`, `& 3`, `|| 0` o si es verdadero.
 * - coverNx, coverNz, coverTop (0): con `|| 0` o `|| 1`; sin eso, solo en cobertura, tras escribirlos con coverMode.
 * - vaultMode (MOVE_MODE.VAULT): `state.vaultMode || MOVE_MODE.VAULT`, o tras escribirlo al empezar el salto.
 * proneLockTimer no va: ausente no se lee igual que 0 (`proneLockTimer <= 0` es false si falta), así que ese paso lo da
 * stepPlayer; controller.js ya lo inicia en 0.
 */
export const ABSENT_AS_DEFAULT = Object.freeze([
  'isDiving',
  'deployTimer',
  'slideCooldownTimer',
  'coyoteTimer',
  'jumpBufferTimer',
  'airJumpUsed',
  'prevJumpHeld',
  'prevCrouchHeld',
  'prevSlideHeld',
  'prevProneHeld',
  'prevCoverHeld',
  'coverMode',
  'coverSide',
  'coverPeek',
  'coverNx',
  'coverNz',
  'coverTop',
  'vaultMode'
]);
/** Del vehículo que se conduce, lo que el paso solo lee: no se escribe de vuelta. */
const READ_ONLY_VEHICLE = Object.freeze(['id', 'destroyedAt', 'burnt']);
/** Del paseo de la rueda, lo único que cambia el paso (stepFerrisRider): se escribe sobre el mismo objeto. */
const RIDE_PREFIX = 'ridingAttraction.';
const VEHICLE_EVENT_PREFIX = 'vehicle.';
/** Capacidad inicial de los búferes de entrada (campos); crece si hay muchos vehículos que saltar. */
const INITIAL_CAPACITY = 512;

/**
 * Radio (m) alrededor del jugador en el que `syncMap` compara los colisionadores. Lo que un paso consulta queda dentro:
 * el avance de un cuadro (hasta 0,25 s: unos 12 m con el vehículo más rápido) más la búsqueda más ancha de stepPlayer y
 * de las colisiones (pocos metros). También alcanza para re-simular cerca de 1 s de pasos sin confirmar a toda velocidad.
 * Lo de más lejos se copia cuando el jugador se acerca: `last` sigue guardando lo que tiene Rust.
 */
export const SYNC_RADIUS = 48;

let warnedLoad = false;

/**
 * Carga el WASM (lo comparten ?simwasm y ?protowasm; `leerTabla` falta si está compilado sin `proto_leer_tabla`). En el
 * navegador basta la URL; en Node, `bytes` es el contenido de `cocora_wasm_bg.wasm`.
 * @param {string} [url]
 * @param {Uint8Array} [bytes]
 * @returns {Promise<{ SimCliente: any, memory: WebAssembly.Memory, leerTabla?: Function } | null>}
 *   null si falta o no carga (un aviso, una vez)
 */
export async function loadWasmSim(url = '/shared/wasm/cocora_wasm.js', bytes = undefined) {
  try {
    const mod = await import(url);
    const exports = await mod.default(bytes === undefined ? undefined : { module_or_path: bytes });
    if (typeof mod.SimCliente !== 'function' || !exports?.memory) throw new Error('el módulo no trae SimCliente');
    const leerTabla = typeof mod.proto_leer_tabla === 'function' ? mod.proto_leer_tabla : undefined;
    return { SimCliente: mod.SimCliente, memory: exports.memory, leerTabla };
  } catch (e) {
    if (!warnedLoad) {
      warnedLoad = true;
      console.warn('[wasm] no se cargó el WASM; se sigue en JS:', e?.message ?? e);
    }
    return null;
  }
}

/**
 * Un simulador para `map`, o null si no hay WASM, el mapa no es jugable en Rust o no tiene los mismos colisionadores.
 * @param {{ SimCliente: any, memory: WebAssembly.Memory } | null} wasm de loadWasmSim
 * @param {any} map el mapa de la partida (generateMap)
 * @param {{ shadow?: boolean }} [options] shadow: predice con stepPlayer y compara cada paso con el WASM
 * @returns {WasmSim | null}
 */
export function createWasmSim(wasm, map, { shadow = false } = {}) {
  if (!wasm || !map || typeof map.mapId !== 'string' || typeof map.seed !== 'number') return null;
  if (!Array.isArray(map.colliders?.allColliders)) return null;
  let core;
  try {
    core = new wasm.SimCliente(map.mapId, map.seed);
  } catch (e) {
    console.warn(`[simwasm] el mapa ${map.mapId} no se puede simular en Rust:`, e?.message ?? e);
    return null;
  }
  try {
    return new WasmSim(wasm, core, map, shadow);
  } catch (e) {
    freeCore(core);
    console.warn('[simwasm] no se pudo preparar el simulador:', e?.message ?? e);
    return null;
  }
}

/** Libera la instancia de Rust; tras un pánico puede fallar, y entonces ya no hay nada que liberar. */
function freeCore(core) {
  try {
    core.free();
  } catch {
    // (la instancia quedó inservible con el pánico: su memoria se va con el módulo)
  }
}

/**
 * Los colisionadores que el reloj de atracciones mueve (`enabled`, `minY` o `maxY`): se prueba el reloj de Rust en
 * varios tiempos con el puente levadizo en cada fase (aviso desde 0) y la rueda y el parque en otras posiciones. Deja a
 * Rust en otro mando y otro reloj: quien llama los vuelve a poner.
 * @param {any} core
 * @returns {Uint32Array}
 */
function clockManagedIds(core) {
  const C = BASCULE_CONTROL;
  const up = C.warning + C.raising;
  const down = up + C.autoLowerSec;
  const times = [0, C.warning / 2, C.warning + C.raising / 4, C.warning + C.raising / 2, C.warning + (3 * C.raising) / 4];
  times.push(up + C.autoLowerSec / 2, down + C.lowering / 4, down + C.lowering / 2, down + (3 * C.lowering) / 4, down + C.lowering + 5);
  times.push(101.3, 777.7, 1500.25, 3333.3);
  core.levadizo('warning', 0, 0);
  core.reloj(times[0]);
  const base = core.colisionadores();
  const moved = new Uint8Array(base.length / 3);
  for (let k = 1; k < times.length; k++) {
    core.reloj(times[k]);
    const now = core.colisionadores();
    for (let j = 0; j < base.length; j++) if (!Object.is(now[j], base[j])) moved[(j / 3) | 0] = 1;
  }
  const ids = [];
  for (let i = 0; i < moved.length; i++) if (moved[i]) ids.push(i);
  return Uint32Array.from(ids);
}

/** Los campos del puente, leídos una vez por módulo (`SimCliente.campos`). */
const layouts = new WeakMap();

function layoutOf(SimCliente) {
  let l = layouts.get(SimCliente);
  if (!l) {
    l = buildLayout(SimCliente);
    layouts.set(SimCliente, l);
  }
  return l;
}

function buildLayout(SimCliente) {
  const names = (/** @type {string} */ group) => String(SimCliente.campos(group)).split(',');
  const state = names('estado');
  const rideAt = state.indexOf('ridingAttraction');
  if (rideAt < 0) throw new Error('el estado no trae ridingAttraction');
  const stateKeys = state.slice(0, rideAt);
  const rideKeys = state.slice(rideAt + 1).map((n) => {
    if (!n.startsWith(RIDE_PREFIX)) throw new Error(`campo del paseo inesperado: ${n}`);
    return n.slice(RIDE_PREFIX.length);
  });
  const rideIndex = (/** @type {string} */ k) => {
    const i = rideKeys.indexOf(k);
    if (i < 0) throw new Error(`el paseo no trae ${k}`);
    return rideAt + 1 + i;
  };
  const events = names('eventos');
  const eventIsVehicle = events.map((n) => n.startsWith(VEHICLE_EVENT_PREFIX));
  const eventKeys = events.map((n, i) => (eventIsVehicle[i] ? n.slice(VEHICLE_EVENT_PREFIX.length) : n));
  // Los eventos entran ya reiniciados (el paso empieza con resetStepEvents): solo cuentan los pegajosos
  const fresh = createStepEvents();
  const eventTipos = new Uint8Array(events.length);
  const eventNums = new Float64Array(events.length);
  const sticky = [];
  for (let i = 0; i < events.length; i++) {
    if (STICKY_EVENTS.includes(eventKeys[i])) sticky.push(i);
    const v = eventIsVehicle[i] ? fresh.vehicle[eventKeys[i]] : fresh[eventKeys[i]];
    if (typeof v === 'number') {
      eventTipos[i] = T_NUM;
      eventNums[i] = v;
    } else if (typeof v === 'boolean') {
      eventTipos[i] = T_BOOL;
      eventNums[i] = v ? 1 : 0;
    } else if (v === null) {
      eventTipos[i] = T_NULO;
    } else if (v !== undefined) {
      throw new Error(`evento sin representación: ${events[i]}`);
    }
  }
  if (sticky.length !== STICKY_EVENTS.length) throw new Error('faltan eventos pegajosos');
  const vehicleKeys = names('vehiculo');
  const input = names('entrada');
  const base = createPlayerKinematicState();
  for (const k of ABSENT_AS_DEFAULT) {
    if (!stateKeys.includes(k) || base[k] === undefined) throw new Error(`campo sin valor por defecto: ${k}`);
  }
  return {
    stateKeys,
    /** Por campo, el valor que se aplana si falta (ABSENT_AS_DEFAULT), o undefined. */
    stateDefaults: stateKeys.map((k) => (ABSENT_AS_DEFAULT.includes(k) ? base[k] : undefined)),
    stateReadOnly: stateKeys.map((k) => READ_ONLY_STATE.includes(k)),
    rideAt,
    rideKeys,
    rideLx: rideIndex('lx'),
    rideLz: rideIndex('lz'),
    rideSeated: rideIndex('seated'),
    nState: state.length,
    inputKeys: input,
    eventKeys,
    eventIsVehicle,
    eventTipos,
    eventNums,
    sticky: Int32Array.from(sticky),
    vehicleKeys,
    vehicleWritten: vehicleKeys.map((k) => !READ_ONLY_VEHICLE.includes(k)),
    vaultKeys: names('saltable')
  };
}

/**
 * El paso del jugador con el WASM sobre un mapa. `step` es un campo (no un método) para pasarlo suelto:
 * `resimulateFromServer(…, { paso: sim.step })`.
 */
class WasmSim {
  /**
   * @param {{ SimCliente: any, memory: WebAssembly.Memory }} wasm
   * @param {any} core instancia de SimCliente
   * @param {any} map
   * @param {boolean} shadow
   */
  constructor(wasm, core, map, shadow) {
    this.core = core;
    this.memory = wasm.memory;
    this.map = map;
    this.shadow = shadow;
    this.layout = layoutOf(wasm.SimCliente);
    /** steps: pasos pedidos; fallbacks: pasos que el WASM no dio (o que la sombra no comparó): el puente no los
     * representa, o el simulador falló; failures: fallos del WASM (lo desactivan); mismatches: pasos de la sombra
     * distintos; ms: tiempo en el puente y el WASM. */
    this.stats = { steps: 0, fallbacks: 0, failures: 0, mismatches: 0, ms: 0 };
    /** true tras un fallo del WASM (o tras `free`): los pasos siguientes los da stepPlayer. */
    this.disabled = false;
    this.freed = false;

    // Búferes de entrada, que se reutilizan; las vistas del largo exacto se rehacen solo si cambia el largo
    this.tipos = new Uint8Array(INITIAL_CAPACITY);
    this.nums = new Float64Array(INITIAL_CAPACITY);
    /** @type {string[]} */
    this.texts = [];
    this.nTexts = 0;
    this.viewLen = -1;
    this.tiposView = this.tipos;
    this.numsView = this.nums;
    this.pos = 0;
    this.nVaults = 0;
    this.encodeOk = true;
    this.putVault = (/** @type {any} */ veh) => this.encodeVault(veh);

    // Vistas de la salida sobre la memoria del WASM: valen hasta el siguiente paso o hasta que la memoria crezca
    this.outBuffer = null;
    this.outPtrTipos = -1;
    this.outPtrNums = -1;
    this.outLen = -1;
    this.outTipos = new Uint8Array(0);
    this.outNums = new Float64Array(0);
    this.outText = '';
    this.textStart = new Int32Array(16);
    this.textEnd = new Int32Array(16);
    this.warnedFallback = false;
    this.warnedMismatch = false;

    // Colisionadores: la primera copia sale de Rust y luego solo se mandan los que cambian
    this.last = Float64Array.from(core.colisionadores());
    const n = map.colliders.allColliders.length;
    if (this.last.length !== 3 * n) {
      throw new Error(`colisionadores distintos: Rust ${this.last.length / 3}, JS ${n}`);
    }
    this.syncIds = new Uint32Array(64);
    this.syncData = new Float64Array(192);
    /** Los ids de las celdas cercanas, sin repetir (`collectNear`), y el sello con que se marcó cada uno. */
    this.nearIds = new Int32Array(n);
    this.seen = new Int32Array(n);
    this.seenStamp = 0;
    /** Tramos caídos de los puentes (`map.bridges[bi].broken[k]`, 1 o 0) como se mandaron a Rust, que los empieza
     * enteros. Solo el Valle tiene puentes. */
    this.lastBroken = new Uint8Array((map.bridges?.length ?? 0) * BRIDGE_SECTIONS);

    // Reloj de atracciones (Malecón): Rust mueve sus piezas con el mismo `t` y el mismo mando del levadizo que JS
    this.clockOriginal = null;
    this.clockWrapper = null;
    /** Colisionadores cuyo `enabled`, `minY` o `maxY` mueve el reloj: el reloj de Rust los deja como el de JS, así que
     * tras cada uno no se vuelven a mandar; se anota en `last` lo de JS (`adoptClock`). */
    this.clockIds = new Uint32Array(0);
    /** 1 en los ids de `clockIds`. */
    this.isClock = new Uint8Array(n);
    /** Los del reloj a los que otra cosa les cambió `enabled`: el reloj de Rust del mapa unido lo vuelve a copiar del
     * sector, así que estos sí se reenvían tras cada reloj. Solo crece, y puede tener falsos positivos (un simulador
     * creado a mitad de partida con el mando del levadizo ya cambiado), que solo cuestan reenvíos. Solo vigila
     * `enabled`: el `sincronizar` de Rust también copia `minY` y `maxY` del sector, pero hoy nada ajeno al reloj los
     * cambia en esas piezas. */
    this.clockForeign = new Set();
    /** El último mando del levadizo que se mandó a Rust (`southContext.bascule`). */
    this.basculePhase = '';
    this.basculeSince = NaN;
    this.basculeFrom = NaN;
    if (typeof map.updateSouthClock === 'function') {
      this.clockIds = clockManagedIds(core);
      for (let i = 0; i < this.clockIds.length; i++) this.isClock[this.clockIds[i]] = 1;
      // (la prueba dejó a Rust en otro mando y otro reloj: se vuelve a los de JS)
      this.pushBascule(true);
      const clock = map.southContext?.clock;
      core.reloj(typeof clock === 'number' ? clock : 0);
      // Aquí no se sabe que JS esté en ese reloj: `last` es lo que quedó en Rust y el `syncMap` de abajo manda lo distinto
      this.last = Float64Array.from(core.colisionadores());
      const original = map.updateSouthClock;
      const sim = this;
      this.clockOriginal = original;
      this.clockWrapper = function (/** @type {number} */ sec) {
        // Antes del reloj, lo que JS cambió por otra cosa en sus colisionadores: `adoptClock` lo daría por mandado
        if (!sim.disabled) {
          try {
            sim.pushClockPending();
          } catch (e) {
            sim.fail(e);
          }
        }
        const r = original.call(this, sec);
        if (!sim.disabled) {
          try {
            // El cliente copia el mando del servidor justo antes de mover el reloj (maleconLoader.js)
            sim.pushBascule();
            sim.core.reloj(sec);
            sim.adoptClock();
          } catch (e) {
            sim.fail(e);
          }
        }
        return r;
      };
      map.updateSouthClock = this.clockWrapper;
    }

    // Quien entra a mitad de partida ya tiene puertas, casas, contenedores o puentes cambiados: se igualan antes del
    // primer paso
    this.syncMap(map);

    /**
     * Mismo contrato que stepPlayer(state, input, dt, map, options).
     * @param {any} state @param {any} input @param {number} dt @param {any} map @param {any} [options]
     */
    this.step = (state, input, dt, map, options = {}) => this.runStep(state, input, dt, map, options);
  }

  /**
   * Copia al WASM `enabled`, `minY` y `maxY` de los colisionadores que cambiaron desde la última copia. Una vez por
   * cuadro (no por paso). También el mando del levadizo, si cambió; el reloj va solo: `map.updateSouthClock` ya avisa
   * a Rust, y lo que movió queda anotado sin reenviarlo. Con (x, z) solo mira las celdas a `SYNC_RADIUS` (recorrer los
   * 47.082 del Malecón costaba ~1 ms por llamada); sin ellos, todos. Los tramos caídos de los puentes, siempre todos.
   * @param {any} map
   * @param {number} [x]
   * @param {number} [z]
   */
  syncMap(map, x, z) {
    if (this.disabled || map !== this.map) return;
    if (this.clockWrapper) {
      try {
        this.pushBascule();
      } catch (e) {
        this.fail(e);
        return;
      }
    }
    if (this.lastBroken.length > 0) {
      try {
        this.pushBridges();
      } catch (e) {
        this.fail(e);
        return;
      }
    }
    const n = this.last.length / 3;
    if (map.colliders.allColliders.length !== n) {
      this.fail(new Error(`el mapa pasó de ${n} a ${map.colliders.allColliders.length} colisionadores`));
      return;
    }
    if (Number.isFinite(x) && Number.isFinite(z)) {
      this.sendQueued(this.queueChanged(this.nearIds, this.collectNear(map.colliders, x, z)));
    } else {
      this.sendQueued(this.queueChanged(null, n));
    }
  }

  /**
   * Deja en `nearIds` los colisionadores de las celdas generales a `SYNC_RADIUS` de (x, z): los de `cells` y las cajas
   * finas de `fineBuckets` (shared/spatial.js).
   * @param {any} index map.colliders @param {number} x @param {number} z
   * @returns {number} cuántos son
   */
  collectNear(index, x, z) {
    if (this.seenStamp === 0x7fffffff) {
      this.seen.fill(0);
      this.seenStamp = 0;
    }
    this.seenStamp++;
    const cs = index.cellSize;
    const cx1 = Math.floor((x + SYNC_RADIUS) / cs);
    const cz1 = Math.floor((z + SYNC_RADIUS) / cs);
    let count = 0;
    for (let cz = Math.floor((z - SYNC_RADIUS) / cs); cz <= cz1; cz++) {
      for (let cx = Math.floor((x - SYNC_RADIUS) / cs); cx <= cx1; cx++) {
        const key = encodeSpatialCellKey(cx, cz);
        const list = index.cells.get(key);
        if (list !== undefined) count = this.addUnseen(list, count);
        const fine = index.fineBuckets.get(key);
        if (fine !== undefined) count = this.addUnseen(fine, count);
      }
    }
    return count;
  }

  /** @param {number[]} list @param {number} count @returns {number} cuántos hay en `nearIds` */
  addUnseen(list, count) {
    const seen = this.seen;
    const stamp = this.seenStamp;
    const out = this.nearIds;
    for (let i = 0; i < list.length; i++) {
      const id = list[i];
      if (seen[id] === stamp) continue;
      seen[id] = stamp;
      out[count++] = id;
    }
    return count;
  }

  /**
   * Pone en la cola de envío los colisionadores que no son como `last`, de los `count` primeros de `ids` (null: todos,
   * del 0 a `count`). La comparación va en el mismo ciclo: es lo que se repite en cada cuadro.
   * @param {Int32Array | Uint32Array | null} ids @param {number} count
   * @returns {number} cuántos hay en la cola
   */
  queueChanged(ids, count) {
    const all = this.map.colliders.allColliders;
    const last = this.last;
    let k = 0;
    for (let m = 0; m < count; m++) {
      const i = ids === null ? m : ids[m];
      const c = all[i];
      const enabled = c.enabled === false ? 0 : 1;
      const minY = c.minY;
      const maxY = c.maxY;
      const j = 3 * i;
      if (last[j] === enabled && Object.is(last[j + 1], minY) && Object.is(last[j + 2], maxY)) continue;
      if (this.isClock[i] && last[j] !== enabled) this.clockForeign.add(i);
      if (k === this.syncIds.length) this.growSync();
      this.syncIds[k] = i;
      this.syncData[3 * k] = enabled;
      this.syncData[3 * k + 1] = minY;
      this.syncData[3 * k + 2] = maxY;
      k++;
    }
    return k;
  }

  /** Manda a Rust los `k` de la cola y los anota en `last`; si el WASM falla, lo desactiva. @param {number} k */
  sendQueued(k) {
    if (k === 0) return;
    try {
      this.core.ajustar_colisionadores(this.syncIds.subarray(0, k), this.syncData.subarray(0, 3 * k));
    } catch (e) {
      this.fail(e);
      return;
    }
    const last = this.last;
    for (let m = 0; m < k; m++) {
      const j = 3 * this.syncIds[m];
      last[j] = this.syncData[3 * m];
      last[j + 1] = this.syncData[3 * m + 1];
      last[j + 2] = this.syncData[3 * m + 2];
    }
  }

  /** Como `syncMap`, pero con todos los colisionadores del reloj y solo ellos: va antes de cada reloj. */
  pushClockPending() {
    this.sendQueued(this.queueChanged(this.clockIds, this.clockIds.length));
  }

  /**
   * Manda a Rust los tramos de puente que cayeron o se repusieron desde la última copia (`br.broken`, que mira
   * `evaluateBridgeHeight`; sus colisionadores van con los demás). Son pocos (dos puentes de cuatro tramos en el Valle):
   * se revisan todos, sin `SYNC_RADIUS`. Lanza si Rust no tiene ese tramo.
   */
  pushBridges() {
    const bridges = this.map.bridges;
    const last = this.lastBroken;
    const n = last.length / BRIDGE_SECTIONS;
    for (let bi = 0; bi < n; bi++) {
      const broken = bridges[bi]?.broken;
      for (let k = 0; k < BRIDGE_SECTIONS; k++) {
        const v = broken?.[k] ? 1 : 0;
        const j = bi * BRIDGE_SECTIONS + k;
        if (last[j] === v) continue;
        this.core.puente_roto(bi, k, v === 1);
        last[j] = v;
      }
    }
  }

  /**
   * Manda a Rust el mando del levadizo (`map.southContext.bascule`) si cambió desde el último. Lo que no es número va
   * como NaN: Rust lo trata como `basculeControlState` (`since` no finito y `from` falso son 0). Una fase desconocida
   * lanza.
   * @param {boolean} [force]
   */
  pushBascule(force = false) {
    const b = this.map.southContext?.bascule;
    const phase = String(b?.phase || 'closed');
    const since = typeof b?.since === 'number' ? b.since : NaN;
    const from = typeof b?.from === 'number' ? b.from : NaN;
    if (!force && phase === this.basculePhase && Object.is(since, this.basculeSince) && Object.is(from, this.basculeFrom)) return;
    this.core.levadizo(phase, since, from);
    this.basculePhase = phase;
    this.basculeSince = since;
    this.basculeFrom = from;
  }

  /**
   * Tras un `reloj`: Rust calculó los mismos bits que JS en los colisionadores del reloj, así que basta con anotar en
   * `last` lo que dejó JS. Reenviarlos (2.095 en el Malecón) costaba más del 3 % de los FPS que admite la fase. La
   * excepción son los de `clockForeign`, que `syncMap` vuelve a mandar.
   */
  adoptClock() {
    const all = this.map.colliders.allColliders;
    const ids = this.clockIds;
    const last = this.last;
    for (let m = 0; m < ids.length; m++) {
      const c = all[ids[m]];
      const j = 3 * ids[m];
      last[j] = c.enabled === false ? 0 : 1;
      last[j + 1] = c.minY;
      last[j + 2] = c.maxY;
    }
    // (sin el `if`, el `for…of` crearía un iterador en cada reloj aunque esté vacío)
    if (this.clockForeign.size > 0) for (const i of this.clockForeign) last[3 * i] = NaN;
  }

  /** Suelta el mapa de Rust y devuelve `updateSouthClock` al del mapa. */
  free() {
    if (this.freed) return;
    this.freed = true;
    this.disabled = true;
    if (this.clockWrapper && this.map.updateSouthClock === this.clockWrapper) this.map.updateSouthClock = this.clockOriginal;
    freeCore(this.core);
  }

  growSync() {
    const ids = new Uint32Array(this.syncIds.length * 2);
    ids.set(this.syncIds);
    const data = new Float64Array(this.syncData.length * 2);
    data.set(this.syncData);
    this.syncIds = ids;
    this.syncData = data;
  }

  /** Un fallo del WASM (un pánico, o el mapa que ya no cuadra): se desactiva para el resto de la partida. */
  fail(e) {
    if (this.disabled) return;
    this.disabled = true;
    this.stats.failures++;
    console.warn('[simwasm] el WASM falló; la predicción sigue en JS:', e?.message ?? e);
  }

  runStep(state, input, dt, map, options) {
    this.stats.steps++;
    if (this.disabled) {
      this.stats.fallbacks++;
      return stepPlayer(state, input, dt, map, options);
    }
    if (!state || map !== this.map) {
      this.stats.fallbacks++;
      return stepPlayer(state, input, dt, map, options);
    }
    const t0 = performance.now();
    const eventsOut = options.eventsOut || null;
    if (!this.encode(state, input, options, eventsOut)) {
      this.stats.fallbacks++;
      this.stats.ms += performance.now() - t0;
      return stepPlayer(state, input, dt, map, options);
    }
    if (this.shadow) return this.shadowStep(state, input, dt, map, options, t0);
    if (!this.callWasm(dt)) {
      this.stats.ms += performance.now() - t0;
      return stepPlayer(state, input, dt, map, options);
    }
    const ev = eventsOut || createStepEvents();
    this.readOutput();
    this.writeState(state);
    this.writeEvents(ev);
    if (options.vehicle) this.writeVehicle(options.vehicle);
    this.stats.ms += performance.now() - t0;
    return ev;
  }

  /** Sombra: el estado real lo da stepPlayer; el WASM corre sobre la copia ya aplanada y se comparan. */
  shadowStep(state, input, dt, map, options, t0) {
    let ms = performance.now() - t0;
    const ev = stepPlayer(state, input, dt, map, options);
    const t1 = performance.now();
    if (this.callWasm(dt)) {
      this.readOutput();
      const field = this.firstDifference(state, ev, options.vehicle);
      if (field) {
        this.stats.mismatches++;
        if (!this.warnedMismatch) {
          this.warnedMismatch = true;
          console.warn(`[simwasm] sombra: el WASM difiere de stepPlayer en el campo ${field} (paso ${this.stats.steps})`);
        }
      }
    }
    ms += performance.now() - t1;
    this.stats.ms += ms;
    return ev;
  }

  /**
   * Da el paso en el WASM con el registro ya aplanado. Si no sale, cuenta como `fallback`; un pánico (una trampa del
   * WASM) además lo desactiva.
   * @param {number} dt
   * @returns {boolean} si hay salida
   */
  callWasm(dt) {
    this.texts.length = this.nTexts;
    try {
      this.core.paso(this.tiposView, this.numsView, this.texts.join(SEP), dt);
      return true;
    } catch (e) {
      this.stats.fallbacks++;
      if (e instanceof WebAssembly.RuntimeError) {
        this.fail(e);
      } else {
        if (!this.warnedFallback) {
          this.warnedFallback = true;
          console.warn('[simwasm] un paso va por JS:', e?.message ?? e);
        }
      }
      return false;
    }
  }

  // ---------- Aplanar la entrada ----------

  /** Escribe un valor de JS en el campo `i`. @returns {boolean} false si no se puede representar */
  put(i, v) {
    switch (typeof v) {
      case 'number':
        this.tipos[i] = T_NUM;
        this.nums[i] = v;
        return true;
      case 'boolean':
        this.tipos[i] = T_BOOL;
        this.nums[i] = v ? 1 : 0;
        return true;
      case 'string':
        if (v.indexOf(SEP) >= 0) return false;
        this.tipos[i] = T_TEXTO;
        this.nums[i] = this.nTexts;
        this.texts[this.nTexts++] = v;
        return true;
      case 'undefined':
        this.tipos[i] = T_AUSENTE;
        this.nums[i] = 0;
        return true;
      default:
        this.tipos[i] = v === null ? T_NULO : T_OBJETO;
        this.nums[i] = 0;
        return true;
    }
  }

  /** Asegura `need` campos en los búferes de entrada (crece pocas veces: con muchos vehículos que saltar). */
  reserve(need) {
    if (need <= this.tipos.length) return;
    let cap = this.tipos.length;
    while (cap < need) cap *= 2;
    this.tipos = new Uint8Array(cap);
    this.nums = new Float64Array(cap);
    this.viewLen = -1;
  }

  /**
   * `[estado | entrada | eventos | reloading, hayVehiculo | vehículo? | nSaltables | saltables…]` (cliente.rs).
   * @returns {boolean} false si algo no se puede representar
   */
  encode(state, input, options, eventsOut) {
    const L = this.layout;
    const vehicle = options.vehicle;
    const vaults = options.vaultVehicles || null;
    let nVaultsMax = 0;
    if (vaults) {
      if (Array.isArray(vaults)) nVaultsMax = vaults.length;
      else if (typeof vaults.forEach === 'function' && typeof vaults.size === 'number') nVaultsMax = vaults.size;
      else return false;
    }
    const nVehicle = vehicle ? L.vehicleKeys.length : 0;
    this.reserve(L.nState + L.inputKeys.length + L.eventKeys.length + 3 + nVehicle + nVaultsMax * L.vaultKeys.length);
    this.nTexts = 0;
    let ok = true;
    let p = 0;
    // Estado, con el paseo aplanado detrás de `ridingAttraction`
    const keys = L.stateKeys;
    const defaults = L.stateDefaults;
    for (let i = 0; i < keys.length; i++) {
      const v = state[keys[i]];
      ok = this.put(p++, v === undefined ? defaults[i] : v) && ok; // (null no: vehicleId null es T_NULO)
    }
    const ride = state.ridingAttraction;
    ok = this.put(p++, ride) && ok;
    for (let i = 0; i < L.rideKeys.length; i++) ok = this.put(p++, ride == null ? undefined : ride[L.rideKeys[i]]) && ok;
    // Entrada
    for (let i = 0; i < L.inputKeys.length; i++) ok = this.put(p++, input == null ? undefined : input[L.inputKeys[i]]) && ok;
    // Eventos: reiniciados, salvo los pegajosos del objeto que se reutiliza
    this.tipos.set(L.eventTipos, p);
    this.nums.set(L.eventNums, p);
    if (eventsOut) {
      for (let s = 0; s < L.sticky.length; s++) {
        const i = L.sticky[s];
        ok = this.put(p + i, eventsOut[L.eventKeys[i]]) && ok;
      }
    }
    p += L.eventKeys.length;
    this.put(p++, Boolean(options.reloading));
    this.put(p++, Boolean(vehicle));
    if (vehicle) for (let i = 0; i < L.vehicleKeys.length; i++) ok = this.put(p++, vehicle[L.vehicleKeys[i]]) && ok;
    // Vehículos que se pueden saltar (findVaultableVehicle se salta los vacíos)
    const countAt = p++;
    this.pos = p;
    this.nVaults = 0;
    this.encodeOk = true;
    if (Array.isArray(vaults)) for (let i = 0; i < vaults.length; i++) this.encodeVault(vaults[i]);
    else if (vaults) vaults.forEach(this.putVault);
    ok = ok && this.encodeOk;
    this.put(countAt, this.nVaults);
    const len = this.pos;
    if (len !== this.viewLen) {
      this.viewLen = len;
      this.tiposView = this.tipos.subarray(0, len);
      this.numsView = this.nums.subarray(0, len);
    }
    return ok;
  }

  /** Un vehículo del mundo con lo que lee findVaultableVehicle. */
  encodeVault(veh) {
    if (!veh) return;
    const keys = this.layout.vaultKeys;
    for (let i = 0; i < keys.length; i++) this.encodeOk = this.put(this.pos++, veh[keys[i]]) && this.encodeOk;
    this.nVaults++;
  }

  // ---------- Leer la salida ----------

  /** Rehace las vistas de la salida si cambió el puntero, el largo o el `buffer` de la memoria, e indexa los textos. */
  readOutput() {
    const core = this.core;
    const len = core.salida_largo();
    const pt = core.salida_ptr_tipos();
    const pn = core.salida_ptr_nums();
    const buffer = this.memory.buffer;
    if (buffer !== this.outBuffer || pt !== this.outPtrTipos || pn !== this.outPtrNums || len !== this.outLen) {
      this.outBuffer = buffer;
      this.outPtrTipos = pt;
      this.outPtrNums = pn;
      this.outLen = len;
      this.outTipos = new Uint8Array(buffer, pt, len);
      this.outNums = new Float64Array(buffer, pn, len);
    }
    const s = core.salida_textos();
    this.outText = s;
    let k = 0;
    let start = 0;
    for (;;) {
      if (k === this.textStart.length) this.growTexts();
      const j = s.indexOf(SEP, start);
      this.textStart[k] = start;
      this.textEnd[k] = j < 0 ? s.length : j;
      k++;
      if (j < 0) break;
      start = j + 1;
    }
  }

  growTexts() {
    const a = new Int32Array(this.textStart.length * 2);
    a.set(this.textStart);
    const b = new Int32Array(this.textEnd.length * 2);
    b.set(this.textEnd);
    this.textStart = a;
    this.textEnd = b;
  }

  /** ¿El texto `k` de la salida es `s`? Sin crear cadenas. */
  textIs(k, s) {
    const a = this.textStart[k];
    return typeof s === 'string' && s.length === this.textEnd[k] - a && this.outText.startsWith(s, a);
  }

  /** El valor del campo `i` de la salida; un texto igual al actual devuelve el actual (sin crear otra cadena). */
  value(i, current) {
    switch (this.outTipos[i]) {
      case T_NUM:
        return this.outNums[i];
      case T_BOOL:
        return this.outNums[i] !== 0;
      case T_NULO:
        return null;
      case T_TEXTO: {
        const k = this.outNums[i];
        return this.textIs(k, current) ? current : this.outText.slice(this.textStart[k], this.textEnd[k]);
      }
      default:
        return current;
    }
  }

  /** ¿El campo `i` de la salida es `js`? `T_AUSENTE` es `undefined`. */
  same(i, js) {
    switch (this.outTipos[i]) {
      case T_NUM:
        return typeof js === 'number' && Object.is(js, this.outNums[i]);
      case T_BOOL:
        return js === (this.outNums[i] !== 0);
      case T_NULO:
        return js === null;
      case T_TEXTO:
        return this.textIs(this.outNums[i], js);
      case T_AUSENTE:
        return js === undefined;
      default:
        return typeof js === 'object' && js !== null;
    }
  }

  /** El estado: sus campos y, de la rueda, `lx`, `lz` y `seated` sobre el mismo objeto. `T_AUSENTE` no se toca. */
  writeState(state) {
    const L = this.layout;
    const t = this.outTipos;
    const keys = L.stateKeys;
    for (let i = 0; i < keys.length; i++) {
      if (t[i] === T_AUSENTE) continue;
      const k = keys[i];
      state[k] = this.value(i, state[k]);
    }
    if (t[L.rideAt] === T_OBJETO) {
      const ride = state.ridingAttraction;
      ride.lx = this.outNums[L.rideLx];
      ride.lz = this.outNums[L.rideLz];
      ride.seated = this.outNums[L.rideSeated] !== 0;
    }
  }

  /** Los eventos, como los deja resetStepEvents y luego el paso. */
  writeEvents(ev) {
    const L = this.layout;
    const base = L.nState;
    if (!ev.vehicle) ev.vehicle = createVehicleEvents();
    for (let i = 0; i < L.eventKeys.length; i++) {
      const j = base + i;
      if (this.outTipos[j] === T_AUSENTE) continue;
      const target = L.eventIsVehicle[i] ? ev.vehicle : ev;
      const k = L.eventKeys[i];
      target[k] = this.value(j, target[k]);
    }
  }

  /** El vehículo que se conduce, sin lo que el paso solo lee (`id`, `destroyedAt`, `burnt`). */
  writeVehicle(veh) {
    const L = this.layout;
    const base = L.nState + L.eventKeys.length;
    if (this.outLen < base + L.vehicleKeys.length) return;
    for (let i = 0; i < L.vehicleKeys.length; i++) {
      const j = base + i;
      if (!L.vehicleWritten[i] || this.outTipos[j] === T_AUSENTE) continue;
      const k = L.vehicleKeys[i];
      veh[k] = this.value(j, veh[k]);
    }
  }

  /**
   * Sombra: el primer campo en que la salida del WASM no es lo que dejó stepPlayer (lo que `step` escribiría de vuelta).
   * @returns {string | null}
   */
  firstDifference(state, ev, vehicle) {
    const L = this.layout;
    const keys = L.stateKeys;
    for (let i = 0; i < keys.length; i++) {
      if (L.stateReadOnly[i]) continue;
      // Ausente es su valor por defecto (ABSENT_AS_DEFAULT): stepPlayer puede dejarlo sin escribir
      const v = state[keys[i]];
      if (!this.same(i, v === undefined ? L.stateDefaults[i] : v)) return keys[i];
    }
    const ride = state.ridingAttraction;
    if (this.outTipos[L.rideAt] === T_OBJETO) {
      if (ride == null || typeof ride !== 'object') return 'ridingAttraction';
      for (let i = 0; i < L.rideKeys.length; i++) {
        if (!this.same(L.rideAt + 1 + i, ride[L.rideKeys[i]])) return RIDE_PREFIX + L.rideKeys[i];
      }
    }
    const base = L.nState;
    for (let i = 0; i < L.eventKeys.length; i++) {
      const target = L.eventIsVehicle[i] ? ev.vehicle : ev;
      if (!this.same(base + i, target?.[L.eventKeys[i]])) return (L.eventIsVehicle[i] ? 'eventos.vehicle.' : 'eventos.') + L.eventKeys[i];
    }
    if (vehicle) {
      const vb = base + L.eventKeys.length;
      for (let i = 0; i < L.vehicleKeys.length; i++) {
        if (L.vehicleWritten[i] && !this.same(vb + i, vehicle[L.vehicleKeys[i]])) return 'vehiculo.' + L.vehicleKeys[i];
      }
    }
    return null;
  }
}
