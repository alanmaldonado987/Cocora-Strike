// tools/build_weapon_sounds.mjs
// Disparos del arsenal a partir de grabaciones reales (tabla de fuentes y recetas: tools/sound/weaponSources.mjs).
//
// Por arma y disparo detectado en cada toma larga:
//   1. UN solo canal del par estéreo espaciado (el mejor de cada disparo; promediarlos daba peine y ataque doble)
//   2. desrecorte de los techos planos, remuestreo antialias a 48 kHz (sinc + Kaiser; antes: 1 de cada 3 muestras)
//   3. fuera DC y retumbo (paso alto 28 Hz); se descartan los "disparos" cuyo pico se hunde con el paso alto
//   4. EQ suave hacia el reparto de cada tipo de arma, capa grave sintética, cola natural de la toma lejana con
//      retumbo; la cola no puede estancarse (los ecos que cuelgan se bajan a la caída esperada)
//   5. sonoridad por arma (LUFS momentáneo) con pico <= -1 dBTP y limitador suave de 7 dB como mucho (sin ladrillo)
// Salidas en client/assets/sounds/shots/ (FLAC mono 16 bits; 48 kHz, las lejanas 24 kHz) y entradas del manifiesto:
//   shot_<arma> (cerca, 3D) · shot_<arma>_own (primera persona) · shot_<arma>_far (lejos)
//   shot_<arma>_sup / shot_<arma>_sup_far (con silenciador: cuerpo apagado sin cambiar el tono, mecanismo y, en las
//   supersónicas, el chasquido de la bala sacado de su propia toma cercana)
// Si la sonoridad pedida no cabe bajo el techo de pico, el archivo queda más bajo y la diferencia va al manifiesto
// ("gains", dB, una por nombre: las variantes se igualan a la más floja) para que la mezcla del juego la recupere.
//
// Uso: node tools/build_weapon_sounds.mjs [--only pistol,rifle] [--report informe.json]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from './sound/dsp.mjs';
import { trimStart } from './sound/sfxSynth.mjs';
import {
  WEAPON_SOUNDS, LOUDNESS_TIER, PERSPECTIVE_OFFSET_DB, TRUE_PEAK_CEILING, MAX_LIMIT_DB, PERSPECTIVES, SPECTRAL_TARGET,
  BALANCE_MAX_DB, libPath
} from './sound/weaponSources.mjs';

const RATE = 48000;
/** Frecuencia de las tomas lejanas (_far, _sup_far): suenan desde 60 m (30 m silenciadas), ya sin agudos. */
const FAR_RATE = 24000;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'client', 'assets', 'sounds');
/**
 * Corrección de la ganancia de mezcla (dB) por nombre, medida a la salida del motor (compare_weapon_sounds.mjs, tras el
 * compresor del bus de disparos y el limitador); se suma a la de cada nombre.
 */
const CALIBRATION_FILE = path.join(ROOT, 'tools', 'sound', 'mixCalibration.json');
const CALIBRATION = fs.existsSync(CALIBRATION_FILE) ? JSON.parse(fs.readFileSync(CALIBRATION_FILE, 'utf8')) : {};

// ==================== TOMAS ====================

const decoded = new Map();
function loadSource(src) {
  const key = `${src.lib}:${src.file}`;
  if (!decoded.has(key)) {
    const file = libPath(src.lib, src.file);
    if (!fs.existsSync(file)) throw new Error(`falta la grabación ${file} (ver LIBRARIES en tools/sound/weaponSources.mjs)`);
    decoded.set(key, D.decodeAudioFile(fs.readFileSync(file)));
  }
  return decoded.get(key);
}

/**
 * Disparos de una toma: cada uno con sus canales ya desrecortados, remuestreados (con el tono pedido) y sin DC, y el
 * canal elegido. Se ignoran ataques flojos (mecanismo, eco) y los que pierden el pico con el paso alto (golpe subsónico).
 */
