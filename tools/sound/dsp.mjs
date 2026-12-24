// tools/sound/dsp.mjs
// Procesado de audio sin dependencias (no hay ffmpeg en la máquina): lectura/escritura WAV por canal, remuestreo con
// filtro antialias (sinc enventanado con Kaiser, polifásico), biquads RBJ, sonoridad BS.1770 (LUFS momentáneo),
// pico verdadero (sobremuestreo x4), energía por bandas, detección de disparos, desrecorte y convolución por FFT.
// Lo usan tools/build_weapon_sounds.mjs y sus pruebas (test/weaponSoundDsp.test.js). Todo es puro y determinista.

/** Generador pseudoaleatorio con semilla (mulberry32): mismas salidas en cada compilación. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const dbToGain = (db) => 10 ** (db / 20);
export const gainToDb = (g) => 20 * Math.log10(Math.max(g, 1e-12));

// ==================== WAV ====================

/**
 * WAV PCM 16/24/32 bits o coma flotante -> { channels: Float32Array[], rate, bits }. Los canales quedan SEPARADOS:
 * las tomas estéreo de la biblioteca son pares de micrófonos espaciados y promediarlos produce filtro peine.
 * @param {Buffer} b
 */
export function decodeWav(b) {
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('no es WAV');
  let off = 12;
  let fmt = null;
  let data = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      fmt = {
        format: b.readUInt16LE(off + 8),
        channels: b.readUInt16LE(off + 10),
        rate: b.readUInt32LE(off + 12),
        bits: b.readUInt16LE(off + 22),
        subFormat: size >= 26 ? b.readUInt16LE(off + 32) : 0
      };
    }
    if (id === 'data') data = b.subarray(off + 8, Math.min(b.length, off + 8 + size));
    off += 8 + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV sin fmt o data');
  const bytes = fmt.bits / 8;
  const frames = Math.floor(data.length / (bytes * fmt.channels));
  const isFloat = (fmt.format === 0xfffe ? fmt.subFormat : fmt.format) === 3;
  const channels = Array.from({ length: fmt.channels }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < fmt.channels; c++) {
      const p = (i * fmt.channels + c) * bytes;
      let v;
      if (isFloat && fmt.bits === 32) v = data.readFloatLE(p);
      else if (fmt.bits === 16) v = data.readInt16LE(p) / 32768;
      else if (fmt.bits === 24) v = data.readIntLE(p, 3) / 8388608;
      else if (fmt.bits === 32) v = data.readInt32LE(p) / 2147483648;
      else throw new Error(`${fmt.bits} bits no soportado`);
      channels[c][i] = v;
    }
  }
  return { channels, rate: fmt.rate, bits: fmt.bits };
}

/**
 * Canales -> WAV PCM 16 bits con dither TPDF (semilla fija). Recorta a [-1, 1).
 * @param {Float32Array[]} channels
 * @param {number} rate
 */
