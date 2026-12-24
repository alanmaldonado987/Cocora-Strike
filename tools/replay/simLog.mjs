// tools/replay/simLog.mjs
// La bitácora de SimCliente: cada llamada que recibe el WASM en una partida repetida, con la salida de cada paso. Va por una
// tubería a un programa de Rust nativo (rust/cocora-sim/src/bin/repetir_bitacora.rs) que la repite y compara bit a bit. La
// usa replayWithRust.mjs con --nativo. El formato está en rust/cocora-sim/src/bitacora.rs.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapHash } from './mapHash.mjs';

const MANIFEST = fileURLToPath(new URL('../../rust/Cargo.toml', import.meta.url));

/** Con qué empieza cada registro (`MAPA`, `COLISIONADORES`… de bitacora.rs). */
const MAP = 1;
const COLLIDERS = 2;
const CLOCK = 3;
const BASCULE = 4;
const BRIDGE = 5;
const STEP = 6;
const END = 7;

/** Lo que se espera a que termine solo un proceso que ya no lee (ms): si iba a decir por qué falló, alcanza. */
const EXIT_GRACE_MS = 3000;
/**
 * Lo que se espera sin que el proceso lea ni termine (ms). Da para que cargo compile o espere a otro cargo. Hace falta: en
 * Windows, un proceso que cierra su entrada y sigue vivo no da ningún error al escribirle.
 */
const STALL_MS = 5 * 60_000;
/** Lo último de la salida de errores del proceso que se guarda (caracteres). */
const STDERR_TAIL = 2000;

// ---------- Registros ----------

const encoder = new TextEncoder();

// (los arreglos tipados van en el orden de bytes del equipo, que en todos los que corren esto es little-endian)
const bytesOf = (view) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
const u8 = (n) => Uint8Array.of(n);
const u32 = (n) => bytesOf(Uint32Array.of(n));
const f64 = (...values) => bytesOf(Float64Array.from(values));

/** @param {string} s */
function text(s) {
  const utf8 = encoder.encode(s);
  return Buffer.concat([u32(utf8.length), utf8]);
}

/** Un registro del puente (`Registro` de puente.rs). `concat` copia: las vistas pueden ser de búferes que se reutilizan. */
const bridgeRecord = (tipos, nums, textos) => Buffer.concat([u32(tipos.length), tipos, u32(nums.length), bytesOf(nums), text(textos)]);

/**
 * SimCliente que anota cada llamada en `write` y la pasa al original.
 * @param {any} SimCliente
 * @param {(record: Uint8Array) => void} write recibe un registro entero en cada llamada; no debe lanzar
 * @returns {any}
 */
export function loggedSimCliente(SimCliente, write) {
  return class extends SimCliente {
    constructor(mapId, seed) {
      super(mapId, seed);
      write(Buffer.concat([u8(MAP), text(mapId), f64(seed), text(mapHash(mapId, seed))]));
    }

    ajustar_colisionadores(ids, data) {
      super.ajustar_colisionadores(ids, data);
      write(Buffer.concat([u8(COLLIDERS), u32(ids.length), bytesOf(ids), bytesOf(data)]));
    }

    reloj(sec) {
      super.reloj(sec);
      write(Buffer.concat([u8(CLOCK), f64(sec)]));
    }

    levadizo(phase, since, from) {
      super.levadizo(phase, since, from);
      write(Buffer.concat([u8(BASCULE), text(phase), f64(since, from)]));
    }

    puente_roto(bridge, section, broken) {
      super.puente_roto(bridge, section, broken);
      write(Buffer.concat([u8(BRIDGE), u32(bridge), u32(section), u8(broken ? 1 : 0)]));
    }

    paso(tipos, nums, textos, dt) {
      const request = Buffer.concat([u8(STEP), f64(dt), bridgeRecord(tipos, nums, textos)]);
      try {
        super.paso(tipos, nums, textos, dt);
      } catch (err) {
        // El nativo también tiene que rechazarlo
        write(Buffer.concat([request, u8(0)]));
        throw err;
      }
      write(Buffer.concat([request, u8(1), bridgeRecord(this.salida_tipos(), this.salida_nums(), this.salida_textos())]));
    }
  };
}

// ---------- El proceso nativo ----------

/** Ruta de cargo: en el PATH o donde lo deja rustup (una consola abierta antes de instalarlo no lo tiene en el PATH). */
export function findCargo() {
  const name = process.platform === 'win32' ? 'cargo.exe' : 'cargo';
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  dirs.push(path.join(process.env.CARGO_HOME || path.join(homedir(), '.cargo'), 'bin'));
  return dirs.map((dir) => path.join(dir, name)).find((file) => existsSync(file)) ?? null;
}

/** El programa que repite la bitácora. La primera vez cargo lo compila, y mientras tanto la tubería espera. */
function nativeCommand() {
  return {
    command: findCargo() ?? 'cargo',
    args: ['run', '--release', '--locked', '--quiet', '--manifest-path', MANIFEST, '-p', 'cocora-sim', '--bin', 'repetir_bitacora']
  };
}

/**
 * @typedef {{ steps: number | null, maps: number | null, error: string | null }} NativeResult lo que repitió Rust nativo;
 *   con `error` no null, no quedó probado
 */

