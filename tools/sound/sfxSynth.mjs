// tools/sound/sfxSynth.mjs
// Primitivas de síntesis para los efectos que no son disparos (las usa tools/build_sfx.mjs). Todo a 48 kHz, puro y
// determinista (semillas): onda expansiva de Friedlander con reflexión en el suelo, golpe grave con barrido, modos
// amortiguados (metal, latón, madera), resonadores excitados por una grabación, ráfagas de ruido filtrado, granos
// (escombros, chispas, crepitar), colas difusas con caída por bandas y bucles de motor y de rotor sin costura.

import * as D from './dsp.mjs';

export const RATE = 48000;
const TAU = Math.PI * 2;
const N = (sec) => Math.max(1, Math.round(sec * RATE));

export const silence = (sec) => new Float32Array(N(sec));
export const lp = (x, f, q = Math.SQRT1_2) => D.biquad(x, RATE, 'lowpass', f, q);
export const hp = (x, f, q = Math.SQRT1_2) => D.biquad(x, RATE, 'highpass', f, q);
export const bp = (x, f, q = 1) => D.biquad(x, RATE, 'bandpass', f, q);
export const peq = (x, f, q, db) => D.biquad(x, RATE, 'peaking', f, q, db);
export const shelfLow = (x, f, db) => D.biquad(x, RATE, 'lowshelf', f, Math.SQRT1_2, db);
export const shelfHigh = (x, f, db) => D.biquad(x, RATE, 'highshelf', f, Math.SQRT1_2, db);

/** Suma src sobre dst desde `at` segundos (alarga si hace falta). */
export const mixAt = (dst, src, at = 0, gain = 1) => D.mixInto(dst, src, gain, Math.max(0, Math.round(at * RATE)));

/** Energía RMS de un clip (o de un tramo en segundos). */
export function rms(x, t0 = 0, t1 = Infinity) {
  const a = Math.round(t0 * RATE), b = Math.min(x.length, Math.round(Math.min(t1, x.length / RATE) * RATE));
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
}

/** Escala `x` para que su RMS sea `target` (para mezclar capas con proporciones medidas, no a ojo). */
export function toRms(x, target, t0 = 0, t1 = Infinity) {
  const r = rms(x, t0, t1);
  return r > 0 ? D.scale(x, target / r) : x;
}

export function whiteNoise(sec, seed) {
  const r = D.rng(seed);
  const y = new Float32Array(N(sec));
  for (let i = 0; i < y.length; i++) y[i] = r() * 2 - 1;
  return y;
}

/** Envolvente (copia): ataque lineal, meseta y caída exponencial de constante tau. */
export function envelope(x, attack, tau, hold = 0) {
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE;
    const a = attack > 0 && t < attack ? t / attack : 1;
    const d = t < attack + hold ? 1 : Math.exp(-(t - attack - hold) / tau);
    y[i] = x[i] * a * d;
  }
  return y;
}

/**
 * Onda expansiva de Friedlander p(t) = (1 - t/T)·e^(-b·t/T) (fase positiva de T ms y succión negativa), subida de
 * 0,12 ms, más la reflexión en el suelo (otra onda `groundMs` después, algo más débil y oscura). Es el "crack" seco de
 * una detonación cercana; T crece con la carga.
 */
export function friedlander(tMs, { b = 1.6, groundMs = 1.1, ground = 0.7, sec = 0.12 } = {}) {
  const T = tMs / 1000;
  const y = new Float32Array(N(sec));
  const rise = 0.00012;
  for (let i = 0; i < y.length; i++) {
    const t = i / RATE;
    const p = (1 - t / T) * Math.exp((-b * t) / T);
    y[i] = p * Math.min(1, t / rise) * Math.exp(-t / (T * 9)); // la succión no se queda colgada
  }
  const refl = lp(y, 6000);
  return mixAt(y, refl, groundMs / 1000, ground);
}

/** Golpe grave: seno que baja de f0 a f1 (constante sweepTau) con caída de amplitud ampTau. */
export function thump(f0, f1, sweepTau, ampTau, sec, attack = 0.003) {
  const y = new Float32Array(N(sec));
  let ph = 0;
  for (let i = 0; i < y.length; i++) {
    const t = i / RATE;
    const f = f1 + (f0 - f1) * Math.exp(-t / sweepTau);
    ph += (TAU * f) / RATE;
    y[i] = Math.sin(ph) * Math.min(1, t / attack) * Math.exp(-t / ampTau);
  }
  return y;
}

/**
 * Modos amortiguados: suma de senos e^(-t/decay)·sin(2πft + φ). Sirve para latón, acero, chapa, madera...
 * @param {{ f: number, decay: number, amp: number }[]} modes
 */