export function encodeWav16(channels, rate, seed = 7) {
  const nc = channels.length;
  const n = channels[0].length;
  const data = Buffer.alloc(n * nc * 2);
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      const d = (r() - r()) / 32768; // TPDF de 1 LSB pico
      const v = Math.round((channels[c][i] + d) * 32768);
      data.writeInt16LE(Math.max(-32768, Math.min(32767, v)), (i * nc + c) * 2);
    }
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(nc, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * nc * 2, 28);
  h.writeUInt16LE(nc * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

// ==================== REMUESTREO ====================

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/** Función de Bessel modificada I0 (serie), para la ventana de Kaiser. */
function besselI0(x) {
  let sum = 1;
  let term = 1;
  const q = (x * x) / 4;
  for (let k = 1; k < 60; k++) {
    term *= q / (k * k);
    sum += term;
    if (term < sum * 1e-17) break;
  }
  return sum;
}

/**
 * Remuestreo racional con filtro antialias: sinc enventanado (Kaiser) en tabla polifásica. Al bajar de frecuencia el
 * corte queda en rolloff x la nueva Nyquist, así nada por encima de ella se pliega (sin el "siseo" del diezmado a pelo).
 * @param {Float32Array} x
 * @param {number} fromRate
 * @param {number} toRate
 * @param {{ zeroCrossings?: number, rolloff?: number, beta?: number }} [opts]
 */
export function resample(x, fromRate, toRate, { zeroCrossings = 32, rolloff = 0.92, beta = 10 } = {}) {
  if (fromRate === toRate) return Float32Array.from(x);
  const g = gcd(fromRate, toRate);
  const L = toRate / g;
  const M = fromRate / g;
  const fc = 0.5 * Math.min(1, toRate / fromRate) * rolloff; // corte en ciclos por muestra de entrada
  const half = Math.ceil(zeroCrossings / (2 * fc));
  const width = 2 * half;
  const i0b = besselI0(beta);
  const table = new Float64Array(L * width);
  for (let p = 0; p < L; p++) {
    let sum = 0;
    for (let j = 0; j < width; j++) {
      const tau = p / L + half - 1 - j; // distancia (en muestras de entrada) del instante de salida a la muestra
      const r = tau / half;
      let w = 0;
      if (Math.abs(r) < 1) {
        const arg = 2 * fc * tau;
        const sinc = arg === 0 ? 1 : Math.sin(Math.PI * arg) / (Math.PI * arg);
        w = 2 * fc * sinc * (besselI0(beta * Math.sqrt(1 - r * r)) / i0b);
      }
      table[p * width + j] = w;
      sum += w;
    }
    for (let j = 0; j < width; j++) table[p * width + j] /= sum; // ganancia en continua exacta
  }
  const n = Math.floor((x.length * L) / M);
  const y = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const num = k * M;
    const q = Math.floor(num / L);
    const p = num - q * L;
    const base = q - half + 1;
    const t = p * width;
    let acc = 0;
    const j0 = Math.max(0, -base);
    const j1 = Math.min(width, x.length - base);
    for (let j = j0; j < j1; j++) acc += x[base + j] * table[t + j];
    y[k] = acc;
  }
  return y;
}

// ==================== FILTROS ====================

/**
 * Coeficientes biquad (Audio EQ Cookbook de R. Bristow-Johnson), normalizados por a0.
 * @param {'lowpass'|'highpass'|'lowshelf'|'highshelf'|'peaking'|'bandpass'} type
 */
export function biquadCoeffs(type, freq, rate, q = Math.SQRT1_2, gainDb = 0) {
  const w = (2 * Math.PI * freq) / rate;
  const cw = Math.cos(w);
  const sw = Math.sin(w);
  const alpha = sw / (2 * q);
  const A = 10 ** (gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'lowpass':
      b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
      break;
    case 'highpass':
      b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
      break;
    case 'bandpass':
      b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
      break;
    case 'peaking':
      b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A;
      break;
    case 'lowshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cw + s); b1 = 2 * A * (A - 1 - (A + 1) * cw); b2 = A * (A + 1 - (A - 1) * cw - s);
      a0 = A + 1 + (A - 1) * cw + s; a1 = -2 * (A - 1 + (A + 1) * cw); a2 = A + 1 + (A - 1) * cw - s;
      break;
    }
    case 'highshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cw + s); b1 = -2 * A * (A - 1 + (A + 1) * cw); b2 = A * (A + 1 + (A - 1) * cw - s);
      a0 = A + 1 - (A - 1) * cw + s; a1 = 2 * (A - 1 - (A + 1) * cw); a2 = A + 1 - (A - 1) * cw - s;
      break;
    }
    default:
      throw new Error(`biquad ${type} desconocido`);
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** Aplica un biquad (forma directa I en doble precisión). Devuelve un arreglo nuevo. */
export function biquad(x, rate, type, freq, q = Math.SQRT1_2, gainDb = 0) {
  const { b0, b1, b2, a1, a2 } = biquadCoeffs(type, freq, rate, q, gainDb);
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}

/** Paso alto de 4.º orden (dos biquads Butterworth en cascada). */
export const highpass4 = (x, rate, f) => biquad(biquad(x, rate, 'highpass', f), rate, 'highpass', f);
/** Paso bajo de 4.º orden. */
export const lowpass4 = (x, rate, f) => biquad(biquad(x, rate, 'lowpass', f), rate, 'lowpass', f);

