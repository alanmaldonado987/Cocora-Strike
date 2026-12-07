// tools/build_sfx.mjs
// Efectos de todo el juego menos los disparos (tabla de fuentes y recetas: tools/sound/sfxSources.mjs; nombres que usa
// el motor: client/js/audio/sfxRegistry.js). Misma cadena que los disparos (tools/build_weapon_sounds.mjs):
//   1. grabaciones reales de UN solo canal (los pares espaciados nunca se promedian), desrecorte, remuestreo antialias
//      (sinc + Kaiser) a 48 kHz con el tono pedido, fuera DC y retumbo
//   2. capas sintetizadas donde no hay grabación libre (tools/sound/sfxSynth.mjs), cada capa a su nivel medido
//   3. paso alto 22 Hz, recorte de la cola inaudible con fundido, sonoridad objetivo (LUFS momentáneo máx.) con pico
//      <= -1 dBTP y limitador suave de 7 dB como mucho; las variantes de un nombre se igualan a la más floja y lo que
//      no cupo bajo el techo va a manifest.gains (dB) para que la mezcla lo recupere
//   4. FLAC mono 16 bits (48 kHz; 24 kHz los lejanos, ecos y motores) en client/assets/sounds/sfx/<grupo>/
// Además: manifest.aliases (nombres del banco anterior que suenan con las muestras nuevas) y fuera los archivos viejos
// que ya nadie usa (siguen en git, en SOURCE_COMMIT, de donde los lee la tabla).
//
// Uso: node tools/build_sfx.mjs [--only exp_grenade,imp_dirt] [--report informe.json] [--dry]

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as D from './sound/dsp.mjs';
import * as S from './sound/sfxSynth.mjs';
import { SFX_SOUNDS, SFX_ALIASES, RETIRED_SAMPLES, SOURCE_COMMIT, libPath } from './sound/sfxSources.mjs';
import { normalizeShot, equalizeVariants, finish, softLimit } from './build_weapon_sounds.mjs';

const RATE = S.RATE;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'client', 'assets', 'sounds');
const CALIBRATION_FILE = path.join(ROOT, 'tools', 'sound', 'mixCalibration.json');
const CALIBRATION = fs.existsSync(CALIBRATION_FILE) ? JSON.parse(fs.readFileSync(CALIBRATION_FILE, 'utf8')) : {};
const TP_CEILING = -1;

// ==================== FUENTES ====================

const decoded = new Map();
function loadSource(src) {
  const key = `${src.lib}:${src.file}`;
  if (!decoded.has(key)) {
    let buf;
    if (src.lib === 'repo') {
      buf = execFileSync('git', ['show', `${SOURCE_COMMIT}:client/assets/sounds/${src.file}`], { cwd: ROOT, maxBuffer: 1 << 28 });
    } else {
      const file = libPath(src.lib, src.file);
      if (!fs.existsSync(file)) throw new Error(`falta la grabación ${file} (ver LIBRARIES en tools/sound/weaponSources.mjs)`);
      buf = fs.readFileSync(file);
    }
    decoded.set(key, D.decodeAudioFile(buf));
  }
  return decoded.get(key);
}

/** Ataques de una toma larga (para elegir el k-ésimo disparo de la FFSL). */
const onsetCache = new Map();
function onsetsOf(src, ch, rate) {
  const key = `${src.lib}:${src.file}:${ch}`;
  if (!onsetCache.has(key)) {
    const all = D.findOnsets(ch, rate, 0.6);
    const top = Math.max(...all.map((o) => o.peak));
    onsetCache.set(key, all.filter((o) => o.peak >= top * 0.3).map((o) => o.index));
  }
  return onsetCache.get(key);
}

/** Capa de grabación real: un canal, tramo, desrecorte, remuestreo con tono, sin DC. */
function sourceLayer(L) {
  const { channels, rate } = loadSource(L.src);
  const chIdx = Math.min(channels.length - 1, L.ch ?? 0);
  const ch = channels[chIdx];
  let a = 0;
  let b = ch.length;
  if (L.shot !== undefined) {
    const on = onsetsOf(L.src, ch, rate);
    const o = on[L.shot % on.length];
    a = Math.max(0, o - Math.round(0.002 * rate) + Math.round((L.t0 || 0) * rate));
    b = Math.min(ch.length, o + Math.round((L.t1 ?? 3) * rate));
    // Nunca hasta el disparo siguiente de la toma larga
    const next = on.find((i) => i > o + Math.round(0.05 * rate));
    if (next) b = Math.min(b, next - Math.round(0.05 * rate));
  } else {
    a = Math.round((L.t0 || 0) * rate);
    if (L.t1) b = Math.min(ch.length, Math.round(L.t1 * rate));
  }
  const seg = D.declip(ch.subarray(a, Math.max(a + 1, b)));
  let y = D.resample(seg, Math.round(rate * (L.pitch || 1)), RATE);
  y = D.removeDcAndRumble(y, RATE, 20);
  if (L.trim) y = S.trimStart(y, -30, 0.002);
  if (L.reshape) y = S.reshapeDecay(y, L.reshape[0], L.reshape[1]);
  if (L.fadeIn || L.fadeOut) y = D.fade(y, RATE, L.fadeIn || 0.0005, L.fadeOut || 0.002);
  return y;
}