/** Rust nativo repitiendo la bitácora que se le escribe. Nada de lo que le pase al proceso lanza: sale en `finish`. */
export class NativeReplay {
  /** @param {{ command: string, args: string[], stallMs?: number }} [program] */
  constructor({ command, args, stallMs = STALL_MS } = nativeCommand()) {
    this.stallMs = stallMs;
    this.isStalled = false;
    /** true cuando ya no recibe: terminó, no arrancó o cerró la tubería. */
    this.isOver = false;
    this.stepsWritten = 0;
    this.startError = null;
    this.pipeError = null;
    this.stdout = '';
    this.stderr = '';
    /** Despierta a `drained`. */
    this.wake = null;
    this.child = null;
    this.write = this.write.bind(this);
    /** Cómo terminó; null si no arrancó. @type {Promise<{ code: number | null, signal: string | null } | null>} */
    this.closed = new Promise((resolve) => this.start(command, args, resolve));
  }

  start(command, args, onClosed) {
    let graceTimer = null;
    const close = (exit) => {
      clearTimeout(graceTimer);
      this.stop();
      onClosed(exit);
    };
    try {
      this.child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (err) {
      this.startError = err;
      close(null);
      return;
    }
    const { child } = this;
    child.on('error', (err) => {
      if (child.pid !== undefined) return; // (arrancó: lo que le pase sale en `close`)
      this.startError = err;
      close(null);
    });
    child.on('close', (code, signal) => close({ code, signal }));
    child.stdout.setEncoding('utf8').on('data', (s) => { this.stdout += s; });
    child.stderr.setEncoding('utf8').on('data', (s) => { this.stderr = (this.stderr + s).slice(-STDERR_TAIL); });
    child.stdin.on('drain', () => this.wake?.());
    child.stdin.on('error', (err) => {
      this.pipeError ??= err;
      this.stop();
      graceTimer ??= setTimeout(() => this.kill(), EXIT_GRACE_MS).unref();
    });
  }

  /** Lo mata con sus hijos: en Windows, cargo no es el programa sino quien lo corre, y matarlo solo a él no basta. */
  kill() {
    const { child } = this;
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill('SIGKILL');
  }

  /** Espera a `progress`; si tarda más de `stallMs`, mata el proceso, y eso también termina la espera. */
  async waitFor(progress) {
    const timer = setTimeout(() => {
      this.isStalled = true;
      this.kill();
    }, this.stallMs);
    try {
      return await progress;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Ya no se le escribe más. */
  stop() {
    this.isOver = true;
    this.wake?.();
  }

  /** @param {Uint8Array} record un registro entero */
  write(record) {
    if (record[0] === STEP) this.stepsWritten++;
    if (!this.isOver) this.child.stdin.write(record);
  }

  /** Espera a que la tubería tenga sitio: sin esto, una partida larga (cientos de MB) se quedaría en la memoria de Node. */
  async drained() {
    while (!this.isOver && this.child.stdin.writableNeedDrain) await this.waitFor(new Promise((resolve) => { this.wake = resolve; }));
  }

  /**
   * Cierra la bitácora y espera el resultado.
   * @returns {Promise<NativeResult>}
   */
  async finish() {
    if (!this.isOver) {
      this.write(Buffer.concat([u8(END), bytesOf(BigUint64Array.of(BigInt(this.stepsWritten)))]));
      this.child.stdin.end();
    }
    const exit = await this.waitFor(this.closed);
    const failed = (error) => ({ steps: null, maps: null, error });
    if (!exit) return failed(`no arrancó: ${this.startError.message}`);
    if (this.isStalled) return failed(`se detuvo tras ${this.stallMs / 1000} s sin leer la tubería ni terminar`);
    if (exit.code !== 0) return failed(this.describeExit(exit));
    if (this.pipeError) return failed(`cerró la tubería antes de tiempo (${this.pipeError.code})`);
    const summary = parseSummary(this.stdout);
    if (!summary) return failed(`no dio la cuenta de pasos: ${JSON.stringify(this.stdout.slice(0, 200))}`);
    const { mapas: maps, pasos: steps } = summary;
    return { steps, maps, error: steps === this.stepsWritten ? null : `repitió ${steps} pasos de ${this.stepsWritten}` };
  }

  describeExit({ code, signal }) {
    // (la última línea de cargo solo repite el código)
    const reason = this.stderr.split('\n').map((line) => line.trim())
      .filter((line) => line && !line.startsWith("error: process didn't exit successfully")).join(' ');
    const closedPipe = this.pipeError ? `cerró la tubería (${this.pipeError.code}) y ` : '';
    return `${closedPipe}terminó con ${signal ? `la señal ${signal}` : `código ${code}`}${reason && `: ${reason}`}`;
  }

  /** Lo mata si sigue vivo y espera a que se vaya. */
  async abort() {
    this.stop();
    this.kill();
    await this.closed;
  }
}

/** `{"mapas":N,"pasos":N}`, o null si no es eso. @returns {{ mapas: number, pasos: number } | null} */
function parseSummary(stdout) {
  try {
    const summary = JSON.parse(stdout);
    return Number.isInteger(summary?.mapas) && Number.isInteger(summary?.pasos) ? summary : null;
  } catch {
    return null;
  }
}