/** Quita la continua (media) y aplica un paso alto de 4.º orden: fuera el DC y el retumbo subsónico del micrófono. */
export function removeDcAndRumble(x, rate, hpHz = 28) {
  let mean = 0;
  for (let i = 0; i < x.length; i++) mean += x[i];
  mean /= x.length || 1;
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] - mean;
  return highpass4(y, rate, hpHz);
}

// ==================== MEDIDAS ====================

export function peakAbs(x) {
  let m = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > m) m = a;
  }
  return m;
}

/** Pico verdadero (dBTP): máximo absoluto tras sobremuestrear x4 con el filtro antialias. */
export function truePeakDb(x, rate) {
  return gainToDb(peakAbs(resample(x, rate, rate * 4, { zeroCrossings: 16, rolloff: 0.98, beta: 8 })));
}

/** Filtro de ponderación K de BS.1770 (estante agudo +4 dB y paso alto RLB), para cualquier frecuencia de muestreo. */
export function kWeight(x, rate) {
  return biquad(biquad(x, rate, 'highshelf', 1500, Math.SQRT1_2, 4), rate, 'highpass', 38, 0.5);
}

/**
 * Sonoridad de un clip corto: LUFS momentáneo máximo (ventanas de 400 ms cada 10 ms) e integrado sin compuerta sobre
 * el clip. Para disparos se usa el momentáneo máximo (la norma de los efectos cortos).
 * @param {Float32Array[]|Float32Array} input canal(es); los canales se suman con peso 1 como en BS.1770
 */
export function loudness(input, rate) {
  const chans = Array.isArray(input) ? input : [input];
  const k = chans.map((c) => kWeight(c, rate));
  const n = k[0].length;
  const sq = new Float64Array(n);
  for (const c of k) for (let i = 0; i < n; i++) sq[i] += c[i] * c[i];
  const win = Math.round(0.4 * rate);
  const hop = Math.round(0.01 * rate);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + sq[i];
  let maxMs = 0;
  for (let s = 0; s < Math.max(1, n - win + 1); s += hop) {
    const e = Math.min(n, s + win);
    const ms = (prefix[e] - prefix[s]) / win; // ventana completa de 400 ms aunque el clip sea más corto
    if (ms > maxMs) maxMs = ms;
  }
  const lufs = (ms) => -0.691 + 10 * Math.log10(Math.max(ms, 1e-20));
  return { momentaryMax: lufs(maxMs), integrated: lufs(prefix[n] / Math.max(1, n)) };
}

/** Bandas de análisis (Hz) usadas en el informe: grave, cuerpo, medios "de papel", chasquido, aire. */
export const ANALYSIS_BANDS = Object.freeze([
  [25, 150],
  [150, 500],
  [500, 2000],
  [2000, 6000],
  [6000, 0]
]);

/** Fracción de la energía de cada banda (filtros de 4.º orden en cascada). */
export function bandShares(x, rate, bands = ANALYSIS_BANDS) {
  const energies = bands.map(([lo, hi]) => {
    let y = x;
    if (lo) y = highpass4(y, rate, lo);
    if (hi && hi < rate / 2) y = lowpass4(y, rate, hi);
    let e = 0;
    for (let i = 0; i < y.length; i++) e += y[i] * y[i];
    return e;
  });
  const total = energies.reduce((a, b) => a + b, 0) || 1;
  return energies.map((e) => e / total);
}

/** Medida completa de un clip para el informe y las pruebas. */
export function measure(input, rate) {
  const chans = Array.isArray(input) ? input : [input];
  const { momentaryMax, integrated } = loudness(chans, rate);
  const tp = Math.max(...chans.map((c) => truePeakDb(c, rate)));
  const mono = chans[0];
  return {
    lufs: momentaryMax,
    integrated,
    truePeak: tp,
    plr: tp - momentaryMax, // relación pico/sonoridad: el "factor de cresta" que no hay que aplastar
    bands: bandShares(mono, rate),
    duration: mono.length / rate
  };
}

/** Correlación de Pearson entre dos señales (mismo largo). */
export function correlation(a, b) {
  const n = Math.min(a.length, b.length);
  let sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { sa += a[i]; sb += b[i]; }
  const ma = sa / n, mb = sb / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    num += x * y; da += x * x; db += y * y;
  }
  return num / Math.sqrt(da * db || 1);
}