export function modal(modes, sec, seed = 1, attack = 0.0002) {
  const r = D.rng(seed);
  const y = new Float32Array(N(sec));
  for (const m of modes) {
    if (m.f >= RATE / 2 - 200) continue;
    const ph = r() * TAU;
    const w = (TAU * m.f) / RATE;
    const k = Math.exp(-1 / (m.decay * RATE));
    let a = m.amp;
    const n = Math.min(y.length, Math.round(m.decay * 9 * RATE));
    for (let i = 0; i < n; i++) {
      y[i] += a * Math.sin(w * i + ph);
      a *= k;
    }
  }
  const na = Math.round(attack * RATE);
  for (let i = 0; i < na && i < y.length; i++) y[i] *= i / na;
  return y;
}

/**
 * Modos de una pieza metálica: parciales inarmónicos alrededor de f0 (razones de una barra libre o de una placa), con
 * caída que acorta en los agudos. inharm ~0 (barra) .. 1 (placa irregular).
 */
export function metalModes(f0, { count = 7, decay = 0.08, spread = 1, seed = 3, ratios = null } = {}) {
  const r = D.rng(seed);
  const base = ratios || [1, 2.76, 5.4, 8.93, 13.34, 18.64, 24.8, 31.9];
  const out = [];
  for (let k = 0; k < Math.min(count, base.length); k++) {
    const ratio = 1 + (base[k] - 1) * spread * (0.96 + r() * 0.08);
    out.push({ f: f0 * ratio, decay: decay / (1 + 0.35 * k), amp: (0.6 + r() * 0.5) / (1 + 0.45 * k) });
  }
  return out;
}

/** Resonadores excitados por x (una grabación o un ruido): banco de pasabandas de Q = π·f·decay. */
export function resonate(x, modes) {
  let y = new Float32Array(x.length);
  for (const m of modes) {
    const q = Math.max(0.5, Math.PI * m.f * m.decay);
    const z = D.biquad(x, RATE, 'bandpass', m.f, q);
    y = D.mixInto(y, z, m.amp);
  }
  return y;
}

/**
 * Ráfaga de ruido filtrado con envolvente: { sec, seed, hp, lp, bp: [f, q], attack, tau, hold }.
 */
export function burst({ sec, seed, hp: h = 0, lp: l = 0, bp: b = null, attack = 0.001, tau = 0.05, hold = 0, pink = false }) {
  let x = whiteNoise(sec, seed);
  if (pink) x = lp(x, 1200, 0.5);
  if (h) x = hp(x, h);
  if (l) x = lp(x, l);
  if (b) x = bp(x, b[0], b[1]);
  return envelope(x, attack, tau, hold);
}

/**
 * Granos: n eventos a lo largo de `sec` con densidad que sigue `shape(t)` (0..1), cada uno generado por grain(i, r)
 * y con ganancia gain(t, r). Para escombros, chispas, perdigones, crepitar de cinta o fuego.
 */
export function scatter(sec, n, seed, { shape = () => 1, grain, gain = () => 1, start = 0 }) {
  const r = D.rng(seed);
  let y = new Float32Array(N(sec));
  // Tiempos por rechazo según la forma de la densidad
  let placed = 0, guard = 0;
  while (placed < n && guard++ < n * 60) {
    const t = start + r() * (sec - start);
    if (r() > shape(t)) continue;
    const g = grain(placed, r);
    y = D.mixInto(y, g, gain(t, r), Math.round(t * RATE));
    placed++;
  }
  return y.length > N(sec) ? y.subarray(0, N(sec)) : y;
}

/** Clic corto (grano): ruido pasabanda de unos ms. */
export function click(f, q, ms, seed) {
  return envelope(bp(whiteNoise(ms / 1000 * 6, seed), f, q), 0.0002, ms / 1000);
}

/**
 * Cola difusa: ruido con caídas distintas por banda (los graves duran más, como en un valle al aire libre), entra
 * con fundido de `fadeIn` s.
 */
export function diffuseTail(sec, { rtLow = 2.5, rtMid = 1.6, rtHigh = 0.7, seed = 9, fadeIn = 0.03, mix = [1, 0.6, 0.25] } = {}) {
  const w = whiteNoise(sec, seed);
  const low = lp(lp(w, 250), 250);
  const mid = bp(w, 900, 0.7);
  const high = hp(hp(w, 2500), 2500);
  const y = new Float32Array(w.length);
  const ks = [rtLow, rtMid, rtHigh].map((rt) => -6.9 / rt);
  for (let i = 0; i < y.length; i++) {
    const t = i / RATE;
    const f = Math.min(1, t / fadeIn);
    y[i] = f * (mix[0] * low[i] * Math.exp(ks[0] * t) + mix[1] * mid[i] * Math.exp(ks[1] * t) + mix[2] * high[i] * Math.exp(ks[2] * t));
  }
  return y;
}

/**
 * Reprende la envolvente de una grabación muy comprimida (las explosiones de biblioteca llegan "aplastadas" un segundo
 * entero al máximo): tras `hold` s se le impone una caída exponencial de constante tau.
 */