export function extractShots(src, maxLen = 3) {
  const { channels, rate } = loadSource(src);
  const pitch = src.pitch || 1;
  const n = channels[0].length;
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (const c of channels) m = Math.max(m, Math.abs(c[i]));
    env[i] = m;
  }
  // src.last: toma de ráfaga (varios tiros a 50-250 ms). Se separan los tiros y se usa solo el último, el único con la
  // cola libre; con la detección normal (0,6 s) toda la ráfaga salía como un solo disparo.
  // (cada tiro trae un eco o golpe de mecanismo a 35-50 ms, unos 6 dB más bajo: por eso el umbral del 60 %)
  const onsets = src.last ? D.findOnsets(env, rate, 0.03, 0.012) : D.findOnsets(env, rate, 0.6);
  const strongest = Math.max(...onsets.map((o) => o.peak));
  const lastStrong = src.last ? onsets.reduce((m, o, k) => (o.peak >= strongest * 0.6 ? k : m), -1) : -1;
  const shots = [];
  onsets.forEach((o, k) => {
    if (o.peak < strongest * 0.3) return;
    if (src.last && k !== lastStrong) return;
    const a = Math.max(0, o.index - Math.round(0.005 * rate));
    const next = !src.last && onsets[k + 1] ? onsets[k + 1].index - Math.round(0.03 * rate) : n; // el último: hasta el final
    const b = Math.min(n, next, a + Math.round(maxLen * pitch * rate));
    const chans = (src.channel === undefined || src.channel === 'best' ? channels : [channels[src.channel]]).map((c) => {
      const seg = D.declip(c.subarray(a, b));
      const res = D.resample(seg, Math.round(rate * pitch), RATE);
      const clean = applyEq(D.removeDcAndRumble(res, RATE, 28), src.eq);
      return { x: clean, collapse: D.peakAbs(clean) / Math.max(1e-9, D.peakAbs(res)) };
    });
    const usable = chans.map((c, i) => ({ ...c, i })).filter((c) => c.collapse > 0.6);
    if (!usable.length) return;
    const { scores } = D.pickChannel(usable.map((c) => c.x), RATE);
    const ranked = usable.map((c, j) => ({ ...c, score: scores[j] })).sort((p, q) => q.score - p.score);
    shots.push({ src, shot: k, ranked });
  });
  return shots;
}

/**
 * Las n mejores tomas: primero el mejor canal de cada disparo (por puntuación) y, si faltan, el otro micrófono de los
 * mejores disparos (otra grabación del mismo tiro, nunca mezclada con la primera).
 */
export function pickTakes(shots, n) {
  // Por grabación, en orden de puntuación; luego se alternan las grabaciones (variedad si el arma tiene varias)
  const bySource = new Map();
  for (const s of shots) {
    if (!bySource.has(s.src)) bySource.set(s.src, []);
    bySource.get(s.src).push(s);
  }
  const lists = [...bySource.values()].map((list) => {
    const first = list.map((s) => ({ ...s.ranked[0], shot: s })).sort((p, q) => q.score - p.score);
    const second = list.filter((s) => s.ranked[1]).map((s) => ({ ...s.ranked[1], shot: s })).sort((p, q) => q.score - p.score);
    return [...first, ...second];
  });
  const all = [];
  for (let k = 0; all.length < shots.length * 2 && lists.some((l) => k < l.length); k++) for (const l of lists) if (l[k]) all.push(l[k]);
  return all.slice(0, n).map((t) => ({
    x: t.x, label: `${path.basename(t.shot.src.file)}#${t.shot.shot + 1}c${t.i}${t.shot.src.pitch && t.shot.src.pitch !== 1 ? `@${t.shot.src.pitch}` : ''}`
  }));
}

// ==================== CAPAS ====================

const applyEq = (x, eq = []) => eq.reduce((y, [type, hz, q, db]) => D.biquad(y, RATE, type, hz, q, db), x);

/**
 * EQ de equilibrio: lleva la toma (sus primeros 500 ms) hacia el reparto de energía buscado, en tres pasadas suaves y
 * con BALANCE_MAX_DB por banda como mucho. Devuelve el clip y las correcciones aplicadas (dB por banda).
 */
export function balanceSpectrum(x, target, maxDb = BALANCE_MAX_DB, from = 0) {
  const total = [0, 0, 0, 0, 0];
  let y = x;
  for (let pass = 0; pass < 3; pass++) {
    const shares = D.bandShares(y.subarray(Math.round(from * RATE), Math.round((from + 0.5) * RATE)), RATE);
    const corr = shares.map((s, i) => {
      const want = 0.6 * 10 * Math.log10(target[i] / Math.max(s, 1e-4));
      const max = Array.isArray(maxDb) ? maxDb[i] : maxDb;
      return Math.max(-max - total[i], Math.min(max - total[i], want));
    });
    corr.forEach((c, i) => { total[i] += c; });
    y = applyEq(y, [['lowshelf', 120, 0.7, corr[0]], ['peaking', 280, 0.9, corr[1]], ['peaking', 1000, 0.7, corr[2]],
      ['peaking', 3500, 0.8, corr[3]], ['highshelf', 8000, 0.7, corr[4]]]);
  }
  return { y, corrections: total };
}

