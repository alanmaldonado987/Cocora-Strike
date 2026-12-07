// test/weaponSoundDsp.test.js
// Procesado de los disparos (tools/sound/dsp.mjs): remuestreo sin aliasing, elección de un solo canal del par
// espaciado (nunca el promedio), sonoridad BS.1770, pico verdadero, desrecorte y fundidos.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resample, loudness, truePeakDb, pickChannel, declip, clippedRuns, powerSpectrum, removeDcAndRumble, peakAbs,
  encodeWav16, decodeWav, convolve, gainToDb, biquad, bandShares, rng
} from '../tools/sound/dsp.mjs';

const sine = (f, rate, secs, amp = 0.5, phase = 0) =>
  Float32Array.from({ length: Math.round(rate * secs) }, (_, i) => amp * Math.sin(2 * Math.PI * f * (i / rate) + phase));

const rms = (x, a = 0, b = x.length) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
};

test('remuestreo 96 -> 48 kHz: un barrido hasta 46 kHz no se pliega por debajo de Nyquist (sin siseo)', () => {
  const from = 96000, to = 48000, secs = 2, f0 = 20, f1 = 46000;
  const n = from * secs;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / from;
    x[i] = 0.5 * Math.sin(2 * Math.PI * (f0 * t + ((f1 - f0) * t * t) / (2 * secs)));
  }
  const y = resample(x, from, to);
  assert.equal(y.length, n / 2);
  // Instante en que el barrido pasa por f: t = (f - f0) * secs / (f1 - f0)
  const at = (f) => Math.round(((f - f0) * secs) / (f1 - f0) * to);
  const pass = rms(y, at(1000), at(18000));
  const stop = rms(y, at(26000), at(45500)); // todo lo que entra aquí está por encima de 24 kHz: debe desaparecer
  assert.ok(Math.abs(gainToDb(pass / (0.5 / Math.SQRT2))) < 0.2, `banda pasante intacta (${gainToDb(pass / (0.5 / Math.SQRT2)).toFixed(2)} dB)`);
  assert.ok(gainToDb(stop / pass) < -70, `aliasing ${gainToDb(stop / pass).toFixed(1)} dB`);
});

test('remuestreo: el diezmado sin filtro de antes sí pliega el barrido (prueba que detecta el defecto)', () => {
  const from = 96000, secs = 1;
  const x = sine(30000, from, secs);
  const naive = Float32Array.from({ length: x.length / 2 }, (_, i) => x[i * 2]); // quedarse 1 de cada 2
  const good = resample(x, from, 48000);
  assert.ok(gainToDb(rms(naive) / rms(x)) > -1, 'el diezmado deja pasar 30 kHz como 18 kHz');
  assert.ok(gainToDb(rms(good, 2000, good.length - 2000) / rms(x)) < -80, '30 kHz desaparece con el antialias');
});

test('remuestreo 44,1 -> 48 kHz y 32 -> 48 kHz conserva frecuencia y nivel, sin imágenes', () => {
  for (const from of [44100, 32000]) {
    const x = sine(10000, from, 0.5);
    const y = resample(x, from, 48000);
    assert.equal(y.length, Math.floor((x.length * 48000) / from));
    const { power, binHz } = powerSpectrum(y.subarray(4000), 48000, 16384);
    let k = 0;
    for (let i = 1; i < power.length; i++) if (power[i] > power[k]) k = i;
    assert.ok(Math.abs(k * binHz - 10000) < 2 * binHz, `pico en ${k * binHz} Hz`);
    const image = Math.round((from - 10000) / binHz); // imagen espejo (22 kHz desde 32 kHz)
    if (image < power.length) assert.ok(10 * Math.log10(power[image] / power[k]) < -70, 'sin imagen espejo');
    assert.ok(Math.abs(gainToDb(rms(y, 2000, y.length - 2000) / rms(x, 2000, x.length - 2000))) < 0.1);
  }
});

test('elección de canal: se queda con UNO del par espaciado (el limpio), nunca con el promedio', () => {
  const rate = 48000;
  const r = rng(3);
  // Disparo sintético: chasquido + cuerpo; el canal 1 es el mismo 1,5 ms tarde y además recortado
  const shot = Float32Array.from({ length: rate / 4 }, (_, i) => {
    const t = i / rate;
    return Math.exp(-t * 40) * (0.6 * Math.sin(2 * Math.PI * 250 * t) + 0.4 * (r() * 2 - 1));
  });
  const late = new Float32Array(shot.length);
  late.set(shot.subarray(0, shot.length - 72), 72);
  const clipped = late.map((v) => Math.max(-0.3, Math.min(0.3, v)));
  const { index } = pickChannel([shot, clipped], rate);
  assert.equal(index, 0, 'gana el canal sin recortes');
  // El promedio de los dos (lo que hacía la herramienta vieja) pierde cuerpo por el peine
  const avg = shot.map((v, i) => (v + late[i]) / 2);
  const bodyShare = (x) => bandShares(x, rate)[1];
  assert.ok(bodyShare(avg) < bodyShare(shot) || gainToDb(rms(avg) / rms(shot)) < -1, 'el promedio pierde energía');
});

test('sonoridad BS.1770: un tono de 1 kHz de pico -20 dBFS mide -23 LUFS y el pico verdadero ve entre muestras', () => {
  const rate = 48000;
  const x = sine(1000, rate, 1, 10 ** (-20 / 20));
  const { momentaryMax } = loudness(x, rate);
  // seno de pico -20 dBFS: RMS -23,01 dB; la ponderación K suma +0,69 dB a 1 kHz y la norma resta 0,691 -> -23,0
  assert.ok(Math.abs(momentaryMax - -23.0) < 0.2, `LUFS ${momentaryMax.toFixed(2)}`);
  // Seno a fs/4 con fase de 45°: las muestras caen en 0,707 del pico real
  const y = sine(12000, rate, 0.2, 0.9, Math.PI / 4);
  assert.ok(gainToDb(peakAbs(y)) < gainToDb(0.9) - 2.5, 'el pico de muestra se queda corto');
  assert.ok(Math.abs(truePeakDb(y, rate) - gainToDb(0.9)) < 0.3, `pico verdadero ${truePeakDb(y, rate).toFixed(2)}`);
});

