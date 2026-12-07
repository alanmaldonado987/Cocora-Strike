// tools/sound/compare_weapon_sounds.mjs
// Prueba de escucha y mediciones del banco de disparos: por arma un WAV estéreo con, en orden y separados por
// silencios, ANTES (banco viejo) y DESPUÉS (banco nuevo) a su volumen de juego:
//   cerca viejo | cerca nuevo | propio nuevo (con la sala estéreo del motor) | lejos viejo | lejos nuevo |
//   silenciado viejo (tono x1,22 + paso bajo 1,5 kHz) | silenciado nuevo | silenciado lejano nuevo |
//   ráfaga vieja (colas apiladas) | ráfaga nueva (cola anterior cortada)   (las dos últimas solo en automáticas)
// y una tabla de mediciones (LUFS momentáneo, LUFS 50 ms, pico verdadero, PLR, bandas) antes / después.
//
// Uso: node tools/sound/compare_weapon_sounds.mjs <carpeta shots vieja> <carpeta de salida>
//   (la vieja se saca de git, p. ej. `git archive <commit> client/assets/sounds/shots | tar -x -C <tmp>`)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from './dsp.mjs';
import { buildRoomImpulse, OWN_ROOM_SEND, SHOT_VOLUME, SHOT_SAMPLE_WEAPONS } from '../../client/js/audio/shotMix.js';
import { WEAPONS } from '../../shared/config.js';

const RATE = 48000;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOUNDS = path.join(ROOT, 'client', 'assets', 'sounds');
const [oldDir, outDir] = process.argv.slice(2);
if (!oldDir || !outDir) {
  console.error('Uso: node tools/sound/compare_weapon_sounds.mjs <carpeta shots vieja> <carpeta de salida>');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(SOUNDS, 'manifest.json'), 'utf8'));
const gainOf = (name) => D.dbToGain(manifest.gains?.[name] || 0);

function load(file) {
  if (!fs.existsSync(file)) return null;
  const { channels, rate } = D.decodeWav(fs.readFileSync(file));
  return rate === RATE ? channels[0] : D.resample(channels[0], rate, RATE);
}
const newFile = (name, i = 0) => (manifest.samples[name]?.[i] ? load(path.join(SOUNDS, manifest.samples[name][i])) : null);
const oldFile = (base) => load(path.join(oldDir, `${base}.wav`));

/** Cambio de tono como playbackRate (remuestreo antialias a una frecuencia equivalente). */
const pitched = (x, p) => (Math.abs(p - 1) < 1e-4 ? x : D.resample(x, Math.round(RATE * p), RATE));

function oldSuppressed(x) {
  // Lo que hacía el motor viejo: la misma toma x1,22 de tono, paso bajo 1500 Hz, ganancia 0,26 y un clic de ruido
  const y = D.scale(D.biquad(pitched(x, 1.22), RATE, 'lowpass', 1500), 0.26);
  const r = D.rng(5);
  const click = Float32Array.from({ length: Math.round(0.035 * RATE) }, (_, i) => (r() * 2 - 1) * 0.1 * Math.exp(-i / (0.01 * RATE)));
  return D.mixInto(y, D.biquad(click, RATE, 'bandpass', 4200, 1.2), 1);
}

function withRoom(x) {
  const [l, r] = buildRoomImpulse(RATE, 0.4, 7);
  const wl = D.convolve(x, l), wr = D.convolve(x, r);
  return [D.mixInto(x, wl, OWN_ROOM_SEND), D.mixInto(x, wr, OWN_ROOM_SEND)];
}

/** Ráfaga de n disparos cada ms; choke = cortar la cola del anterior como el motor nuevo. */
function burst(variants, ms, n, gain, jitter, choke) {
  const step = Math.round((ms / 1000) * RATE);
  const r = D.rng(9);
  let out = new Float32Array(step * n + RATE * 2);
  for (let k = 0; k < n; k++) {
    let shot = pitched(variants[k % variants.length], 1 - jitter + r() * 2 * jitter);
    if (choke && k < n - 1) {
      shot = Float32Array.from(shot);
      const a = step + Math.round(0.015 * RATE);
      for (let i = a; i < shot.length; i++) shot[i] *= Math.exp(-(i - a) / (0.03 * RATE));
    }
    out = D.mixInto(out, shot, gain, k * step);
  }
  return out;
}

const gap = () => new Float32Array(Math.round(0.6 * RATE));
const row = (label, x, gameGain = 1) => {
  if (!x) return null;
  const m = D.measure(x, RATE);
  const k = D.kWeight(x, RATE);
  const w = Math.round(0.05 * RATE);
  let acc = 0, mx = 0;
  for (let i = 0; i < k.length; i++) {
    acc += k[i] * k[i] - (i >= w ? k[i - w] * k[i - w] : 0);
    mx = Math.max(mx, acc / w);
  }
  return { label, game: m.lufs + D.gainToDb(gameGain), lufs: m.lufs, k50: -0.691 + 10 * Math.log10(mx || 1e-20), tp: m.truePeak, plr: m.plr, bands: m.bands, dur: m.duration };
};