function peakIndex(x) {
  let k = 0;
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > Math.abs(x[k])) k = i;
  return k;
}

/** Golpe grave: seno que baja de hz0 a hz1 con caída exponencial (el "cuerpo" del fogonazo). */
function punchLayer({ hz0, hz1, ms }, amp) {
  const len = Math.round((ms / 1000) * 5 * RATE);
  const y = new Float32Array(len);
  const tau = ms / 1000;
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / RATE;
    const f = hz1 + (hz0 - hz1) * Math.exp(-t / (tau * 0.6));
    ph += (2 * Math.PI * f) / RATE;
    y[i] = amp * Math.sin(ph) * (1 - Math.exp(-t / 0.0015)) * Math.exp(-t / tau);
  }
  return y;
}

/** Cola donante: la toma lejana del arma (su reverberación real), entrando con fundido para no duplicar el ataque. */
function donorTail(donor, fadeIn, len, rt60 = 1, seed = 1, rumbleShare = 0.25) {
  const n = Math.min(donor.length, Math.round(len * RATE));
  const y = new Float32Array(n);
  const a = Math.round(0.04 * RATE); // el sonido directo de la toma lejana queda fuera: solo su reverberación
  const b = Math.round(fadeIn * RATE);
  for (let i = 0; i < n; i++) {
    const w = i < a ? 0 : i < b ? 0.5 - 0.5 * Math.cos((Math.PI * (i - a)) / (b - a)) : 1;
    y[i] = donor[i] * w;
  }
  // Las colas de la biblioteca son casi solo medios (70-88 % entre 500 y 2000 Hz y nada bajo 150 Hz): se ecualizan
  // hacia un reparto más oscuro y se les suma el retumbo grave que tendría el valle (ruido grave que se apaga)
  const bal = balanceSpectrum(D.highpass4(y, RATE, 50), SPECTRAL_TARGET.tail, 5, 0.1).y;
  return addRumble(bal, rt60, seed, rumbleShare);
}

/** Retumbo: ruido de 40-400 Hz con caída exponencial (rt60 s) que entra a los 20 ms. */
function rumble(rt60, len, seed) {
  const r = D.rng(seed);
  const n = Math.round(len * RATE);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    y[i] = (r() * 2 - 1) * Math.min(1, t / 0.02) * Math.exp((-6.9 * t) / rt60);
  }
  return D.highpass4(D.lowpass4(y, RATE, 400), RATE, 40);
}

/** Suma el retumbo con la energía justa para que sea `share` de la cola (entre 0,1 s y el final). */
function addRumble(x, rt60, seed, share) {
  const r = rumble(rt60, x.length / RATE, seed);
  const a = Math.round(0.1 * RATE);
  let ex = 0, er = 0;
  for (let i = a; i < x.length; i++) { ex += x[i] * x[i]; er += r[i] * r[i]; }
  if (!er) return x;
  return D.mixInto(x, r, Math.sqrt((share * ex) / ((1 - share) * er)));
}

/** Cola sintética (si no hay donante): ruido con caída exponencial y agudos que se apagan antes. */
function synthTail(rt60, len, seed) {
  const r = D.rng(seed);
  const n = Math.round(len * RATE);
  const y = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const k = 0.15 + 0.6 * Math.exp(-t / (rt60 / 4)); // paso bajo de un polo que se cierra con el tiempo
    lp += k * (r() * 2 - 1 - lp);
    y[i] = lp * Math.exp((-6.9 * t) / rt60) * (t < 0.02 ? t / 0.02 : 1);
  }
  return y;
}

const rmsWin = (x, t0, t1) => {
  const a = Math.round(t0 * RATE), b = Math.min(x.length, Math.round(t1 * RATE));
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
};