// ==================== SÍNTESIS ====================

/** Seno (o ruido pasabanda) que barre de f0 a f1 con vaivén y armónicos: silbidos, chirridos, burbujas. */
function sweep({ f0, f1, sec, attack = 0.005, tau = 0.1, vibrato = null, harmonics = 1, noise = false, q = 2, seed = 7 }) {
  const n = Math.round(sec * RATE);
  const k = Math.log(f1 / f0) / sec;
  if (noise) {
    // Ruido por un pasabanda que se mueve: bloques de 5 ms con su propio filtro (estado continuo)
    const w = S.whiteNoise(sec, seed);
    const y = new Float32Array(n);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const block = Math.round(0.005 * RATE);
    for (let s = 0; s < n; s += block) {
      const f = f0 * Math.exp(k * (s / RATE));
      const c = D.biquadCoeffs('bandpass', f, RATE, q);
      for (let i = s; i < Math.min(n, s + block); i++) {
        const v = c.b0 * w[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
        x2 = x1; x1 = w[i]; y2 = y1; y1 = v;
        y[i] = v;
      }
    }
    return S.envelope(y, attack, tau, 0);
  }
  const y = new Float32Array(n);
  const ph = new Array(harmonics).fill(0);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let f = f0 * Math.exp(k * t);
    if (vibrato) f *= 1 + vibrato[1] * Math.sin(2 * Math.PI * vibrato[0] * t);
    let s = 0;
    for (let h = 0; h < harmonics; h++) {
      ph[h] += (2 * Math.PI * f * (h + 1)) / RATE;
      s += Math.sin(ph[h]) / (h + 1) ** 1.5;
    }
    y[i] = s;
  }
  return S.envelope(y, attack, tau, 0);
}

/** Onda en N de una bala supersónica (chasquido): sube, baja lineal hasta el negativo y vuelve, en `ms`. */
function nwave(ms) {
  const n = Math.round((ms / 1000) * RATE);
  const y = new Float32Array(n + Math.round(0.02 * RATE));
  for (let i = 0; i <= n; i++) y[i] = 1 - (2 * i) / n;
  return S.lp(y, 14000);
}

/** Granos de un scatter según su tipo. */
function grainFn(g) {
  const range = (r, [lo, hi]) => lo + r() * (hi - lo);
  if (g.kind === 'click') return (i, r) => S.click(range(r, g.f), g.q || 2, range(r, g.ms), 1000 + i * 7 + Math.floor(r() * 1e6));
  if (g.kind === 'thud') return (i, r) => S.thump(range(r, g.f), range(r, g.f) * 0.6, 0.01, range(r, g.ms) / 1000, 0.15);
  if (g.kind === 'metal') {
    return (i, r) => {
      const decay = range(r, g.decay);
      return S.modal(S.metalModes(range(r, g.f), { count: 5, decay, seed: 3000 + i, spread: 1.3 }), decay * 6, 4000 + i);
    };
  }
  throw new Error(`grano ${g.kind}`);
}

/** Bucle de motor de pistones (sin costura): pulsos de escape por las resonancias del escape y un paso bajo. */
function engineLoop(o) {
  const cycleS = 120 / o.rpm;
  const n = Math.round(o.cycles * cycleS * RATE);
  // Mecánica (traqueteo diésel, válvulas) por su lado: no pasa por el silenciador del escape
  const mech = S.seamlessLoop(n, (m) => S.engineExcitation(m, { ...o, pulse: 0, intake: 0 }), (x) => S.lp(S.hp(x, 700), 6000));
  const loop = S.seamlessLoop(
    n,
    (m) => S.engineExcitation(m, { ...o, knock: 0, valves: 0 }),
    (x) => {
      let y = S.lp(x, o.lp);
      let res = new Float32Array(x.length);
      for (const [f, q, amp] of o.res) res = D.mixInto(res, S.bp(x, f, q), amp * 4);
      y = D.mixInto(y, res, 1);
      if (o.whistle) {
        const [f, amp] = o.whistle;
        for (let i = 0; i < y.length; i++) y[i] += amp * Math.sin((2 * Math.PI * f * i) / RATE);
      }
      return D.removeDcAndRumble(y, RATE, 22);
    }
  );
  const pk = D.peakAbs(loop) || 1;
  const mk = D.peakAbs(mech) || 1;
  return D.mixInto(loop, mech, (D.dbToGain(o.mechDb ?? -12) * pk) / mk);
}

