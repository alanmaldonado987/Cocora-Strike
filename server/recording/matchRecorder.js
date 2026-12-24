// server/recording/matchRecorder.js
// Grabador de partidas (fase 0 de la migración a Rust). Guarda todo lo que cambia la sala desde que arranca el servidor:
// cada entrada (mensajes de los jugadores y entradas/salidas) con la hora a la que se aplicó y, tras cada tick, su hora y
// un resumen del estado. tools/replay/replayMatch.mjs lo vuelve a ejecutar y compara tick a tick.
//
// Formato: NDJSON comprimido con gzip, un registro por línea.
//   { k: 'h', v: 4, seed, nextSeed, nextMapId, ... }   cabecera
//   { k: 'i', t, ms, ev, id, d }                        entrada aplicada después del tick t (0 = antes del primero)
//   { k: 't', t, ms, tt, nav, em, dg }                  tick t: hora de la sala, hora del tick, malla de bots lista, si le
//                                                       toca mandar instantánea (runScheduledTicks), resumen
// Un fallo de disco nunca detiene la partida: se avisa una vez (onError) y se deja de grabar.

import { mkdirSync, createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { createGzip } from 'node:zlib';

/** Versión del archivo. Sube cuando cambia lo que guarda o resume cada tick (stateDigest.js): una versión no se compara con otra. */
export const RECORDING_VERSION = 4;
/** Cada cuánto se vacía el gzip al disco (si el servidor se cae, se pierde como mucho esto). */
const FLUSH_MS = 5000;

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export class MatchRecorder {
  /** @param {{ dir: string, onError?: (err: Error) => void }} opts */
  constructor({ dir, onError = () => {} }) {
    this.dir = dir;
    this.onError = onError;
    this.path = null;
    this.ticks = 0;
    this.failed = false;
    this.gzip = null;
    this.file = null;
    this.flushTimer = null;
  }

  /** Abre el archivo y escribe la cabecera. Un error aquí se avisa por onError (no se lanza). */
  begin(header) {
    try {
      mkdirSync(this.dir, { recursive: true });
      const map = String(header.nextMapId || 'mapa').replace(/[^\w-]/g, '');
      this.path = join(this.dir, `${stamp()}_${map}.cocorarec.gz`);
      this.file = createWriteStream(this.path);
      this.gzip = createGzip();
      this.file.on('error', (err) => this.fail(err));
      this.gzip.on('error', (err) => this.fail(err));
      this.gzip.pipe(this.file);
      this.flushTimer = setInterval(() => this.gzip?.flush(), FLUSH_MS);
      this.flushTimer.unref?.();
      this.write({ k: 'h', v: RECORDING_VERSION, ...header });
    } catch (err) {
      this.fail(err);
    }
  }

  fail(err) {
    if (this.failed) return;
    this.failed = true;
    clearInterval(this.flushTimer);
    try {
      this.gzip?.destroy();
      this.file?.destroy();
    } catch {
      // ya cerrado
    }
    this.onError(err);
  }

  write(record) {
    if (this.failed || !this.gzip) return;
    this.gzip.write(`${JSON.stringify(record)}\n`);
  }

  /** Entrada aplicada a la sala (después del último tick grabado). */
  input(ev, playerId, data, ms) {
    this.write({ k: 'i', t: this.ticks, ms, ev, id: playerId ?? null, d: data ?? null });
  }

  /** Fin de un tick. */
  tick(ms, tickTime, navReady, emits, digest) {
    this.ticks++;
    this.write({ k: 't', t: this.ticks, ms, tt: tickTime ?? null, nav: Boolean(navReady), em: Boolean(emits), dg: digest });
  }

  /** Cierra el archivo. @returns {Promise<string|null>} su ruta (null si falló) */
  close() {
    clearInterval(this.flushTimer);
    if (this.failed || !this.gzip) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.file.on('finish', () => resolve(this.failed ? null : this.path));
      this.file.on('close', () => resolve(this.failed ? null : this.path));
      this.gzip.end();
    });
  }
}
