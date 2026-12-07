// tools/sound/compare_weapon_sounds.mjs
// Prueba de escucha y mediciones del banco de disparos A LA SALIDA DEL MOTOR: el SoundEngine real del juego (el de
// ANTES, sacado de git, y el de AHORA) renderiza cada escena en un OfflineAudioContext de Chromium (Playwright), con
// todo su camino: volumen, distancia, paneo, sala del disparo propio, compresor del bus de disparos, limitador final.
//
// Salidas en <carpeta de salida>:
//   <arma>_antes_despues.wav  estéreo a nivel de juego, con 0,5 s entre tramos:
//       cerca 10 m ANTES | AHORA · propio ANTES | AHORA · lejos 61 m ANTES | AHORA ·
//       [silenciador] 10 m ANTES | AHORA | lejos 31 m AHORA · [automáticas] ráfaga propia de 2 s ANTES | AHORA
//   mediciones.md / .json     LUFS-M (BS.1770, estéreo), pico verdadero, PLR y reducción del compresor del bus
//                             (misma escena con el compresor anulado), por arma y escena; ráfaga propia + enemigo
//   calibracion_sugerida.json correcciones (dB) para tools/sound/mixCalibration.json: que cada arma suene según su
//                             tipo y cada perspectiva con su desfase, medido DESPUÉS del bus
//
// Uso: node tools/sound/compare_weapon_sounds.mjs <carpeta de salida> [--antes <commit>]   (por defecto eca7f5b)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import * as D from './dsp.mjs';
import { SHOT_SAMPLE_WEAPONS } from '../../client/js/audio/shotMix.js';
import { LOUDNESS_TIER, PERSPECTIVE_OFFSET_DB, WEAPON_SOUNDS } from './weaponSources.mjs';
import { SUPPRESSIBLE_WEAPONS, SUPPRESSED_MAX_HEAR } from '../../shared/suppressor.js';
import { WEAPONS } from '../../shared/config.js';

const RATE = 48000;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const outDir = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--antes');
const oldCommit = args.includes('--antes') ? args[args.indexOf('--antes') + 1] : 'eca7f5b';
if (!outDir) {
  console.error('Uso: node tools/sound/compare_weapon_sounds.mjs <carpeta de salida> [--antes <commit>]');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

// ==================== SERVIDORES ESTÁTICOS (antes / ahora) ====================

const oldRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cocora-sonido-antes-'));
execSync(`git archive ${oldCommit} client/js/audio client/assets/sounds/manifest.json client/assets/sounds/shots shared | tar -x -C "${oldRoot}"`, {
  cwd: ROOT,
  shell: 'bash'
});

const TYPES = { '.js': 'text/javascript', '.json': 'application/json', '.wav': 'audio/wav', '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.html': 'text/html' };
/** Sirve /shared/* y el resto desde client/, buscando en cada raíz por orden (lo viejo cae a lo actual si falta). */
function serve(roots) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end('<!doctype html><title>mezcla</title>');
    }
    for (const root of roots) {
      const file = url.startsWith('/shared/') ? path.join(root, url) : path.join(root, 'client', url);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
        return fs.createReadStream(file).pipe(res);
      }
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ==================== RENDER EN EL NAVEGADOR ====================

