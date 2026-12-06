// tools/build_weapon_sounds.mjs
// Disparos de cada arma del arsenal a partir de The Free Firearm Sound Library (CC0, "Prepared SFX Library"):
// de cada toma larga se detectan los disparos por su ataque, se eligen los más fuertes y se recortan con su cola y un
// fundido. Toma cercana -> shot_<arma>; toma a media distancia -> shot_<arma>_far (otro jugador lejos).
// Es la parte de armas de tools/build_sounds.py, en Node (sin Python): mono, 16 bits, 32 kHz, como el resto del banco.
// Escribe client/assets/sounds/shots/<arma>[_far]_N.wav y actualiza esas entradas de client/assets/sounds/manifest.json.
//
// Uso: node tools/build_weapon_sounds.mjs "<carpeta Prepared SFX Library>"

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = process.argv[2];
if (!SRC || !fs.existsSync(path.join(SRC, 'Prepared Master Sheet.csv'))) {
  console.error('Uso: node tools/build_weapon_sounds.mjs "<carpeta Prepared SFX Library>"');
  process.exit(1);
}
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'client', 'assets', 'sounds');
const RATE = 32000;

/** Arma del juego -> carpeta de la biblioteca (la grabación más parecida al arma real). */
const WEAPONS = {
  pistol: 'Walther PPQ', // Makarov PM: pistola semiautomática de 9 mm
  revolver: 'Smith & Wesson 642', // revólver de doble acción
  shotgun: 'Nova', // escopeta de corredera 12G (Benelli Nova), como la 870
  smg: 'Carl Gustav M45', // subfusil de 9 mm, como el MP5
  assault_rifle: 'AR-15', // M4A1: misma familia, 5.56
  rifle: 'AK-47',
  sniper: 'Tikka' // rifle de cerrojo de gran calibre, como la AWM
};
/** Duración máxima de cada disparo recortado (s, cola incluida). */
const SHOT_LEN = { pistol: 0.75, revolver: 0.9, shotgun: 1.1, smg: 0.55, assault_rifle: 0.7, rifle: 0.75, sniper: 1.4 };
const WANT = { near: 4, far: 2 };

/** WAV PCM (16/24/32 bits) o float -> { x: Float32Array mono, rate }. Recorre los chunks (las tomas traen 'bext'). */
function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`${file}: no es WAV`);
  let off = 12, fmt = null, data = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { format: b.readUInt16LE(off + 8), channels: b.readUInt16LE(off + 10), rate: b.readUInt32LE(off + 12), bits: b.readUInt16LE(off + 22), subFormat: size >= 26 ? b.readUInt16LE(off + 32) : 0 };
    if (id === 'data') data = b.subarray(off + 8, off + 8 + size);
    off += 8 + size + (size & 1);
  }
  if (!fmt || !data) throw new Error(`${file}: sin fmt o data`);
  const bytes = fmt.bits / 8;
  const frames = Math.floor(data.length / (bytes * fmt.channels));
  const x = new Float32Array(frames);
  // WAVE_FORMAT_EXTENSIBLE (0xFFFE): el formato real son los 2 primeros bytes del GUID del subformato (3 = coma flotante)
  const isFloat = (fmt.format === 0xfffe ? fmt.subFormat : fmt.format) === 3 && fmt.bits === 32;
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.channels; c++) {
      const p = (i * fmt.channels + c) * bytes;
      let v;
      if (isFloat) v = data.readFloatLE(p);
      else if (fmt.bits === 16) v = data.readInt16LE(p) / 32768;
      else if (fmt.bits === 24) v = data.readIntLE(p, 3) / 8388608;
      else if (fmt.bits === 32) v = data.readInt32LE(p) / 2147483648;
      else throw new Error(`${file}: ${fmt.bits} bits no soportado`);
      s += v;
    }
    x[i] = s / fmt.channels;
  }
  return { x, rate: fmt.rate };
}