export function reshapeDecay(x, hold, tau) {
  const y = Float32Array.from(x);
  const a = Math.round(hold * RATE);
  for (let i = a; i < y.length; i++) y[i] *= Math.exp(-(i - a) / (tau * RATE));
  return y;
}

/** Cambia el tono (y el largo) con el remuestreador antialias: factor < 1 más grave y largo. */
export const pitchShift = (x, factor) => (factor === 1 ? Float32Array.from(x) : D.resample(x, Math.round(RATE * factor), RATE));

/** Copia de un tramo [t0, t1) en segundos, con fundidos cortos para no hacer clic. */
export function slice(x, t0, t1, fadeIn = 0.002, fadeOut = 0.01) {
  const a = Math.max(0, Math.round(t0 * RATE)), b = Math.min(x.length, Math.round(t1 * RATE));
  return D.fade(x.subarray(a, Math.max(a + 1, b)), RATE, fadeIn, fadeOut);
}

/** Recorta el silencio inicial (hasta que la envolvente pasa del umbral relativo al pico) con `pre` s de margen. */
export function trimStart(x, thresholdDb = -30, pre = 0.003) {
  const th = D.peakAbs(x) * D.dbToGain(thresholdDb);
  let i = 0;
  while (i < x.length && Math.abs(x[i]) < th) i++;
  return x.subarray(Math.max(0, i - Math.round(pre * RATE)));
}

// ==================== BUCLES SIN COSTURA ====================

/**
 * Bucle periódico sin costura: genera dos vueltas idénticas de la excitación, las filtra y se queda con la segunda
 * (el estado de los filtros ya es el de un bucle infinito), con un fundido cruzado de 5 ms del final sobre el principio.
 * @param {(n: number) => Float32Array} excite excitación de UNA vuelta de n muestras (determinista)
 * @param {(x: Float32Array) => Float32Array} chain filtros
 */
export function seamlessLoop(n, excite, chain) {
  const one = excite(n);
  const two = new Float32Array(n * 3);
  two.set(one, 0);
  two.set(one, n);
  two.set(one, 2 * n);
  const f = chain(two);
  return Float32Array.from(f.subarray(2 * n, 3 * n));
}

/**
 * Motor de pistones: pulsos de escape por cilindro (con variación de amplitud por cilindro y de ciclo a ciclo),
 * golpe de combustión (diésel: traqueteo agudo), ruido de admisión modulado y válvulas. Devuelve la excitación de
 * `cycles` ciclos de 4 tiempos a `rpm` (para seamlessLoop).
 */
export function engineExcitation(n, { rpm, cylinders, seed, pulseMs = 2.2, pulse = 1, knock = 0, knockHz = 3200, intake = 0.05, valves = 0.02, unevenness = 0.18 }) {
  const r = D.rng(seed);
  const y = new Float32Array(n);
  const cycleS = 120 / rpm; // 2 vueltas por ciclo
  const firing = cycleS / cylinders;
  const cylAmp = Array.from({ length: cylinders }, () => 1 + (r() - 0.5) * 2 * unevenness);
  const pulseN = Math.max(2, Math.round((pulseMs / 1000) * RATE));
  const total = Math.floor(n / (firing * RATE));
  for (let k = 0; k < total; k++) {
    const t0 = Math.round(k * firing * RATE + (r() - 0.5) * 0.04 * firing * RATE);
    const a = cylAmp[k % cylinders] * (0.85 + r() * 0.3);
    // Pulso de presión del escape: subida brusca (~0,25 ms) y caída de pulseMs
    for (let i = 0; i < pulseN * 4 && pulse > 0; i++) {
      const idx = t0 + i;
      if (idx >= 0 && idx < n) y[idx] += pulse * a * (1 - Math.exp(-i / (0.00025 * RATE))) * Math.exp(-i / pulseN);
    }
    if (knock > 0) {
      const kn = Math.round(0.006 * RATE);
      const rr = D.rng(seed * 977 + k);
      for (let i = 0; i < kn; i++) {
        const idx = t0 + i + Math.round(0.0005 * RATE);
        if (idx < n) y[idx] += knock * a * (rr() * 2 - 1) * Math.exp(-i / (0.0012 * RATE)) * Math.sin((TAU * knockHz * i) / RATE + rr());
      }
    }
  }
  // Admisión: ruido modulado por el ritmo de encendido; válvulas: tics en cada media vuelta
  const rr = D.rng(seed + 5);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const ph = (t / firing) % 1;
    y[i] += intake * (rr() * 2 - 1) * (0.4 + 0.6 * Math.exp(-ph * 4));
  }
  if (valves > 0) {
    const tick = Math.round((cycleS / 4) * RATE);
    for (let t0 = 0; t0 < n; t0 += tick) {
      for (let i = 0; i < 90 && t0 + i < n; i++) y[t0 + i] += valves * (rr() * 2 - 1) * Math.exp(-i / 18);
    }
  }
  return y;
}