/* global window, OfflineAudioContext -- PAGE_RENDER corre en el navegador (page.evaluate) */
/** Corre en la página: motor real, muestras de disparo precargadas, eventos deterministas (Math.random con semilla). */
const PAGE_RENDER = async ({ scenes }) => {
  const { SoundEngine } = await import('/js/audio/audio.js');
  const R = 48000;
  if (!window.__bank) {
    const manifest = await (await fetch('/assets/sounds/manifest.json')).json();
    const dec = new OfflineAudioContext(1, 1, R);
    const samples = new Map();
    for (const [name, files] of Object.entries(manifest.samples)) {
      if (!name.startsWith('shot_')) continue;
      const bufs = [];
      for (const f of files) bufs.push(await dec.decodeAudioData(await (await fetch('/assets/sounds/' + f)).arrayBuffer()));
      samples.set(name, bufs);
    }
    const gains = new Map(Object.entries(manifest.gains || {}).map(([k, db]) => [k, 10 ** (db / 20)]));
    window.__bank = { samples, gains };
  }
  const rng = (seed) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const enc = (f) => {
    const u8 = new Uint8Array(f.buffer);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const out = [];
  for (const sc of scenes) {
    const ctx = new OfflineAudioContext(2, Math.round(R * sc.secs), R);
    const e = new SoundEngine();
    e.musicWanted = false;
    e._sampleBankPromise = Promise.resolve();
    e.init(ctx);
    e.samples = window.__bank.samples;
    e.sampleGains = window.__bank.gains;
    e.loops = new Map();
    if (sc.bypass && e._shotComp) {
      // Compresor anulado (ratio 1, sin compensación) con la misma ganancia de recuperación
      const c = e._shotComp;
      c.ratio.value = 1;
      c.threshold.value = 0;
      c.knee.value = 0;
      c._trim.gain.value = c._trim.gain.value * sc.bypassTrim;
    }
    const byTime = new Map();
    for (const ev of sc.events) {
      const t = Math.round(ev.t * R / 128) * 128 / R; // cuantos de 128 muestras: un solo suspend por instante
      if (!byTime.has(t)) byTime.set(t, []);
      byTime.get(t).push(ev);
    }
    for (const [t, evs] of byTime) {
      ctx.suspend(t).then(() => {
        for (const ev of evs) {
          const orig = Math.random;
          Math.random = rng(ev.seed);
          try {
            e.playShot(...ev.args);
          } finally {
            Math.random = orig;
          }
        }
        ctx.resume();
      });
    }
    const buf = await ctx.startRendering();
    out.push({ L: enc(buf.getChannelData(0)), R: enc(buf.getChannelData(1)) });
  }
  return out;
};

const decodeB64 = (s) => {
  const b = Buffer.from(s, 'base64');
  return new Float32Array(b.buffer, b.byteOffset, b.length / 4).slice();
};

async function render(page, scenes) {
  const res = [];
  for (let i = 0; i < scenes.length; i += 8) {
    const part = await page.evaluate(PAGE_RENDER, { scenes: scenes.slice(i, i + 8) });
    for (const r of part) res.push([decodeB64(r.L), decodeB64(r.R)]);
  }
  return res;
}

// ==================== ESCENAS ====================

const at = (d) => ({ x: d * 0.1, y: 0, z: d }); // casi de frente (paneo ~0,1), como un enemigo delante
let seedN = 1;
const ev = (t, ...a) => ({ t, args: a, seed: 1000 + (seedN++) * 7919 });
const shot = (w, d, sup = false, secs = 2.4) => ({ secs, events: [ev(0.05, w, d, d ? at(d) : null, sup)] });
function burstScene(w, enemy) {
  const ms = WEAPONS[w].fireRateMs;
  const events = [];
  for (let t = 0.05; t < 2.05; t += ms / 1000) events.push({ t, args: [w, 0, null, false], seed: Math.round(t * 1e4) });
  if (enemy) events.push({ t: 1.0, args: ['assault_rifle', 30, at(30), false], seed: 4242 });
  return { secs: 4, events };
}
const enemyOnly = () => ({ secs: 4, events: [{ t: 1.0, args: ['assault_rifle', 30, at(30), false], seed: 4242 }] });

const lufsOf = ([l, r]) => D.loudness([l, r], RATE).momentaryMax;
const tpOf = ([l, r]) => Math.max(D.truePeakDb(l, RATE), D.truePeakDb(r, RATE));
const atten = (d, maxHear) => 40 * Math.log10(Math.max(0.03, 1 - d / maxHear));

async function main() {
  const [oldSrv, newSrv] = await Promise.all([serve([oldRoot, ROOT]), serve([ROOT])]);
  let browser = null;
  try {
    browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' }); // como playwright.config.js
    const oldPage = await browser.newPage();
    const newPage = await browser.newPage();
    await oldPage.goto(`http://127.0.0.1:${oldSrv.address().port}/`);
    await newPage.goto(`http://127.0.0.1:${newSrv.address().port}/`);
    const bypassTrim = await newPage.evaluate(async () => {
      const m = await import('/js/audio/shotMix.js');
      return m.compressorMakeupGain(m.WEAPON_BUS_COMPRESSOR); // con ratio 1 el nodo no compensa: se devuelve aquí
    });

    const rows = [];
    const calib = {};
    const nearRef = [];
    const listen = {};
    for (const w of SHOT_SAMPLE_WEAPONS) {
      const sup = SUPPRESSIBLE_WEAPONS.includes(w);
      const auto = WEAPONS[w]?.auto;
      const names = ['cerca 10 m', 'propio', 'cerca 59 m', 'lejos 61 m'];
      const scenes = [shot(w, 10), shot(w, 0), shot(w, 59), shot(w, 61)];
      if (sup) {
        names.push('silenciado 10 m', 'silenciado 29 m', 'silenciado lejos 31 m');
        scenes.push(shot(w, 10, true), shot(w, 29, true), shot(w, 31, true));
      }
      if (auto) { names.push('ráfaga propia 2 s'); scenes.push(burstScene(w, false)); }
      const now = await render(newPage, scenes);
      const bypass = await render(newPage, scenes.map((s) => ({ ...s, bypass: true, bypassTrim })));
      const oldNames = ['cerca 10 m', 'propio', 'lejos 61 m', ...(sup ? ['silenciado 10 m'] : []), ...(auto ? ['ráfaga propia 2 s'] : [])];
      const oldScenes = oldNames.map((n) => scenes[names.indexOf(n)]);
      const before = await render(oldPage, oldScenes);
      const m = {};
      names.forEach((n, i) => {
        const l = lufsOf(now[i]);
        m[n] = { lufs: l, tp: tpOf(now[i]), gr: lufsOf(bypass[i]) - l, grPeak: tpOf(bypass[i]) - tpOf(now[i]) };
        const j = oldNames.indexOf(n);
        if (j >= 0) m[n].antes = { lufs: lufsOf(before[j]), tp: tpOf(before[j]) };
        if (n === 'cerca 10 m') m[n].bands = D.bandShares(now[i][0].subarray(0, RATE / 2), RATE);
      });
      rows.push({ weapon: w, m });
      nearRef.push({ w, v: m['cerca 10 m'].lufs - LOUDNESS_TIER[WEAPON_SOUNDS[w].tier] - atten(10, w === 'sniper' ? 380 : 220) });
      listen[w] = { names, now, oldNames, before };
    }

    // Calibración: cada arma según su tipo (mediana común) y cada perspectiva con su desfase, a la salida del bus
    const sorted = nearRef.map((r) => r.v).sort((a, b) => a - b);
    const K = sorted[Math.floor(sorted.length / 2)];
    const old = fs.existsSync(path.join(ROOT, 'tools', 'sound', 'mixCalibration.json'))
      ? JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'sound', 'mixCalibration.json'), 'utf8')) : {};
    const devs = {};
    for (const { weapon: w, m } of rows) {
      const tier = LOUDNESS_TIER[WEAPON_SOUNDS[w].tier];
      const maxHear = w === 'sniper' ? 380 : 220;
      const supHear = w === 'sniper' ? SUPPRESSED_MAX_HEAR * 1.3 : SUPPRESSED_MAX_HEAR;
      devs[`shot_${w}`] = m['cerca 10 m'].lufs - (tier + K + atten(10, maxHear));
      // El propio no pasa por el paneo (mono en los dos canales): +3 dB frente a un disparo ajeno de frente
      devs[`shot_${w}_own`] = m.propio.lufs - (tier + K + PERSPECTIVE_OFFSET_DB.own + 3);
      devs[`shot_${w}_far`] = m['lejos 61 m'].lufs - m['cerca 59 m'].lufs; // sin salto al cambiar de toma
      if (m['silenciado 10 m']) {
        devs[`shot_${w}_sup`] = m['silenciado 10 m'].lufs - (tier + K + PERSPECTIVE_OFFSET_DB.sup + atten(10, supHear));
        devs[`shot_${w}_sup_far`] = m['silenciado lejos 31 m'].lufs - m['silenciado 29 m'].lufs;
      }
    }
    for (const [k, d] of Object.entries(devs)) {
      const v = Math.round(((old[k] || 0) - d) * 10) / 10;
      if (Math.abs(v) >= 0.1) calib[k] = v;
    }
    fs.writeFileSync(path.join(outDir, 'calibracion_sugerida.json'), JSON.stringify(calib, null, 1) + '\n');

    // Ráfaga propia de AK + disparo enemigo (M4 a 30 m): ¿cuánto lo tapa el compresor?
    const duck = await render(newPage, [burstScene('rifle', true), burstScene('rifle', false), enemyOnly()]);
    const duckOld = await render(oldPage, [burstScene('rifle', true), burstScene('rifle', false), enemyOnly()]);
    const enemyLevel = ([a, b, c]) => {
      const diff = [a[0].map((v, i) => v - b[0][i]), a[1].map((v, i) => v - b[1][i])];
      const seg = (x) => x.map((ch) => ch.subarray(RATE * 0.9, RATE * 2.5));
      return { mixed: lufsOf(seg(diff)), alone: lufsOf(seg(c)) };
    };
    const dn = enemyLevel(duck), dOld = enemyLevel(duckOld);

    // WAV de escucha por arma
    const gap = () => new Float32Array(RATE / 2);
    const trim = ([l, r]) => {
      let n = l.length;
      while (n > RATE * 0.3 && Math.abs(l[n - 1]) < 3e-5 && Math.abs(r[n - 1]) < 3e-5) n--;
      return [l.subarray(0, n), r.subarray(0, n)];
    };
    for (const w of SHOT_SAMPLE_WEAPONS) {
      const { names, now, oldNames, before } = listen[w];
      const order = [['cerca 10 m', 1, 1], ['propio', 1, 1], ['lejos 61 m', 1, 1], ['silenciado 10 m', 1, 1], ['silenciado lejos 31 m', 0, 1], ['ráfaga propia 2 s', 1, 1]];
      const segs = [];
      for (const [n, hasOld] of order) {
        const j = oldNames.indexOf(n), i = names.indexOf(n);
        if (hasOld && j >= 0) segs.push(trim(before[j]), [gap(), gap()]);
        if (i >= 0) segs.push(trim(now[i]), [gap(), gap()]);
      }
      const len = segs.reduce((s, [l]) => s + l.length, 0);
      const L = new Float32Array(len), R2 = new Float32Array(len);
      let o = 0;
      for (const [l, r] of segs) { L.set(l, o); R2.set(r, o); o += l.length; }
      fs.writeFileSync(path.join(outDir, `${w}_antes_despues.wav`), D.encodeWav16([L, R2], RATE));
    }

    const f1 = (v) => (v === undefined ? '—' : v.toFixed(1));
    let md = `Medido a la salida del motor (OfflineAudioContext de Chromium, compresor del bus de disparos y limitador incluidos).\n`;
    md += `LUFS-M = BS.1770 momentáneo máx. (estéreo). Red. bus = LUFS con el compresor anulado menos con él (pico: dB de pico).\n\n`;
    md += '| Arma | Escena | ANTES LUFS-M | ANTES pico dBTP | AHORA LUFS-M | AHORA pico dBTP | AHORA PLR | Red. bus LUFS / pico (dB) |\n|---|---|---|---|---|---|---|---|\n';
    for (const { weapon, m } of rows) {
      for (const [n, v] of Object.entries(m)) {
        md += `| ${weapon} | ${n} | ${f1(v.antes?.lufs)} | ${f1(v.antes?.tp)} | ${f1(v.lufs)} | ${f1(v.tp)} | ${f1(v.tp - v.lufs)} | ${f1(v.gr)} / ${f1(v.grPeak)} |\n`;
      }
    }
    md += '\nBandas (cerca 10 m, primeros 0,5 s, canal izq.): % <150 / 150-500 / 0,5-2k / 2-6k / >6k\n\n';
    for (const { weapon, m } of rows) md += `- ${weapon}: ${m['cerca 10 m'].bands.map((b) => Math.round(b * 100)).join(' / ')}\n`;
    md += `\nRáfaga propia de AK (2 s) + M4 enemigo a 30 m a t = 1 s: el enemigo suena a ${dn.mixed.toFixed(1)} LUFS-M con la ráfaga y ${dn.alone.toFixed(1)} solo → `;
    md += `${(dn.alone - dn.mixed).toFixed(1)} dB tapado por el compresor/limitador (antes: ${(dOld.alone - dOld.mixed).toFixed(1)} dB).\n`;
    md += `\nDesviaciones respecto al objetivo tras el bus (dB, + = más fuerte de lo previsto): ${Object.entries(devs).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}\n`;
    fs.writeFileSync(path.join(outDir, 'mediciones.md'), md);
    fs.writeFileSync(path.join(outDir, 'mediciones.json'), JSON.stringify({ rows, duck: { ahora: dn, antes: dOld }, devs, K }, null, 1));
    console.log(md);
  } finally {
    await browser?.close();
    oldSrv.close();
    newSrv.close();
    fs.rmSync(oldRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