const table = [];
for (const w of SHOT_SAMPLE_WEAPONS) {
  const oldVol = w === 'sniper' || w === 'shotgun' ? 1 : 0.85;
  const oNear = oldFile(`${w}_1`), oFar = oldFile(`${w}_far_1`);
  const nNear = newFile(`shot_${w}`), nOwn = newFile(`shot_${w}_own`), nFar = newFile(`shot_${w}_far`);
  const nSup = newFile(`shot_${w}_sup`), nSupFar = newFile(`shot_${w}_sup_far`);
  const g = (name) => SHOT_VOLUME * gainOf(name);
  const segs = [];
  const add = (x, gain = 1) => { if (x) segs.push([D.scale(x, gain), D.scale(x, gain)], [gap(), gap()]); };
  const addStereo = ([l, r], gain = 1) => segs.push([D.scale(l, gain), D.scale(r, gain)], [gap(), gap()]);
  add(oNear, oldVol);
  add(nNear, g(`shot_${w}`));
  if (nOwn) addStereo(withRoom(nOwn), g(`shot_${w}_own`));
  add(oFar, oldVol);
  add(nFar, g(`shot_${w}_far`));
  if (nSup) {
    add(oldSuppressed(oNear), 1);
    add(nSup, g(`shot_${w}_sup`));
    add(nSupFar, g(`shot_${w}_sup_far`));
  }
  const auto = WEAPONS[w]?.auto;
  if (auto && oNear && nNear) {
    const ms = WEAPONS[w].fireRateMs;
    const oldVars = [1, 2, 3, 4].map((i) => oldFile(`${w}_${i}`)).filter(Boolean);
    const newVars = (manifest.samples[`shot_${w}`] || []).map((_, i) => newFile(`shot_${w}`, i));
    add(burst(oldVars, ms, 10, oldVol, 0.04, false));
    add(burst(newVars, ms, 10, g(`shot_${w}`), 0.018, true));
  }
  // Mismo factor para todo el archivo: se conservan los niveles relativos (antes/después) y nada recorta
  const n = segs.reduce((s, [l]) => s + l.length, 0);
  const L = new Float32Array(n), R = new Float32Array(n);
  let o = 0;
  for (const [l, r] of segs) { L.set(l, o); R.set(r, o); o += l.length; }
  const pk = Math.max(D.peakAbs(L), D.peakAbs(R), 1e-9);
  const s = pk > 0.89 ? 0.89 / pk : 1;
  fs.writeFileSync(path.join(outDir, `${w}_antes_despues.wav`), D.encodeWav16([D.scale(L, s), D.scale(R, s)], RATE));
  table.push({
    weapon: w,
    rows: [row('cerca antes', oNear, oldVol), row('cerca después', nNear, g(`shot_${w}`)), row('propio después', nOwn, g(`shot_${w}_own`)),
      row('lejos antes', oFar, oldVol), row('lejos después', nFar, g(`shot_${w}_far`)),
      row('silenciado antes', oNear && nSup ? oldSuppressed(oNear) : null, 1), row('silenciado después', nSup, g(`shot_${w}_sup`)),
      row('silenciado lejos después', nSupFar, g(`shot_${w}_sup_far`))].filter(Boolean)
  });
  console.log(`${w}: ${path.join(outDir, `${w}_antes_despues.wav`)}`);
}

const pct = (b) => b.map((v) => Math.round(v * 100)).join(' / ');
let md = '| Arma | Toma | LUFS-M en juego* | LUFS-M máx | LUFS 50 ms | Pico (dBTP) | PLR (dB) | Bandas % (<150 / 150-500 / 0,5-2k / 2-6k / >6k) | Dur. (s) |\n|---|---|---|---|---|---|---|---|---|\n';
for (const { weapon, rows } of table) {
  for (const r of rows) {
    md += `| ${weapon} | ${r.label} | ${r.game.toFixed(1)} | ${r.lufs.toFixed(1)} | ${r.k50.toFixed(1)} | ${r.tp.toFixed(1)} | ${r.plr.toFixed(1)} | ${pct(r.bands)} | ${r.dur.toFixed(2)} |\n`;
  }
}
md += '\n*LUFS-M en juego: con el volumen del motor (antes 0,85 o 1,0; después SHOT_VOLUME y la ganancia del manifiesto), sin compresor.\n';
fs.writeFileSync(path.join(outDir, 'mediciones.md'), md);
fs.writeFileSync(path.join(outDir, 'mediciones.json'), JSON.stringify(table, null, 1));
console.log(`tabla: ${path.join(outDir, 'mediciones.md')}`);