/** Mecanismo con silenciador: chasquidos metálicos (senos amortiguados + ruido agudo) en los tiempos del ciclo. */
function actionClicks(kind, seed) {
  const r = D.rng(seed);
  const hits = kind === 'slide' ? [[0.011, 1], [0.052, 0.55]] : kind === 'bolt' ? [[0.016, 1], [0.064, 0.7]] : [];
  const y = new Float32Array(Math.round(0.14 * RATE));
  for (const [at, amp] of hits) {
    const o = Math.round(at * RATE);
    const freqs = [1900 + r() * 600, 3100 + r() * 900, 4700 + r() * 1400, 6800 + r() * 1500];
    for (let i = 0; o + i < y.length; i++) {
      const t = i / RATE;
      let v = 0;
      freqs.forEach((f, j) => { v += Math.sin(2 * Math.PI * f * t + j) * Math.exp(-t / (0.004 + 0.003 * j)) / (j + 1); });
      v += (r() * 2 - 1) * Math.exp(-t / 0.0018) * 0.8;
      y[o + i] += amp * v * 0.5;
    }
  }
  // Silbido del silenciador (resonancia corta de la carcasa) desde el disparo
  for (let i = 0; i < y.length; i++) {
    const t = i / RATE;
    y[i] += 0.12 * Math.sin(2 * Math.PI * 2350 * t) * Math.exp(-t / 0.02) + 0.08 * Math.sin(2 * Math.PI * 3720 * t) * Math.exp(-t / 0.014);
  }
  return D.highpass4(y, RATE, 1200);
}

/** Soplido de gases a la salida del silenciador: ruido 600-3000 Hz de 25 ms. */
function gasPuff(seed, amp) {
  const r = D.rng(seed);
  const y = new Float32Array(Math.round(0.15 * RATE));
  for (let i = 0; i < y.length; i++) {
    const t = i / RATE;
    y[i] = (r() * 2 - 1) * amp * (1 - Math.exp(-t / 0.001)) * Math.exp(-t / 0.025);
  }
  return D.lowpass4(D.highpass4(y, RATE, 600), RATE, 3000);
}

/** Chasquido supersónico: los primeros ms de la toma cercana por encima de 2,5 kHz (la onda de choque de la bala). */
function crackLayer(take) {
  const k = peakIndex(take);
  const a = Math.max(0, k - Math.round(0.0015 * RATE));
  const seg = D.highpass4(take.subarray(a, a + Math.round(0.03 * RATE)), RATE, 2500);
  const y = new Float32Array(seg.length);
  const hold = Math.round(0.003 * RATE), end = Math.round(0.011 * RATE);
  for (let i = 0; i < seg.length; i++) {
    const w = i < hold ? 1 : i < end ? 0.5 + 0.5 * Math.cos((Math.PI * (i - hold)) / (end - hold)) : 0;
    y[i] = seg[i] * w;
  }
  return { y, offset: a };
}

// ==================== SONORIDAD ====================

/** LUFS de ventana corta (50 ms, ponderación K): medida auxiliar del informe (la del ataque). */
export function shortLoudness(x) {
  const k = D.kWeight(x, RATE);
  const w = Math.round(0.05 * RATE);
  let acc = 0, mx = 0;
  for (let i = 0; i < k.length; i++) {
    acc += k[i] * k[i] - (i >= w ? k[i - w] * k[i - w] : 0);
    if (acc / w > mx) mx = acc / w;
  }
  return -0.691 + 10 * Math.log10(Math.max(mx, 1e-20));
}

/** Limitador suave con anticipación: no deja pasar de ceiling (pico de muestra) y reduce como mucho maxDb. */
export function softLimit(x, ceilingDb, maxDb, attack = 0.0015, release = 0.06) {
  const ceil = D.dbToGain(ceilingDb);
  const floor = D.dbToGain(-maxDb);
  const n = x.length;
  const la = Math.max(1, Math.round(attack * RATE));
  const req = new Float32Array(n);
  for (let i = 0; i < n; i++) req[i] = Math.max(floor, Math.min(1, ceil / Math.max(1e-9, Math.abs(x[i]))));
  const mn = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 1;
    for (let j = Math.max(0, i - la); j <= Math.min(n - 1, i + la); j++) if (req[j] < m) m = req[j];
    mn[i] = m;
  }
  const half = la >> 1;
  const g = new Float32Array(n);
  const rel = 1 - Math.exp(-1 / (release * RATE));
  let prev = 1;
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) { s += mn[j]; c++; }
    const target = s / c;
    prev = Math.min(target, prev + (1 - prev) * rel);
    g[i] = prev;
  }
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = x[i] * g[i];
  return y;
}