/** Tramos recortados: muestras seguidas a menos de 0,2 dB del pico del canal (el disco viene limitado a 0 dBFS). */
export function clippedRuns(x, minRun = 3) {
  const top = peakAbs(x) * 0.977;
  const runs = [];
  let start = -1;
  for (let i = 0; i <= x.length; i++) {
    const hit = i < x.length && Math.abs(x[i]) >= top;
    if (hit && start < 0) start = i;
    else if (!hit && start >= 0) {
      if (i - start >= minRun) runs.push([start, i]);
      start = -1;
    }
  }
  return runs;
}

/**
 * Elección de canal de un par espaciado: NUNCA se promedian (peine y ataque doble). Gana el canal con menos tramos
 * recortados y, a igualdad, el de más cuerpo + chasquido (150-500 Hz y 2-6 kHz) frente a los medios "de papel".
 * @param {Float32Array[]} channels segmentos alineados (uno por canal)
 * @returns {{ index: number, scores: number[] }}
 */
export function pickChannel(channels, rate) {
  const scores = channels.map((c) => {
    const clipped = clippedRuns(c).reduce((s, [a, b]) => s + (b - a), 0) / rate; // segundos recortados
    const [, body, mid, crack] = bandShares(c, rate);
    return body + crack - 0.5 * mid - clipped * 400; // 1 ms recortado ~ -0,4
  });
  let index = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[index]) index = i;
  return { index, scores };
}

// ==================== EDICIÓN ====================

/**
 * Restaura los tramos planos de un recorte con una curva de Hermite cúbica entre sus bordes (pendientes de las muestras
 * vecinas), limitada a 1,6x el nivel del recorte. Quita la distorsión del "techo plano" sin inventar picos enormes.
 */