/** Rotor del helicóptero: golpe de cada pala con el vaivén por vuelta, rotor de cola y soplo modulado (bucle). */
function rotorLoop({ rpm, blades, revs, tailHz, seed }) {
  const revS = 60 / rpm;
  const n = Math.round(revs * revS * RATE);
  const r = D.rng(seed);
  const bladeAmp = Array.from({ length: blades }, () => 0.85 + r() * 0.3);
  const excite = (m) => {
    const y = new Float32Array(m);
    const pass = revS / blades;
    const pulse = S.friedlander(1.8, { ground: 0.4, groundMs: 2, sec: 0.03 });
    const passes = Math.round(m / (pass * RATE));
    for (let k = 0; k < passes; k++) {
      const t0 = Math.round(k * pass * RATE);
      // Vaivén por vuelta: el lado que avanza golpea más (y una pala algo distinta)
      const a = bladeAmp[k % blades] * (0.75 + 0.25 * Math.cos((2 * Math.PI * k) / blades));
      for (let i = 0; i < pulse.length && t0 + i < m; i++) y[t0 + i] += a * pulse[i];
    }
    // Rotor de cola: zumbido de ~tailHz (diente de sierra suavizado), periodo entero en la vuelta
    const tf = Math.round(tailHz * revS * revs) / (revS * revs);
    for (let i = 0; i < m; i++) {
      const ph = ((i / RATE) * tf) % 1;
      y[i] += 0.18 * (2 * ph - 1);
    }
    // Soplo del rotor modulado por el paso de pala
    const w = D.rng(seed + 1);
    for (let i = 0; i < m; i++) {
      const ph = ((i / RATE) / pass) % 1;
      y[i] += 0.22 * (w() * 2 - 1) * (0.45 + 0.55 * Math.exp(-ph * 5));
    }
    return y;
  };
  return S.seamlessLoop(n, excite, (x) => {
    const low = S.lp(S.lp(x, 900), 900);
    const body = S.bp(x, 220, 0.8);
    const air = S.bp(x, 2200, 0.6);
    let y = D.mixInto(low, body, 0.8);
    y = D.mixInto(y, air, 0.6);
    return D.removeDcAndRumble(y, RATE, 25);
  });
}

/** Turbina: silbido tonal (con un vaivén lento) sobre soplo de chorro y rugido de combustión (bucle). */
function turbineLoop({ sec, whine, seed }) {
  const n = Math.round(sec * RATE);
  const excite = (m) => {
    const y = new Float32Array(m);
    const w = D.rng(seed);
    for (let i = 0; i < m; i++) y[i] = w() * 2 - 1;
    return y;
  };
  const noise = S.seamlessLoop(n, excite, (x) => D.mixInto(S.hp(S.lp(x, 6000), 1400), S.lp(x, 380), 0.9));
  const y = Float32Array.from(noise);
  // Tonos con número entero de ciclos en el bucle (sin costura)
  whine.forEach((f0, k) => {
    const f = Math.round(f0 * sec) / sec;
    const amp = [0.16, 0.07, 0.04][k] || 0.03;
    for (let i = 0; i < n; i++) y[i] += amp * Math.sin((2 * Math.PI * f * i) / RATE) * (1 + 0.15 * Math.sin((2 * Math.PI * i) / n));
  });
  return y;
}

/** Cremallera: dientes (clics) cada vez más seguidos. */
function teeth({ sec, rate0, rate1, f, seed }) {
  let y = new Float32Array(Math.round(sec * RATE));
  const r = D.rng(seed);
  let t = 0, k = 0;
  while (t < sec) {
    const c = S.click(f * (0.85 + r() * 0.3), 3, 0.8 + r() * 0.6, seed + k);
    y = D.mixInto(y, c, 0.6 + r() * 0.4, Math.round(t * RATE));
    const rate = rate0 + (rate1 - rate0) * (t / sec);
    t += 1 / rate;
    k++;
  }
  return y.subarray(0, Math.round(sec * RATE));
}