/**
 * Lleva el clip a la sonoridad objetivo sin pasar el techo de pico verdadero: ganancia, limitador suave (como mucho
 * MAX_LIMIT_DB) y, si aún sobra pico, baja todo. Devuelve el clip y cuánto le faltó para el objetivo (dB >= 0).
 */
export function normalizeShot(x, targetLufs) {
  const lufs = (v) => D.loudness(v, RATE).momentaryMax;
  let y = D.scale(x, D.dbToGain(targetLufs - lufs(x)));
  y = softLimit(y, TRUE_PEAK_CEILING - 0.3, MAX_LIMIT_DB);
  const tp = D.truePeakDb(y, RATE);
  if (tp > TRUE_PEAK_CEILING) y = D.scale(y, D.dbToGain(TRUE_PEAK_CEILING - tp - 0.02));
  return { y, shortfall: Math.max(0, targetLufs - lufs(y)) };
}

/**
 * Iguala las variantes de una misma perspectiva: las que llegaron más arriba bajan hasta la más floja (tienen margen
 * de pico) y la ganancia de mezcla común es lo que le falta a esa para el objetivo. Antes se promediaba el faltante y
 * las armas con tomas de distinto origen saltaban 2-4 dB de un disparo a otro. Modifica clip.y.
 * @param {{ y: Float32Array }[]} clips
 * @returns {{ gainDb: number }}
 */
export function equalizeVariants(clips, targetLufs) {
  const levels = clips.map((c) => D.loudness(c.y, RATE).momentaryMax);
  const low = Math.min(...levels);
  clips.forEach((c, i) => {
    if (levels[i] - low > 0.02) c.y = D.scale(c.y, D.dbToGain(low - levels[i]));
  });
  return { gainDb: Math.max(0, targetLufs - low) };
}

/**
 * Colas que se estancan (un eco de la toma lejana que cuelga o vuelve a subir a 0,5-1 s): desde el punto más fuerte
 * de la cola (entre t0 y t0 + 0,2 s) la envolvente (40 ms) no puede superar una caída de 60 dB en rt60 x 1,15 (+3 dB
 * de holgura) ni volver a subir más de 2 dB sobre lo más bajo que ya alcanzó; lo que sobra se baja con una ganancia
 * suavizada. El ataque (antes de t0) no se toca.
 */
export function limitDecay(x, rate, rt60, t0 = 0.12) {
  const hop = Math.round(0.01 * rate);
  const win = 4 * hop;
  const env = [];
  for (let a = 0; a + win <= x.length; a += hop) {
    let s = 0;
    for (let i = a; i < a + win; i++) s += x[i] * x[i];
    env.push(Math.sqrt(s / win));
  }
  const k0 = Math.round((t0 * rate) / hop);
  let kr = k0;
  for (let k = k0; k < Math.min(env.length, k0 + Math.round((0.2 * rate) / hop)); k++) if (env[k] > env[kr]) kr = k;
  const slope = -60 / (rt60 * 1.15); // dB por segundo
  let floor = Infinity;
  const g = env.map((e, k) => {
    if (k <= kr || !e) return 1;
    const line = env[kr] * D.dbToGain(3 + (slope * (k - kr) * hop) / rate);
    const gain = Math.min(1, line / e, (floor * D.dbToGain(2)) / e);
    floor = Math.min(floor, e * gain);
    return gain;
  });
  // Suavizado de un polo hacia los dos lados (~30 ms)
  for (let k = 1; k < g.length; k++) g[k] = g[k - 1] + 0.4 * (g[k] - g[k - 1]);
  for (let k = g.length - 2; k >= 0; k--) g[k] = Math.min(1, g[k + 1] + 0.4 * (g[k] - g[k + 1]));
  for (let k = 0; k <= Math.min(kr, g.length - 1); k++) g[k] = Math.max(g[k], k < k0 ? 1 : g[k]);
  const y = Float32Array.from(x);
  const start = k0 * hop;
  for (let i = start; i < y.length; i++) {
    const p = i / hop;
    const k = Math.min(g.length - 1, Math.floor(p));
    const k2 = Math.min(g.length - 1, k + 1);
    y[i] *= g[k] + (g[k2] - g[k]) * (p - Math.floor(p));
  }
  return y;
}

/**
 * Recorta al largo pedido o antes, donde la cola ya cayó 45 dB bajo el tramo más fuerte (bloques de 10 ms): no se
 * guardan segundos de cola inaudible. Fundido final de fadeOut s (o 30 % del clip si es más corto).
 */