export function declip(x, minRun = 3) {
  const y = Float32Array.from(x);
  const top = peakAbs(x) * 0.977;
  for (const [a, b] of clippedRuns(x, minRun)) {
    const i0 = a - 1;
    const i1 = b;
    if (i0 < 1 || i1 >= x.length - 1) continue;
    const p0 = x[i0], p1 = x[i1];
    const len = i1 - i0;
    const m0 = (x[i0] - x[i0 - 1]) * len;
    const m1 = (x[i1 + 1] - x[i1]) * len;
    const sign = Math.sign(x[a]) || 1;
    for (let i = a; i < b; i++) {
      const t = (i - i0) / len;
      const t2 = t * t, t3 = t2 * t;
      let v = (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1;
      // la curva solo puede salir del recorte hacia afuera (nunca por debajo del techo) y como mucho 1,6x
      v = sign * Math.min(top * 1.6, Math.max(top, sign * v));
      y[i] = v;
    }
  }
  return y;
}

/** Fundidos de entrada y salida (coseno elevado) en segundos, sobre una copia. */
export function fade(x, rate, fadeIn = 0.001, fadeOut = 0.2) {
  const y = Float32Array.from(x);
  const a = Math.min(y.length, Math.round(fadeIn * rate));
  const b = Math.min(y.length, Math.round(fadeOut * rate));
  for (let i = 0; i < a; i++) y[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / a);
  for (let i = 0; i < b; i++) y[y.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / b);
  return y;
}

export function scale(x, g) {
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * g;
  return y;
}

/** Suma b sobre a (desde offset muestras), alargando si hace falta. */
export function mixInto(a, b, gain = 1, offset = 0) {
  const n = Math.max(a.length, offset + b.length);
  const y = new Float32Array(n);
  y.set(a);
  for (let i = 0; i < b.length; i++) y[offset + i] += b[i] * gain;
  return y;
}

/**
 * Ataques de disparo en una toma larga: la envolvente (4 ms) cruza 35 % del máximo tras un tramo tranquilo. Devuelve
 * los índices de inicio (retrocedidos hasta el 5 %), ordenados por tiempo, con su pico de envolvente.
 */
export function findOnsets(x, rate, minGap = 0.25, maxBack = Infinity) {
  const win = Math.max(1, Math.round(0.004 * rate));
  const env = new Float32Array(x.length);
  let acc = 0;
  for (let i = 0; i < x.length; i++) {
    acc += Math.abs(x[i]) - (i >= win ? Math.abs(x[i - win]) : 0);
    env[i] = acc / win;
  }
  const top = peakAbs(env);
  const out = [];
  const quiet = Math.round(minGap * rate);
  for (let i = 0; i < env.length; i++) {
    if (env[i] > top * 0.35) {
      let j = i;
      // maxBack (s): en ráfagas la cola del tiro anterior no baja del 5 %; se corta el retroceso para no caer en él
      const stop = Number.isFinite(maxBack) ? Math.max(0, i - Math.round(maxBack * rate)) : 0;
      while (j > stop && env[j] > top * 0.05) j--;
      let pk = 0;
      for (let k = i; k < Math.min(env.length, i + Math.round(0.02 * rate)); k++) pk = Math.max(pk, env[k]);
      out.push({ index: j, peak: pk });
      i += quiet;
    }
  }
  return out;
}

/**
 * Nivel de la envolvente (dB relativos al pico, ventanas de 10 ms) en el instante t: sirve para medir la caída de la cola.
 */
export function envelopeDb(x, rate, t, win = 0.01) {
  const a = Math.round(t * rate);
  const b = Math.min(x.length, a + Math.round(win * rate));
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  const rms = Math.sqrt(s / Math.max(1, b - a));
  return gainToDb(rms / (peakAbs(x) || 1));
}

// ==================== CONVOLUCIÓN ====================

function fftInPlace(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < h; j++) {
        const a = i + j, b = a + h;
        const vr = re[b] * cr - im[b] * ci;
        const vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr; im[b] = im[a] - vi;
        re[a] += vr; im[a] += vi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/** Convolución lineal por FFT (largo a + b - 1). */
export function convolve(a, b) {
  const len = a.length + b.length - 1;
  let n = 1;
  while (n < len) n <<= 1;
  const ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
  ar.set(a);
  br.set(b);
  fftInPlace(ar, ai);
  fftInPlace(br, bi);
  for (let i = 0; i < n; i++) {
    const r = ar[i] * br[i] - ai[i] * bi[i];
    ai[i] = ar[i] * bi[i] + ai[i] * br[i];
    ar[i] = r;
  }
  fftInPlace(ar, ai, true);
  return Float32Array.from(ar.subarray(0, len));
}

/** Espectro de potencia (ventana de Hann) de un tramo: { freqs, power } hasta Nyquist. Para pruebas y análisis. */
export function powerSpectrum(x, rate, size = 8192) {
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let i = 0; i < size && i < x.length; i++) re[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)));
  fftInPlace(re, im);
  const power = new Float64Array(size / 2);
  for (let k = 0; k < size / 2; k++) power[k] = re[k] * re[k] + im[k] * im[k];
  return { power, binHz: rate / size };
}

// ==================== FLAC ====================
// Codificador FLAC propio (sin dependencias): 16 bits, bloques de 4096, predictores FIXED de orden 0-4 y residuo
// Rice con particiones; sin MD5 (cero = desconocido, lo admite la norma). Los navegadores ya decodifican FLAC (el banco
// trae .flac desde antes). El decodificador cubre lo que escribe este codificador (pruebas y herramientas).

const CRC8 = new Uint8Array(256);
const CRC16 = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  CRC8[i] = c;
  let d = i << 8;
  for (let k = 0; k < 8; k++) d = d & 0x8000 ? ((d << 1) ^ 0x8005) & 0xffff : (d << 1) & 0xffff;
  CRC16[i] = d;
}
const crc8 = (bytes, a, b) => { let c = 0; for (let i = a; i < b; i++) c = CRC8[c ^ bytes[i]]; return c; };
const crc16 = (bytes, a, b) => { let c = 0; for (let i = a; i < b; i++) c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ bytes[i]]; return c; };