function synthLayer(L, seed) {
  switch (L.synth) {
    case 'friedlander': return S.friedlander(L.ms, { ground: L.ground ?? 0.7, groundMs: L.groundMs ?? 1.1, sec: L.sec ?? 0.15 });
    case 'thump': return S.thump(L.f0, L.f1, L.sweep, L.tau, L.sec, L.attack ?? 0.003);
    case 'modal': return S.modal(L.modes, L.sec, L.seed ?? seed);
    case 'metal': return S.modal(S.metalModes(L.f0, { count: L.count ?? 6, decay: L.decay, spread: L.spread ?? 1, seed: L.seed ?? seed, ratios: L.ratios || null }), L.sec ?? L.decay * 7, L.seed ?? seed);
    case 'click': return S.click(L.f, L.q ?? 1.2, L.ms, L.seed ?? seed);
    case 'burst': return S.burst({ ...L, seed: L.seed ?? seed });
    case 'tail': return S.diffuseTail(L.sec, { rtLow: L.rtLow, rtMid: L.rtMid, rtHigh: L.rtHigh, seed: L.seed ?? seed });
    case 'sweep': return sweep({ ...L, seed: L.seed ?? seed });
    case 'nwave': return nwave(L.ms);
    case 'engine': return engineLoop(L);
    case 'rotor': return rotorLoop(L);
    case 'turbine': return turbineLoop(L);
    case 'teeth': return teeth(L);
    case 'scatter': {
      const sh = L.shape || { rise: 0.01, tau: 1e9 };
      const shape = (t) => {
        const u = t - (L.start || 0);
        return u < sh.rise ? Math.max(0.02, u / sh.rise) : Math.exp(-(u - sh.rise) / sh.tau);
      };
      const fall = L.fall || 0;
      return S.scatter(L.sec, L.n, L.seed ?? seed, {
        start: L.start || 0,
        shape,
        grain: grainFn(L.grain),
        gain: (t, r) => (0.35 + 0.65 * r()) * Math.exp((-fall * t) / Math.max(0.2, L.sec * 0.5))
      });
    }
    default: throw new Error(`capa sintética desconocida: ${L.synth}`);
  }
}

/** Una capa terminada: generada, filtrada, normalizada (pico o RMS) y a su nivel. */
function renderLayer(L, seed) {
  let y = L.src ? sourceLayer(L) : synthLayer(L, seed);
  if (L.synth !== 'burst') {
    // (la ráfaga ya lleva sus propios filtros)
    if (L.hp) y = S.hp(y, L.hp);
    if (L.lp) y = S.lp(y, L.lp);
    if (L.bp) y = S.bp(y, L.bp[0], L.bp[1]);
  }
  for (const [type, hz, q, db] of L.eq || []) y = D.biquad(y, RATE, type, hz, q, db);
  if (L.synth && (L.fadeIn || L.fadeOut)) y = D.fade(y, RATE, L.fadeIn || 0.0005, L.fadeOut || 0.002);
  const ref = L.norm === 'rms' ? S.rms(y, ...(L.normWin || [0, Infinity])) : D.peakAbs(y);
  if (!(ref > 0)) return y;
  y = D.scale(y, D.dbToGain(L.db ?? 0) / ref);
  // Techo de la capa (colas donantes con algún golpe suelto): limitador suave, sin tocar el resto
  if (L.ceil !== undefined) y = softLimit(y, L.ceil, 24, 0.002, 0.08);
  return y;
}

// ==================== CONSTRUCCIÓN ====================

/** Una variante: capas sumadas, paso alto, recorte y sonoridad (o, en bucles, solo nivel sin limitador). */
export function renderVariant(def, v) {
  const r = D.rng(9173 + v * 131 + hashName(def.name));
  const layers = def.layers(v, r);
  let y = new Float32Array(1);
  layers.forEach((L, i) => {
    y = S.mixAt(y, renderLayer(L, 50 + v * 997 + i * 13), L.at || 0);
  });
  y = D.removeDcAndRumble(y, RATE, 22);
  if (def.loop) {
    const lufs = D.loudness(y, RATE).momentaryMax;
    y = D.scale(y, D.dbToGain(def.target - lufs));
    const tp = D.truePeakDb(y, RATE);
    if (tp > TP_CEILING) y = D.scale(y, D.dbToGain(TP_CEILING - tp - 0.05));
    return { y, shortfall: Math.max(0, def.target - D.loudness(y, RATE).momentaryMax) };
  }
  y = finish(y, def.len, Math.min(0.4, def.len * 0.25));
  return normalizeShot(y, def.target);
}