test('continua y retumbo: se quitan el DC y lo subsónico sin tocar el cuerpo', () => {
  const rate = 48000;
  const body = sine(200, rate, 1, 0.3);
  const x = body.map((v, i) => v - 0.04 + 0.2 * Math.sin((2 * Math.PI * 5 * i) / rate));
  const y = removeDcAndRumble(x, rate, 28);
  const tail = y.subarray(rate / 2);
  assert.ok(Math.abs(tail.reduce((a, b) => a + b, 0) / tail.length) < 1e-3, 'sin continua');
  assert.ok(Math.abs(gainToDb(rms(tail) / rms(body.subarray(rate / 2)))) < 0.5, '200 Hz intactos y 5 Hz fuera');
});

test('desrecorte: reconstruye la cresta de un seno recortado sin pasarse', () => {
  const rate = 48000;
  const x = sine(300, rate, 0.05, 1);
  const clipped = x.map((v) => Math.max(-0.8, Math.min(0.8, v)));
  assert.ok(clippedRuns(clipped).length > 0);
  const fixed = declip(clipped);
  const errClip = rms(clipped.map((v, i) => v - x[i]));
  const errFixed = rms(fixed.map((v, i) => v - x[i]));
  assert.ok(errFixed < errClip * 0.5, `error ${errFixed.toFixed(4)} vs ${errClip.toFixed(4)}`);
  assert.ok(peakAbs(fixed) <= 0.8 * 1.6 + 1e-6);
});

test('WAV 16 bits: ida y vuelta mono y estéreo', () => {
  const a = sine(440, 48000, 0.1, 0.5);
  const b = sine(880, 48000, 0.1, 0.25);
  const wav = encodeWav16([a, b], 48000);
  const { channels, rate } = decodeWav(wav);
  assert.equal(rate, 48000);
  assert.equal(channels.length, 2);
  assert.ok(rms(channels[0].map((v, i) => v - a[i])) < 1e-4);
  assert.ok(rms(channels[1].map((v, i) => v - b[i])) < 1e-4);
});

test('convolución por FFT = convolución directa', () => {
  const r = rng(9);
  const a = Float32Array.from({ length: 300 }, () => r() - 0.5);
  const b = Float32Array.from({ length: 70 }, () => r() - 0.5);
  const y = convolve(a, b);
  assert.equal(y.length, 369);
  for (const n of [0, 50, 200, 368]) {
    let s = 0;
    for (let k = 0; k < b.length; k++) if (n - k >= 0 && n - k < a.length) s += a[n - k] * b[k];
    assert.ok(Math.abs(s - y[n]) < 1e-5);
  }
});

test('biquad paso bajo: -3 dB en la frecuencia de corte', () => {
  const rate = 48000;
  const x = sine(2000, rate, 0.5);
  const y = biquad(x, rate, 'lowpass', 2000);
  assert.ok(Math.abs(gainToDb(rms(y, 4000) / rms(x, 4000)) + 3.01) < 0.1);
});

test('FLAC: ida y vuelta exacta (mono y estéreo, bloque final corto) y bastante más pequeño que WAV', async () => {
  const { encodeFlac16, decodeAudioFile } = await import('../tools/sound/dsp.mjs');
  const r = rng(4);
  const n = 48000 + 1234; // no múltiplo de 4096
  const a = Float32Array.from({ length: n }, (_, i) => 0.6 * Math.sin((2 * Math.PI * 220 * i) / 48000) * Math.exp(-i / 20000) + 0.01 * (r() - 0.5));
  const b = Float32Array.from({ length: n }, (_, i) => (i < 100 ? 0 : 0.3 * Math.sin((2 * Math.PI * 3000 * i) / 48000)));
  const q = (x) => Float32Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))) / 32768);
  for (const chans of [[a], [a, b]]) {
    const flac = encodeFlac16(chans, 48000);
    assert.equal(flac.toString('ascii', 0, 4), 'fLaC');
    const dec = decodeAudioFile(flac);
    assert.equal(dec.rate, 48000);
    assert.equal(dec.channels.length, chans.length);
    chans.forEach((c, k) => {
      const want = q(c);
      assert.equal(dec.channels[k].length, n);
      for (let i = 0; i < n; i++) if (dec.channels[k][i] !== want[i]) assert.fail(`canal ${k} muestra ${i}: ${dec.channels[k][i]} != ${want[i]}`);
    });
    assert.ok(flac.length < 0.75 * encodeWav16(chans, 48000).length, `FLAC ${flac.length} B`);
  }
  // 24 kHz, silencio y saturación también
  const loud = Float32Array.from({ length: 5000 }, (_, i) => (i % 7 < 3 ? 0.99999 : -1));
  const z = new Float32Array(3000);
  for (const [x, rate] of [[loud, 24000], [z, 48000]]) {
    const dec = decodeAudioFile(encodeFlac16([x], rate));
    assert.equal(dec.rate, rate);
    const want = q(x);
    for (let i = 0; i < x.length; i++) assert.equal(dec.channels[0][i], want[i]);
  }
  // decodeAudioFile también lee WAV
  assert.equal(decodeAudioFile(encodeWav16([a], 48000)).channels[0].length, n);
});