class BitWriter {
  constructor(size = 1 << 16) { this.buf = new Uint8Array(size); this.pos = 0; this.acc = 0; this.n = 0; }
  _grow() { const b = new Uint8Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
  write(value, bits) {
    // bits <= 32; value sin signo
    for (let i = bits - 1; i >= 0; i--) {
      this.acc = (this.acc << 1) | (Math.floor(value / 2 ** i) & 1);
      if (++this.n === 8) {
        if (this.pos >= this.buf.length) this._grow();
        this.buf[this.pos++] = this.acc;
        this.acc = 0;
        this.n = 0;
      }
    }
  }
  writeSigned(v, bits) { this.write(v < 0 ? v + 2 ** bits : v, bits); }
  unary(q) { // q ceros y un uno
    while (q >= 24) { this.write(0, 24); q -= 24; }
    this.write(1, q + 1);
  }
  align() { if (this.n) this.write(0, 8 - this.n); }
  bytes() { return this.buf.subarray(0, this.pos); }
}

const zigzag = (v) => (v >= 0 ? 2 * v : -2 * v - 1);
const FIXED = [
  (x, i) => x[i],
  (x, i) => x[i] - x[i - 1],
  (x, i) => x[i] - 2 * x[i - 1] + x[i - 2],
  (x, i) => x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3],
  (x, i) => x[i] - 4 * x[i - 1] + 6 * x[i - 2] - 4 * x[i - 3] + x[i - 4]
];

/** Mejor parámetro Rice (y sus bits) para un tramo de valores ya plegados. */
function bestRice(u, a, b) {
  let sum = 0;
  for (let i = a; i < b; i++) sum += u[i];
  const n = b - a;
  const mean = n ? sum / n : 0;
  let k0 = mean > 1 ? Math.floor(Math.log2(mean)) : 0;
  let best = { k: 0, bits: Infinity };
  for (let k = Math.max(0, k0 - 1); k <= Math.min(30, k0 + 1); k++) {
    let bits = n * (k + 1);
    for (let i = a; i < b; i++) bits += Math.floor(u[i] / 2 ** k);
    if (bits < best.bits) best = { k, bits };
  }
  return best;
}

/** Plan de residuo (orden de partición y parámetros) de menor tamaño. */
function planResidual(u, blockSize, order) {
  let best = null;
  for (let p = 0; p <= 8; p++) {
    if (blockSize % (1 << p) || (blockSize >> p) <= order) break;
    const part = blockSize >> p;
    const ks = [];
    let bits = 0;
    for (let j = 0; j < 1 << p; j++) {
      const a = j === 0 ? 0 : j * part - order;
      const b = (j + 1) * part - order;
      const r = bestRice(u, a, b);
      ks.push(r.k);
      bits += r.bits;
    }
    const method = ks.some((k) => k >= 15) ? 1 : 0;
    bits += 6 + ks.length * (method ? 5 : 4);
    if (!best || bits < best.bits) best = { p, ks, bits, method };
  }
  return best;
}

function writeSubframe(w, x, blockSize) {
  let constant = true;
  for (let i = 1; i < blockSize; i++) if (x[i] !== x[0]) { constant = false; break; }
  if (constant) {
    w.write(0, 8); // CONSTANT
    w.writeSigned(x[0], 16);
    return;
  }
  let best = null;
  for (let order = 0; order <= 4 && order < blockSize; order++) {
    const u = new Float64Array(blockSize - order);
    for (let i = order; i < blockSize; i++) u[i - order] = zigzag(FIXED[order](x, i));
    const plan = planResidual(u, blockSize, order);
    if (!plan) continue;
    const bits = order * 16 + plan.bits;
    if (!best || bits < best.bits) best = { order, u, plan, bits };
  }
  if (!best || best.bits >= blockSize * 16) {
    w.write(0b00000010, 8); // VERBATIM
    for (let i = 0; i < blockSize; i++) w.writeSigned(x[i], 16);
    return;
  }
  const { order, u, plan } = best;
  w.write((0b001000 | order) << 1, 8); // FIXED de orden `order`, sin bits desperdiciados
  for (let i = 0; i < order; i++) w.writeSigned(x[i], 16);
  w.write(plan.method, 2);
  w.write(plan.p, 4);
  const part = blockSize >> plan.p;
  for (let j = 0; j < 1 << plan.p; j++) {
    const k = plan.ks[j];
    w.write(k, plan.method ? 5 : 4);
    const a = j === 0 ? 0 : j * part - order;
    const b = (j + 1) * part - order;
    for (let i = a; i < b; i++) {
      w.unary(Math.floor(u[i] / 2 ** k));
      if (k) w.write(u[i] % 2 ** k, k);
    }
  }
}