function hashName(s) {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 10007;
}

/** Mediciones del informe: LUFS-M, pico verdadero, PLR, bandas y duración (al ritmo del archivo). */
export function describe(y, rate) {
  const m = D.measure(y, rate);
  return { lufs: +m.lufs.toFixed(1), tp: +m.truePeak.toFixed(1), plr: +m.plr.toFixed(1), bands: m.bands.map((b) => Math.round(b * 100)), sec: +m.duration.toFixed(2) };
}

function main() {
  const args = process.argv.slice(2);
  const onlyArg = args.indexOf('--only');
  const only = onlyArg >= 0 ? new Set(args[onlyArg + 1].split(',')) : null;
  const reportArg = args.indexOf('--report');
  const dry = args.includes('--dry');
  const manifestPath = path.join(OUT, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.gains ??= {};
  const report = {};
  let bytes = 0;
  for (const [name, def0] of Object.entries(SFX_SOUNDS)) {
    if (only && !only.has(name)) continue;
    const def = { ...def0, name };
    const rate = def.rate || RATE;
    const clips = [];
    for (let v = 0; v < def.variants; v++) clips.push(renderVariant(def, v));
    // Todas las variantes al mismo nivel; la mezcla recupera lo que no cupo bajo el techo (+ calibración)
    const { gainDb } = def.loop ? { gainDb: Math.max(...clips.map((c) => c.shortfall)) } : equalizeVariants(clips, def.target);
    const gain = Math.round((gainDb + (CALIBRATION[name] || 0)) * 10) / 10;
    delete manifest.gains[name];
    if (Math.abs(gain) >= 0.1) manifest.gains[name] = gain;
    const dir = path.join(OUT, 'sfx', def.group);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) if (new RegExp(`^${name}_\\d+\\.flac$`).test(f) && !dry) fs.unlinkSync(path.join(dir, f));
    manifest.samples[name] = clips.map((clip, i) => {
      const rel = `sfx/${def.group}/${name}_${i + 1}.flac`;
      // Paso bajo antes de bajar a 24 kHz (el remuestreador ya corta, esto deja margen al pico verdadero)
      const y = rate === RATE ? clip.y : D.resample(clip.y, RATE, rate);
      const flac = D.encodeFlac16([y], rate, { ditherSeed: 21 + i });
      bytes += flac.length;
      if (!dry) fs.writeFileSync(path.join(OUT, rel), flac);
      return rel;
    });
    const d = clips.map((c) => describe(rate === RATE ? c.y : D.resample(c.y, RATE, rate), rate));
    report[name] = { variants: clips.length, gainDb: gain, shortfall: clips.map((c) => +c.shortfall.toFixed(1)), ...d[0], all: d };
    console.log(`${name.padEnd(20)} x${clips.length} LUFS-M ${d.map((x) => x.lufs).join('/')} TP ${d[0].tp} PLR ${d[0].plr} bandas ${d[0].bands.join('/')} ${d[0].sec}s${gain ? ` (+${gain} dB mezcla)` : ''}`);
  }
  if (!only) {
    for (const k of RETIRED_SAMPLES) delete manifest.samples[k];
    manifest.aliases = { ...SFX_ALIASES };
    // Archivos del banco anterior que ya nadie usa (las fuentes siguen en git)
    const used = new Set(Object.values(manifest.samples).flat());
    const removed = [];
    for (const dir of ['explosions', 'steps', 'melee', 'reload', 'cloth', 'explosives']) {
      const full = path.join(OUT, dir);
      if (!fs.existsSync(full)) continue;
      for (const f of fs.readdirSync(full)) {
        const rel = `${dir}/${f}`;
        if (/\.(wav|flac)$/.test(f) && !used.has(rel)) {
          removed.push(rel);
          if (!dry) fs.unlinkSync(path.join(full, f));
        }
      }
    }
    if (removed.length) console.log(`retirados (siguen en git ${SOURCE_COMMIT}): ${removed.join(', ')}`);
  }
  console.log(`total sfx: ${(bytes / 1048576).toFixed(2)} MB`);
  if (!dry) fs.writeFileSync(manifestPath, (JSON.stringify(manifest, null, 1) + '\n').replace(/\n/g, '\r\n'));
  if (reportArg >= 0) fs.writeFileSync(args[reportArg + 1], JSON.stringify(report, null, 1));
}


if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