export function finish(x, len, fadeOut) {
  const block = Math.round(0.01 * RATE);
  const n0 = Math.min(x.length, Math.round(len * RATE));
  const rms = [];
  for (let a = 0; a + block <= n0; a += block) {
    let s = 0;
    for (let i = a; i < a + block; i++) s += x[i] * x[i];
    rms.push(Math.sqrt(s / block));
  }
  const top = Math.max(...rms, 1e-12);
  let last = rms.length - 1;
  while (last > 0 && rms[last] < top * D.dbToGain(-45)) last--;
  const n = Math.min(n0, (last + 1) * block + Math.round(0.08 * RATE));
  return D.fade(x.subarray(0, n), RATE, 0.0005, Math.min(fadeOut, (0.3 * n) / RATE));
}

// ==================== PERSPECTIVAS ====================

/**
 * Suma la capa grave con la amplitud justa para que lo de debajo de 150 Hz sea `share` de la energía de los primeros
 * 300 ms (las tomas de la biblioteca traen 1-5 %: suenan finas). scale < 1 la deja más discreta (lejos).
 */
function addPunch(x, punch, scaleShare = 1) {
  const share = Math.min(0.5, punch.share * scaleShare);
  const head = x.subarray(0, Math.round(0.3 * RATE));
  const [sub] = D.bandShares(head, RATE, [[25, 150], [150, 0]]);
  if (sub >= share) return x;
  const unit = punchLayer(punch, 1);
  let eUnit = 0, eX = 0;
  for (const v of unit) eUnit += v * v;
  for (const v of head) eX += v * v;
  const amp = Math.sqrt(((share - sub) * eX) / ((1 - share) * eUnit));
  return D.mixInto(x, D.scale(unit, amp), 1, Math.max(0, peakIndex(x) - 24));
}

function renderNear(take, recipe, tail, i, { own = false } = {}) {
  let x = applyEq(balanceSpectrum(take, SPECTRAL_TARGET[recipe.tier]).y, recipe.eq);
  if (own) x = applyEq(x, [['lowshelf', 120, 0.7, 2], ['highshelf', 7000, 0.7, -1.5]]); // detrás del cañón: más cuerpo
  const pk = D.peakAbs(x);
  if (recipe.punch) x = addPunch(x, recipe.punch, own ? 1.15 : 1);
  const len = recipe.len;
  if (tail.length) {
    const donor = tail[i % tail.length];
    const t = donorTail(donor, recipe.tail.fadeIn, len, recipe.tail.rt60, 200 + i, recipe.tail.rumble);
    const want = pk * D.dbToGain(recipe.tail.db - (own ? 2 : 0)); // nivel de la cola a 150-350 ms (RMS)
    const have = rmsWin(t, 0.15, 0.35) || 1e-9;
    x = D.mixInto(x, t, want / have);
  } else if (recipe.tail?.synth) {
    const t = synthTail(recipe.tail.synth, len, 100 + i);
    x = D.mixInto(x, t, (pk * D.dbToGain(recipe.tail.db)) / (rmsWin(t, 0.15, 0.35) || 1e-9));
  }
  return finish(limitDecay(x, RATE, recipe.tail?.rt60 || 1), len, recipe.fade);
}

function renderFar(take, recipe) {
  let x = balanceSpectrum(take, SPECTRAL_TARGET.far).y; // lejos: sin aire ni tanto chasquido, más retumbo
  if (recipe.punch) x = addPunch(x, { ...recipe.punch, ms: recipe.punch.ms * 1.5 }, 0.7); // retumbo lejano, más largo
  return finish(limitDecay(x, RATE, (recipe.tail?.rt60 || 1) * 1.3), recipe.farLen, recipe.fade + 0.05);
}

/**
 * Grabación de mecanismo (corredera, cerrojo) para el disparo con silenciador: mono, a RATE, con `pitch`, desde su
 * primer golpe y como mucho `len` s.
 * @param {{ lib: string, file: string, pitch?: number, t0?: number, len?: number }} src
 */
function loadMech(src) {
  const { channels, rate } = loadSource(src);
  const a = Math.round((src.t0 || 0) * rate);
  const seg = channels[0].subarray(a, a + Math.round((src.len || 0.25) * (src.pitch || 1) * rate));
  const y = D.removeDcAndRumble(D.resample(seg, Math.round(rate * (src.pitch || 1)), RATE), RATE, 60);
  return trimStart(y, -30, 0.001);
}