function writeUtf8Number(w, v) {
  if (v < 0x80) return w.write(v, 8);
  const bytes = [];
  let n = v;
  let len = v < 0x800 ? 2 : v < 0x10000 ? 3 : v < 0x200000 ? 4 : 5;
  for (let i = 1; i < len; i++) { bytes.unshift(0x80 | (n & 0x3f)); n >>>= 6; }
  bytes.unshift(((0xff00 >> len) & 0xff) | n);
  for (const b of bytes) w.write(b, 8);
}

/**
 * Canales en coma flotante -> FLAC 16 bits (cuantización redondeada; con `ditherSeed`, dither TPDF de 1 LSB).
 * @param {Float32Array[]} channels
 */
export function encodeFlac16(channels, rate, { blockSize = 4096, ditherSeed = 0 } = {}) {
  const nc = channels.length;
  const n = channels[0].length;
  const r = ditherSeed ? rng(ditherSeed) : null;
  const ints = channels.map((c) => {
    const y = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const d = r ? r() - r() : 0;
      y[i] = Math.max(-32768, Math.min(32767, Math.round(c[i] * 32768 + d)));
    }
    return y;
  });
  const w = new BitWriter(Math.max(1 << 16, n * nc * 2));
  w.write(0x664c6143, 32); // "fLaC"
  w.write(1, 1); // último bloque de metadatos
  w.write(0, 7); // STREAMINFO
  w.write(34, 24);
  w.write(blockSize, 16);
  w.write(blockSize, 16);
  w.write(0, 24);
  w.write(0, 24);
  w.write(rate, 20);
  w.write(nc - 1, 3);
  w.write(15, 5);
  w.write(Math.floor(n / 2 ** 32), 4);
  w.write(n % 2 ** 32, 32);
  for (let i = 0; i < 4; i++) w.write(0, 32); // MD5 desconocido
  const rateCode = { 8000: 4, 16000: 5, 22050: 6, 24000: 7, 32000: 8, 44100: 9, 48000: 10, 96000: 11 }[rate] ?? 0;
  for (let f = 0, start = 0; start < n; f++, start += blockSize) {
    const bs = Math.min(blockSize, n - start);
    const frameStart = w.pos;
    w.write(0xfff8, 16); // sincronía + tamaño de bloque fijo
    w.write(0b0111, 4); // tamaño de bloque: 16 bits al final de la cabecera
    w.write(rateCode, 4);
    w.write(nc - 1, 4); // canales independientes
    w.write(0b100, 3); // 16 bits
    w.write(0, 1);
    writeUtf8Number(w, f);
    w.write(bs - 1, 16);
    w.write(crc8(w.buf, frameStart, w.pos), 8);
    for (const x of ints) writeSubframe(w, x.subarray(start, start + bs), bs);
    w.align();
    w.write(crc16(w.buf, frameStart, w.pos), 16);
  }
  return Buffer.from(w.bytes());
}

class BitReader {
  constructor(b, pos = 0) { this.b = b; this.pos = pos; this.bit = 0; }
  read(bits) {
    let v = 0;
    for (let i = 0; i < bits; i++) {
      v = v * 2 + ((this.b[this.pos] >> (7 - this.bit)) & 1);
      if (++this.bit === 8) { this.bit = 0; this.pos++; }
    }
    return v;
  }
  readSigned(bits) { const v = this.read(bits); return v >= 2 ** (bits - 1) ? v - 2 ** bits : v; }
  unary() { let q = 0; while (this.read(1) === 0) q++; return q; }
  align() { if (this.bit) { this.bit = 0; this.pos++; } }
}

