// Presupuesto del banco de sonidos (client/assets/sounds/manifest.json): lo que se descarga y lo que ocupa en memoria
// decodificado. Las grabaciones nuevas (Sonniss, CREDITOS.md) no pueden alargar la carga ni subir la memoria sin que
// esta prueba lo note: si se pasa, recortar tomas, bajar la frecuencia (LOW/MID_RATE_SAMPLE) o diferirlas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from '../tools/sound/dsp.mjs';
import { LOW_RATE_SAMPLE, MID_RATE_SAMPLE, DEFERRED_SAMPLE } from '../client/js/audio/sampleBank.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOUNDS = path.join(ROOT, 'client', 'assets', 'sounds');
const manifest = JSON.parse(fs.readFileSync(path.join(SOUNDS, 'manifest.json'), 'utf8'));

/** Descarga total de las muestras del manifiesto (MB). Antes de Sonniss: 17.2 MB de carpeta entera. */
export const SOUND_DISK_BUDGET_MB = 21;
/** Memoria decodificada (float32 por canal, a 48 kHz o a la frecuencia baja/media) de lo que se carga al arrancar. */
export const SOUND_STARTUP_MEMORY_MB = 80;

/** Duración (s) y canales de un archivo: FLAC y WAV por su cabecera; el resto, sin medir. */
function durationOf(buf, file) {
  if (/\.flac$/i.test(file)) {
    // STREAMINFO: frecuencia (20 bits), canales (3), bits (5), muestras totales (36)
    const si = 8;
    const rate = (buf[si + 10] << 12) | (buf[si + 11] << 4) | (buf[si + 12] >> 4);
    const ch = ((buf[si + 12] >> 1) & 7) + 1;
    const total = ((buf[si + 13] & 15) * 2 ** 32) + buf.readUInt32BE(si + 14);
    return { sec: total / rate, ch };
  }
  if (/\.wav$/i.test(file)) {
    const { channels, rate } = D.decodeWav(buf);
    return { sec: channels[0].length / rate, ch: channels.length };
  }
  return null;
}

test('banco de sonidos dentro del presupuesto de descarga y de memoria', () => {
  let bytes = 0;
  let startupMem = 0;
  let deferredMem = 0;
  for (const [name, files] of Object.entries(manifest.samples)) {
    const rate = LOW_RATE_SAMPLE.test(name) ? 24000 : MID_RATE_SAMPLE.test(name) ? 32000 : 48000;
    for (const f of files) {
      const buf = fs.readFileSync(path.join(SOUNDS, f));
      bytes += buf.length;
      const d = durationOf(buf, f);
      if (!d) continue;
      const mem = d.sec * rate * 4 * d.ch;
      if (DEFERRED_SAMPLE.test(name)) deferredMem += mem;
      else startupMem += mem;
    }
  }
  const mb = (x) => x / 1048576;
  assert.ok(mb(bytes) <= SOUND_DISK_BUDGET_MB, `descarga ${mb(bytes).toFixed(2)} MB > ${SOUND_DISK_BUDGET_MB} MB`);
  assert.ok(mb(startupMem) <= SOUND_STARTUP_MEMORY_MB, `memoria al arrancar ${mb(startupMem).toFixed(1)} MB > ${SOUND_STARTUP_MEMORY_MB} MB`);
  console.log(`# sonidos: ${mb(bytes).toFixed(2)} MB descarga, ${mb(startupMem).toFixed(1)} MB al arrancar + ${mb(deferredMem).toFixed(1)} MB diferidos`);
});