function renderSup(take, recipe, tail, i, far) {
  const lp = far ? 700 : recipe.supLowpass;
  let body = D.lowpass4(take, RATE, lp);
  body = D.biquad(body, RATE, 'lowshelf', 120, 0.7, 2);
  // supShelf: el silenciador apaga más los medios-agudos que un simple corte; con él se puede dejar el corte más alto
  // (algo de "chasquido" del 9 mm, como suena de verdad) sin que el disparo se oiga abierto
  if (!far && recipe.supShelf) body = D.biquad(body, RATE, 'highshelf', recipe.supShelf.hz, 0.7, recipe.supShelf.db);
  const pk = D.peakAbs(body);
  let x = body;
  if (!far) {
    x = D.mixInto(x, gasPuff(31 + i, pk * 0.6), 1, Math.max(0, peakIndex(take) - 24));
    // supMech: el mecanismo real grabado (corredera o cerrojo); si no hay, los clics sintéticos de siempre
    const mechSrc = recipe.supMech?.[i % recipe.supMech.length];
    const clicks = mechSrc ? loadMech(mechSrc) : actionClicks(recipe.action, 57 + i);
    const mechGain = mechSrc ? D.dbToGain(mechSrc.db ?? -6) : 0.45;
    const at = Math.max(0, peakIndex(take) + Math.round((mechSrc?.at ?? 0) * RATE) - 24);
    x = D.mixInto(x, clicks, (pk * mechGain) / (D.peakAbs(clicks) || 1), at);
  }
  if (recipe.supersonic) {
    const { y, offset } = crackLayer(take);
    const crack = far ? D.lowpass4(y, RATE, 7000) : y;
    x = D.mixInto(x, crack, ((far ? 2.2 : 1.1) * pk) / (D.peakAbs(crack) || 1), offset);
  }
  if (tail.length) {
    const t = D.lowpass4(donorTail(tail[i % tail.length], recipe.tail.fadeIn, 1.2, recipe.tail.rt60, 300 + i, recipe.tail.rumble), RATE, far ? 900 : 1300);
    x = D.mixInto(x, t, (pk * D.dbToGain(recipe.tail.db - (far ? -4 : recipe.supTailDb ?? 2))) / (rmsWin(t, 0.15, 0.35) || 1e-9));
  }
  return finish(x, far ? 1.0 : recipe.supLen ?? (recipe.supersonic ? 0.9 : 0.75), 0.2);
}

// ==================== PRINCIPAL ====================