/** Remuestreo lineal a RATE (las tomas vienen a 44.1/48/96 kHz; para disparos basta). */
function resample(x, rate) {
  if (rate === RATE) return x;
  const n = Math.floor((x.length * RATE) / rate);
  const y = new Float32Array(n);
  const k = rate / RATE;
  for (let i = 0; i < n; i++) {
    const t = i * k, i0 = Math.floor(t), f = t - i0;
    y[i] = x[i0] * (1 - f) + (x[Math.min(x.length - 1, i0 + 1)] || 0) * f;
  }
  return y;
}

/** Ataques de disparo: la envolvente cruza un umbral alto tras un tramo tranquilo (los más fuertes primero). */
function findShots(x, max, minGap = 0.25) {
  const win = Math.round(0.004 * RATE);
  const env = new Float32Array(x.length);
  let acc = 0;
  for (let i = 0; i < x.length; i++) {
    acc += Math.abs(x[i]) - (i >= win ? Math.abs(x[i - win]) : 0);
    env[i] = acc / win;
  }
  let top = 0;
  for (const v of env) if (v > top) top = v;
  const onsets = [];
  const quiet = Math.round(minGap * RATE);
  for (let i = 0; i < env.length; i++) {
    if (env[i] > top * 0.35 && (!onsets.length || i - onsets[onsets.length - 1] > quiet)) {
      let j = i;
      while (j > 0 && env[j] > top * 0.05) j--;
      onsets.push(j);
      i += quiet;
    }
  }
  const peak = (o) => { let m = 0; for (let i = o; i < Math.min(env.length, o + 0.02 * RATE); i++) m = Math.max(m, env[i]); return m; };
  return onsets.sort((a, b) => peak(b) - peak(a)).slice(0, max).sort((a, b) => a - b);
}

function fade(seg, fin = 0.002, fout = 0.15) {
  const a = Math.round(fin * RATE), b = Math.round(fout * RATE);
  for (let i = 0; i < Math.min(a, seg.length); i++) seg[i] *= i / a;
  for (let i = 0; i < Math.min(b, seg.length); i++) seg[seg.length - 1 - i] *= i / b;
  return seg;
}

/** Mono 16 bits a RATE, normalizado a -1 dBFS. Devuelve la ruta relativa al banco. */
function writeWav(rel, x) {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? 10 ** (-1 / 20) / peak : 1;
  const data = Buffer.alloc(x.length * 2);
  for (let i = 0; i < x.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * g * 32767))), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(path.join(OUT, rel), Buffer.concat([h, data]));
  return rel.replace(/\\/g, '/');
}

// Descripciones del CSV (cercana / media distancia, disparo suelto o ráfaga)
const csv = fs.readFileSync(path.join(SRC, 'Prepared Master Sheet.csv'), 'utf8');
const desc = new Map();
for (const m of csv.matchAll(/([A-Z]_\d+P\.wav),[^,]*,[^,]*,[^,]*,[^,]*,"([^"]*)"/g)) desc.set(m[1], m[2]);

const manifestPath = path.join(OUT, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
for (const [weapon, folder] of Object.entries(WEAPONS)) {
  const dir = path.join(SRC, folder);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.wav') && !(desc.get(f) || '').includes('burst'));
  for (const [kind, label] of [['near', ''], ['far', '_far']]) {
    const clips = [];
    for (const f of files.filter((f) => (desc.get(f) || '').includes(kind === 'near' ? 'near distance' : 'mid distance'))) {
      const { x, rate } = readWav(path.join(dir, f));
      const y = resample(x, rate);
      for (const o of findShots(y, WANT[kind])) {
        const seg = y.slice(Math.max(0, o - Math.round(0.003 * RATE)), o + Math.round(SHOT_LEN[weapon] * RATE));
        clips.push(fade(seg, 0.002, SHOT_LEN[weapon] * 0.35));
      }
      if (clips.length >= WANT[kind]) break;
    }
    const names = clips.slice(0, WANT[kind]).map((c, i) => writeWav(path.join('shots', `${weapon}${label}_${i + 1}.wav`), c));
    if (names.length) manifest.samples[`shot_${weapon}${label}`] = names;
    console.log(`shot_${weapon}${label}: ${names.length} (${folder})`);
  }
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