/** FLAC (lo que escribe encodeFlac16: CONSTANT, VERBATIM, FIXED; comprueba los CRC) -> { channels, rate, bits }. */
export function decodeFlac(b) {
  if (b.toString('ascii', 0, 4) !== 'fLaC') throw new Error('no es FLAC');
  let pos = 4, info = null;
  for (let last = false; !last;) {
    last = (b[pos] & 0x80) !== 0;
    const type = b[pos] & 0x7f;
    const len = b.readUIntBE(pos + 1, 3);
    if (type === 0) {
      const r = new BitReader(b, pos + 4);
      r.read(16); r.read(16); r.read(24); r.read(24);
      info = { rate: r.read(20), nc: r.read(3) + 1, bits: r.read(5) + 1, total: r.read(36) };
    }
    pos += 4 + len;
  }
  if (!info || info.bits !== 16) throw new Error('FLAC sin STREAMINFO de 16 bits');
  const channels = Array.from({ length: info.nc }, () => new Float32Array(info.total));
  let out = 0;
  while (out < info.total && pos < b.length) {
    const r = new BitReader(b, pos);
    if (r.read(15) !== 0x7ffc) throw new Error('sincronía FLAC perdida');
    r.read(1);
    const bsCode = r.read(4);
    r.read(4); // frecuencia (la de STREAMINFO)
    const chanCode = r.read(4);
    r.read(4);
    // número de trama en UTF-8
    let first = r.read(8), extra = 0;
    while (first & (0x80 >> extra)) extra++;
    for (let i = 1; i < extra; i++) r.read(8);
    let bs;
    if (bsCode === 0b0110) bs = r.read(8) + 1;
    else if (bsCode === 0b0111) bs = r.read(16) + 1;
    else if (bsCode >= 8) bs = 256 << (bsCode - 8);
    else if (bsCode === 1) bs = 192;
    else bs = 576 << (bsCode - 2);
    if (crc8(b, pos, r.pos) !== r.read(8)) throw new Error('CRC-8 de cabecera FLAC');
    if (chanCode + 1 !== info.nc) throw new Error('canales FLAC no soportados');
    for (let c = 0; c < info.nc; c++) {
      r.read(1);
      const type = r.read(6);
      if (r.read(1)) throw new Error('bits desperdiciados no soportados');
      const x = new Int32Array(bs);
      if (type === 0) x.fill(r.readSigned(16));
      else if (type === 1) for (let i = 0; i < bs; i++) x[i] = r.readSigned(16);
      else if ((type & 0b111000) === 0b001000) {
        const order = type & 7;
        for (let i = 0; i < order; i++) x[i] = r.readSigned(16);
        const method = r.read(2);
        const p = r.read(4);
        const part = bs >> p;
        let i = order;
        for (let j = 0; j < 1 << p; j++) {
          const k = r.read(method ? 5 : 4);
          const cnt = j === 0 ? part - order : part;
          if (k === (method ? 31 : 15)) {
            const nb = r.read(5);
            for (let t = 0; t < cnt; t++) x[i++] = nb ? r.readSigned(nb) : 0;
            continue;
          }
          for (let t = 0; t < cnt; t++) {
            const u = r.unary() * 2 ** k + (k ? r.read(k) : 0);
            x[i++] = u % 2 ? -(u + 1) / 2 : u / 2;
          }
        }
        for (let t = order; t < bs; t++) {
          const e = x[t];
          x[t] = order === 0 ? e : order === 1 ? e + x[t - 1] : order === 2 ? e + 2 * x[t - 1] - x[t - 2]
            : order === 3 ? e + 3 * x[t - 1] - 3 * x[t - 2] + x[t - 3] : e + 4 * x[t - 1] - 6 * x[t - 2] + 4 * x[t - 3] - x[t - 4];
        }
      } else throw new Error(`subtrama FLAC ${type} no soportada`);
      for (let i = 0; i < bs; i++) channels[c][out + i] = x[i] / 32768;
    }
    r.align();
    if (crc16(b, pos, r.pos) !== r.read(16)) throw new Error('CRC-16 de trama FLAC');
    pos = r.pos;
    out += bs;
  }
  return { channels, rate: info.rate, bits: 16 };
}

/** WAV o FLAC según la firma. */
export function decodeAudioFile(b) {
  return b.toString('ascii', 0, 4) === 'fLaC' ? decodeFlac(b) : decodeWav(b);
}