function buildWeapon(id, recipe) {
  const nearShots = recipe.near.flatMap((s) => extractShots(s));
  // keep: perspectivas que no se rehacen (sus archivos y su entrada del manifiesto se conservan; p. ej. las lejanas de
  // la FFSL cuando la cercana pasa a otra biblioteca que solo grabó de cerca)
  const keep = new Set(recipe.keep || []);
  const farShots = keep.has('far') ? [] : recipe.far.flatMap((s) => extractShots(s));
  const tail = (recipe.tail?.donors || []).flatMap((s) => pickTakes(extractShots(s), 4).map((t) => t.x));
  const c = recipe.counts;
  const nearTakes = pickTakes(nearShots, Math.max(c.near, c.own, c.sup));
  // supNear: tomas propias para el silenciador (p. ej. las "Isolated" de Snake, sin la reverberación del sitio)
  const supTakes = recipe.supNear ? pickTakes(recipe.supNear.flatMap((s) => extractShots(s)), Math.max(c.sup, c.supFar)) : nearTakes;
  const target = LOUDNESS_TIER[recipe.tier];
  const out = { near: [], own: [], far: [], sup: [], supFar: [], targets: {} };
  const push = (kind, x, label, offsetDb) => {
    out.targets[kind] = target + offsetDb;
    // Las lejanas se guardan a 24 kHz: se limitan a 12 kHz ANTES de medir pico y sonoridad (si no, el remuestreo final
    // cambia la forma de los picos y se pasan del techo)
    if (kind === 'far' || kind === 'supFar') x = D.resample(D.resample(x, RATE, FAR_RATE), FAR_RATE, RATE);
    const { y, shortfall } = normalizeShot(x, target + offsetDb);
    out[kind].push({ y, label, shortfall });
  };
  for (let i = 0; i < c.near; i++) {
    const t = nearTakes[i % nearTakes.length];
    push('near', renderNear(t.x, recipe, tail, i), t.label, 0);
  }
  for (let i = 0; i < c.own; i++) {
    const t = nearTakes[i % nearTakes.length];
    push('own', renderNear(t.x, recipe, tail, i + 1, { own: true }), t.label, PERSPECTIVE_OFFSET_DB.own);
  }
  const farTakes = pickTakes(farShots, c.far);
  for (let i = 0; i < (keep.has('far') ? 0 : c.far); i++) {
    const t = farTakes[i % farTakes.length];
    push('far', renderFar(t.x, recipe), t.label, PERSPECTIVE_OFFSET_DB.far);
  }
  for (let i = 0; i < c.sup; i++) {
    const t = supTakes[i % supTakes.length];
    push('sup', renderSup(t.x, recipe, tail, i, false), t.label, PERSPECTIVE_OFFSET_DB.sup);
  }
  for (let i = 0; i < (keep.has('supFar') ? 0 : c.supFar); i++) {
    const t = supTakes[i % supTakes.length];
    push('supFar', renderSup(t.x, recipe, tail, i, true), t.label, PERSPECTIVE_OFFSET_DB.supFar);
  }
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const onlyArg = args.indexOf('--only');
  const only = onlyArg >= 0 ? new Set(args[onlyArg + 1].split(',')) : null;
  const reportArg = args.indexOf('--report');
  const manifestPath = path.join(OUT, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.gains ??= {};
  const shotsDir = path.join(OUT, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });
  const report = {};
  for (const [id, recipe] of Object.entries(WEAPON_SOUNDS)) {
    if (only && !only.has(id)) continue;
    // Fuera los archivos y entradas viejos de esta arma (el número de variantes puede cambiar)
    const keep = new Set(recipe.keep || []);
    const kept = (f) => PERSPECTIVES.some(([kind, suffix]) => keep.has(kind) && new RegExp(`^${id}${suffix}_\\d+\\.(wav|flac)$`).test(f));
    for (const f of fs.readdirSync(shotsDir)) if (new RegExp(`^${id}(_own|_far|_sup|_sup_far)?_\\d+\\.(wav|flac)$`).test(f) && !kept(f)) fs.unlinkSync(path.join(shotsDir, f));
    const built = buildWeapon(id, recipe);
    report[id] = {};
    for (const [kind, suffix] of PERSPECTIVES) {
      const key = `shot_${id}${suffix}`;
      if (keep.has(kind)) continue; // se conserva lo ya construido
      delete manifest.samples[key];
      delete manifest.gains[key];
      const clips = built[kind];
      if (!clips.length) continue;
      // Todas las variantes al mismo nivel; la mezcla recupera lo que no cupo bajo el techo de pico (+ calibración)
      const { gainDb } = equalizeVariants(clips, built.targets[kind]);
      const gain = Math.round((gainDb + (CALIBRATION[key] || 0)) * 10) / 10;
      if (Math.abs(gain) >= 0.1) manifest.gains[key] = gain;
      // FLAC (sin pérdida, ~45 % menos que WAV); lejos a 24 kHz (el motor ya los decodifica así)
      const low = kind === 'far' || kind === 'supFar';
      manifest.samples[key] = clips.map((clip, i) => {
        const rel = `shots/${id}${suffix}_${i + 1}.flac`;
        const y = low ? D.resample(clip.y, RATE, FAR_RATE) : clip.y;
        fs.writeFileSync(path.join(OUT, rel), D.encodeFlac16([y], low ? FAR_RATE : RATE, { ditherSeed: 11 + i }));
        return rel;
      });
      report[id][kind] = clips.map((c) => ({ label: c.label, shortfall: +c.shortfall.toFixed(2), seconds: +(c.y.length / RATE).toFixed(2) }));
      console.log(`${key}: ${clips.length} [${clips.map((c) => c.label).join(', ')}]${manifest.gains[key] ? ` ${manifest.gains[key]} dB en mezcla` : ''}`);
    }
  }
  if (!Object.keys(manifest.gains).length) delete manifest.gains;
  fs.writeFileSync(manifestPath, (JSON.stringify(manifest, null, 1) + '\n').replace(/\n/g, '\r\n')); // CRLF como en el repo
  if (reportArg >= 0) fs.writeFileSync(args[reportArg + 1], JSON.stringify(report, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
