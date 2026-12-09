// tools/sound/render_sfx_mix.mjs
// Mediciones y prueba de escucha de los efectos A LA SALIDA DEL MOTOR: el SoundEngine real (el de ANTES, sacado de git,
// y el de AHORA) renderiza cada escena en un OfflineAudioContext de Chromium (Playwright), con todo su camino: volumen,
// distancia, retardo, paneo, buses con compresor y limitador final.
//
// Salidas en <carpeta de salida>:
//   escenas.wav           estéreo a nivel de juego: cada escena ANTES | AHORA (si el motor de antes la tiene), 0,5 s entre
//   mediciones.md / .json LUFS-M (BS.1770 estéreo), pico verdadero y, en las escenas de enmascaramiento, cuánto bajan
//                         los pasos propios y un disparo enemigo por la dinámica (compresores y limitador) al estallar
//                         una explosión cerca
//
// Uso: node tools/sound/render_sfx_mix.mjs <carpeta de salida> [--antes <commit>] [--puerto 3114]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import * as D from './dsp.mjs';

const RATE = 48000;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const outDir = args.find((a, i) => !a.startsWith('--') && !['--antes', '--puerto'].includes(args[i - 1]));
const oldCommit = opt('--antes', '74c720a');
const PORT = Number(opt('--puerto', 3114));
if (!outDir) {
  console.error('Uso: node tools/sound/render_sfx_mix.mjs <carpeta de salida> [--antes <commit>] [--puerto 3114]');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const oldRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cocora-sfx-antes-'));
execSync(`git archive ${oldCommit} client/js/audio client/assets/sounds shared | tar -x -C "${oldRoot}"`, { cwd: ROOT, shell: 'bash' });

const TYPES = { '.js': 'text/javascript', '.json': 'application/json', '.wav': 'audio/wav', '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
/** Un servidor: /antes/* desde el commit viejo, /ahora/* desde el árbol actual (/shared en cada uno). */
function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end('<!doctype html><title>mezcla</title>');
    }
    const m = url.match(/^\/(antes|ahora)(\/.*)$/);
    if (m) {
      const root = m[1] === 'antes' ? oldRoot : ROOT;
      const rel = m[2];
      const file = rel.startsWith('/shared/') ? path.join(root, rel) : path.join(root, 'client', rel);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
        return fs.createReadStream(file).pipe(res);
      }
    }
    // Los módulos piden /shared/... con ruta absoluta: se sirven del árbol actual (igual en los dos)
    if (url.startsWith('/shared/')) {
      const file = path.join(ROOT, url);
      if (fs.existsSync(file)) {
        res.writeHead(200, { 'content-type': 'text/javascript' });
        return fs.createReadStream(file).pipe(res);
      }
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
}

// ==================== RENDER EN EL NAVEGADOR ====================

/* global window, OfflineAudioContext */
/** Corre en la página: motor real (de /antes o /ahora), banco precargado, eventos deterministas. */
const PAGE_RENDER = async ({ base, scenes }) => {
  const R = 48000;
  // El motor importa /shared/... con ruta absoluta; el suyo propio por ruta relativa a /antes o /ahora
  const mod = await import(`${base}/js/audio/audio.js`);
  const shot = await import(`${base}/js/audio/shotMix.js`).catch(() => null);
  window.__banks ??= {};
  if (!window.__banks[base]) {
    const manifest = await (await fetch(`${base}/assets/sounds/manifest.json`)).json();
    const dec = new OfflineAudioContext(1, 1, R);
    const samples = new Map();
    await Promise.all(Object.entries(manifest.samples).map(async ([name, files]) => {
      if (/^(amb_|music)/.test(name)) return;
      const bufs = [];
      for (const f of files) {
        try {
          bufs.push(await dec.decodeAudioData(await (await fetch(`${base}/assets/sounds/${f}`)).arrayBuffer()));
        } catch {
          // ignorar
        }
      }
      if (bufs.length) samples.set(name, bufs);
    }));
    for (const [alias, target] of Object.entries(manifest.aliases || {})) if (samples.has(target)) samples.set(alias, samples.get(target));
    const gains = new Map(Object.entries(manifest.gains || {}).map(([k, db]) => [k, 10 ** (db / 20)]));
    window.__banks[base] = { samples, gains };
  }
  const bank = window.__banks[base];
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
    const e = new mod.SoundEngine();
    e.musicWanted = false;
    e._sampleBankPromise = Promise.resolve();
    // Se guardan los compresores para poder anularlos (medir lo que baja la dinámica)
    const comps = [];
    const origDyn = e._dynamics;
    e._dynamics = function (settings, dst, post = 1) {
      const c = origDyn.call(this, settings, dst, post);
      if (c && c.ratio) comps.push({ c, settings });
      return c;
    };
    e.init(ctx);
    e.samples = bank.samples;
    e.sampleGains = bank.gains;
    e.loops = new Map();
    if (sc.bypass && shot) {
      for (const { c, settings } of comps) {
        c.ratio.value = 1;
        c.threshold.value = 0;
        c.knee.value = 0;
        if (c._trim) c._trim.gain.value *= shot.compressorMakeupGain(settings);
      }
    }
    const byTime = new Map();
    for (const ev of sc.events) {
      const t = Math.round((ev.t * R) / 128) * 128 / R;
      if (!byTime.has(t)) byTime.set(t, []);
      byTime.get(t).push(ev);
    }
    let missing = 0;
    for (const [t, evs] of byTime) {
      ctx.suspend(t).then(() => {
        for (const ev of evs) {
          const orig = Math.random;
          Math.random = rng(ev.seed || 1);
          try {
            if (ev.listener) e.updateListener(...ev.listener);
            if (typeof e[ev.call] === 'function') e[ev.call](...ev.args);
            else missing++;
          } finally {
            Math.random = orig;
          }
        }
        ctx.resume();
      });
    }
    const buf = await ctx.startRendering();
    out.push({ name: sc.name, missing, l: enc(buf.getChannelData(0)), r: enc(buf.getChannelData(1)) });
  }
  return out;
};

const dec64 = (s) => new Float32Array(Uint8Array.from(Buffer.from(s, 'base64')).buffer);

// ==================== ESCENAS ====================

const L0 = [0, 1.6, 0, 0]; // oyente en el origen mirando a +Z
const at = (x, z, y = 0) => ({ x, y, z });
const ev = (t, call, argsList, seed = 1, listener = null) => ({ t, call, args: argsList, seed, listener });

function explosionScene(name, dist, type, kind = 'frag', r = 6.5, secs = 5) {
  return { name, secs, events: [ev(0, 'updateListener', L0), ev(0.05, 'playExplosion', [dist, { type, kind, r, ...at(dist * 0.5, dist * 0.866) }], 3)] };
}
function engineScene(name, type, dist, speeds, load, secs = 3) {
  const evs = [ev(0, 'updateListener', L0)];
  for (let i = 0; i * (1 / 30) < secs - 0.3; i++) {
    const s = speeds(i / 30);
    evs.push(ev(i / 30, 'updateVehicleEngine', ['v1', type, s, load, at(dist, 0, type === 'helicopter' ? 20 : 0)], i + 1));
  }
  return { name, secs, events: evs };
}
/** Pasos propios cada 0,5 s (el oyente camina) con una explosión a 10 m en t = 1 s y un disparo enemigo a 30 m. */
function maskScene(withBoom) {
  const evs = [ev(0, 'updateListener', L0)];
  for (let k = 0; k < 7; k++) evs.push(ev(0.25 + k * 0.5, 'playFootstep', ['grass', false], 20 + k));
  evs.push(ev(1.4, 'playShot', ['assault_rifle', 30, at(15, 26)], 7));
  if (withBoom) evs.push(ev(1.0, 'playExplosion', [10, { type: 'v2:granada-fragmentacion', kind: 'frag', r: 6.5, ...at(6, 8) }], 3));
  return { name: withBoom ? 'pasos + granada 10 m + enemigo 30 m' : 'pasos + enemigo 30 m (sin explosión)', secs: 4, events: evs };
}

const SCENES = [
  // Referencias de la fase 1
  { name: 'referencia: disparo propio M4', secs: 1.6, events: [ev(0, 'updateListener', L0), ev(0.05, 'playShot', ['assault_rifle', 0, null], 2)] },
  { name: 'referencia: M4 enemigo a 10 m', secs: 1.6, events: [ev(0, 'updateListener', L0), ev(0.05, 'playShot', ['assault_rifle', 10, at(5, 8.66)], 2)] },
  // Explosiones
  explosionScene('granada a 10 m', 10, 'v2:granada-fragmentacion'),
  explosionScene('granada a 30 m', 30, 'v2:granada-fragmentacion'),
  explosionScene('granada a 60 m', 60, 'v2:granada-fragmentacion'),
  explosionScene('granada a 120 m', 120, 'v2:granada-fragmentacion'),
  explosionScene('granada a 300 m', 300, 'v2:granada-fragmentacion', 'frag', 6.5, 6),
  explosionScene('granada a 600 m', 600, 'v2:granada-fragmentacion', 'frag', 6.5, 7),
  explosionScene('C4 a 15 m', 15, 'v2:bomba-mochila', 'frag', 9),
  explosionScene('Claymore a 8 m', 8, 'glb:landmine', 'mine', 6),
  explosionScene('cohete a 20 m', 20, 'rocket', 'frag', 5.5),
  explosionScene('mortero a 30 m', 30, 'mortar', 'frag', 7),
  explosionScene('tatuco a 30 m', 30, 'tatuco', 'frag', 6),
  explosionScene('aturdidora a 10 m', 10, 'v2:granada-aturdidora', 'stun', 10, 3),
  explosionScene('aturdidora a 160 m', 160, 'v2:granada-aturdidora', 'stun', 10, 3),
  explosionScene('vehículo a 20 m', 20, 'vehicle', 'frag', 6.5),
  // Lanzadores (propios)
  { name: 'RPG propio', secs: 3, events: [ev(0, 'updateListener', L0), ev(0.05, 'playShot', ['rocket_launcher', 0, null], 2)] },
  { name: 'mortero propio', secs: 2.5, events: [ev(0, 'updateListener', L0), ev(0.05, 'playShot', ['mortar_60mm', 0, null], 2)] },
  // Impactos, pasadas, vainas, mecanismo, recargas
  { name: 'impactos a 6 m: tierra, piedra, madera, metal, agua, vidrio, carne', secs: 4.2, events: [ev(0, 'updateListener', L0),
    ...[{ terrain: 'grass' }, { tag: 'wall' }, { tag: 'tree_trunk' }, { tag: 'roof' }, { terrain: 'water' }, { tag: 'window' }, { flesh: true }]
      .map((h, i) => ev(0.05 + i * 0.6, 'playBulletImpact', ['assault_rifle', at(3, 5.2), h], 40 + i))] },
  { name: 'pasada de bala a 1 m (M4) y de pistola', secs: 1.4, events: [ev(0, 'updateListener', L0),
    ev(0.05, 'playBulletFlyby', ['assault_rifle', at(1, 80, 1.6), at(1, -40, 1.6)], 5), ev(0.7, 'playBulletFlyby', ['pistol', at(-1, 30, 1.6), at(-1, -20, 1.6)], 6)] },
  { name: 'disparo propio de pistola sobre piedra (con vaina)', secs: 1.6, events: [ev(0, 'updateListener', L0), ev(0.01, 'playFootstep', ['stone', false], 4), ev(0.3, 'playShot', ['pistol', 0, null], 2)] },
  { name: 'escopeta propia (bombeo + cartucho)', secs: 1.8, events: [ev(0, 'updateListener', L0), ev(0.05, 'playShot', ['shotgun', 0, null], 2)] },
  { name: 'recarga M4 en vacío', secs: 2.4, events: [ev(0, 'updateListener', L0), ev(0.05, 'playReload', ['assault_rifle', { kind: 'empty', durationMs: 2000, inserts: [{ at: 0.54, rounds: 30 }], shells: 0, pump: false, startFrac: 0, endFrac: 1 }], 2)] },
  { name: 'recarga M2', secs: 3.4, events: [ev(0, 'updateListener', L0), ev(0.05, 'playReload', ['hmg_m2', null], 2)] },
  { name: 'machete: corte y golpe a un enemigo', secs: 1.2, events: [ev(0, 'updateListener', L0), ev(0.05, 'playShot', ['fists', 0, null], 2), ev(0.25, 'playBulletImpact', ['fists', at(0.4, 1), { flesh: true }], 3)] },
  // Pasos
  { name: 'pasos propios caminando: pasto, piedra, madera, chapa', secs: 2.4, events: [ev(0, 'updateListener', L0),
    ...['grass', 'stone', 'wood', 'metal'].map((s, i) => ev(0.1 + i * 0.55, 'playFootstep', [s, false], 30 + i))] },
  { name: 'pasos propios corriendo en pasto', secs: 1.6, events: [ev(0, 'updateListener', L0), ...[0, 1, 2, 3].map((k) => ev(0.1 + k * 0.33, 'playFootstep', ['grass', true], 50 + k))] },
  // Vehículos
  engineScene('Hummer acelerando a 8 m', 'hummer', 8, (t) => t * 6, 1),
  engineScene('Hummer en ralentí a 8 m', 'hummer', 8, () => 0, 0.15),
  engineScene('moto acelerando a 8 m', 'moto', 8, (t) => t * 7, 1),
  engineScene('helicóptero a 40 m', 'helicopter', 40, () => 0, 1),
  engineScene('helicóptero a 150 m', 'helicopter', 150, () => 0, 1),
  { name: 'derrape, frenada y choque a 10 m', secs: 3.4, events: [ev(0, 'updateListener', L0), ev(0.05, 'playSkid', [1, 10, at(5, 8.66)], 2), ev(1.2, 'playVehicleCrash', [14, 10, at(5, 8.66)], 3)] },
  // Explosivos, curación, interfaz
  { name: 'anilla y cuchara, detonador', secs: 1.4, events: [ev(0, 'updateListener', L0), ev(0.05, 'playGrenadePin', [], 2), ev(0.8, 'playDetonatorClick', [], 3)] },
  { name: 'botiquín (2 s)', secs: 2.4, events: [ev(0, 'updateListener', L0), ev(0.05, 'playBandagingStart', ['medkit', 2000], 2)] },
  { name: 'marca de impacto y tiro a la cabeza', secs: 0.9, events: [ev(0, 'updateListener', L0), ev(0.05, 'playHitmarker', [false], 2), ev(0.45, 'playHitmarker', [true], 3)] },
  maskScene(true),
  maskScene(false)
];

// ==================== MEDIDAS ====================

function measureStereo(l, r, t0 = 0, t1 = Infinity) {
  const a = Math.round(t0 * RATE), b = Math.min(l.length, Math.round(t1 * RATE));
  const L = l.subarray(a, b), Rr = r.subarray(a, b);
  const { momentaryMax } = D.loudness([L, Rr], RATE);
  return { lufs: momentaryMax, tp: Math.max(D.truePeakDb(L, RATE), D.truePeakDb(Rr, RATE)) };
}
/** Ventana (s) del paso que cae justo después de la explosión (t = 1,25 s) y del disparo enemigo (1,4 s). */
const STEP_WIN = [1.25, 1.4];
function rmsDb(x, t0, t1) {
  let s = 0;
  const a = Math.round(t0 * RATE), b = Math.round(t1 * RATE);
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return 10 * Math.log10(s / Math.max(1, b - a) + 1e-20);
}

async function main() {
  const server = await serve();
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' });
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('[página]', e.message));
    await page.goto(`http://127.0.0.1:${PORT}/`);
    const render = async (base, scenes) => {
      const res = [];
      for (let i = 0; i < scenes.length; i += 4) res.push(...(await page.evaluate(PAGE_RENDER, { base, scenes: scenes.slice(i, i + 4) })));
      return res.map((r) => ({ ...r, l: dec64(r.l), r: dec64(r.r) }));
    };
    const now = await render('/ahora', SCENES);
    const before = await render('/antes', SCENES);
    // Enmascaramiento: misma escena con la dinámica anulada (lo que baje es culpa de compresores/limitador)
    const maskOn = now.find((s) => s.name.startsWith('pasos + granada'));
    const [maskOff] = await render('/ahora', [{ ...maskScene(true), bypass: true }]);
    const duckDb = rmsDb(maskOn.l, ...STEP_WIN) - rmsDb(maskOff.l, ...STEP_WIN);
    const [maskOldOn] = before.filter((s) => s.name.startsWith('pasos + granada'));
    const [maskOldOff] = await render('/antes', [{ ...maskScene(true), bypass: true }]);
    const duckOldDb = rmsDb(maskOldOn.l, ...STEP_WIN) - rmsDb(maskOldOff.l, ...STEP_WIN);

    const rows = [];
    const gap = new Float32Array(Math.round(0.5 * RATE));
    const outL = [], outR = [];
    SCENES.forEach((sc, i) => {
      const a = before[i], b = now[i];
      const ma = a.missing ? null : measureStereo(a.l, a.r);
      const mb = measureStereo(b.l, b.r);
      rows.push({ escena: sc.name, antes: ma && { lufs: +ma.lufs.toFixed(1), tp: +ma.tp.toFixed(1) }, ahora: { lufs: +mb.lufs.toFixed(1), tp: +mb.tp.toFixed(1) } });
      if (!a.missing) outL.push(a.l, gap), outR.push(a.r, gap);
      outL.push(b.l, gap, gap), outR.push(b.r, gap, gap);
    });
    const cat = (list) => {
      const n = list.reduce((s, x) => s + x.length, 0);
      const y = new Float32Array(n);
      let o = 0;
      for (const x of list) y.set(x, o), (o += x.length);
      return y;
    };
    fs.writeFileSync(path.join(outDir, 'escenas.wav'), D.encodeWav16([cat(outL), cat(outR)], RATE));
    const md = [
      '# Efectos a la salida del motor (ANTES = ' + oldCommit + ', AHORA = árbol actual)',
      '',
      'LUFS-M = BS.1770 momentáneo máx. (estéreo); pico = pico verdadero (dBTP). "—": el motor de antes no tenía ese sonido.',
      '',
      '| Escena | ANTES LUFS-M | ANTES pico | AHORA LUFS-M | AHORA pico |',
      '|---|---|---|---|---|',
      ...rows.map((r) => `| ${r.escena} | ${r.antes ? r.antes.lufs : '—'} | ${r.antes ? r.antes.tp : '—'} | ${r.ahora.lufs} | ${r.ahora.tp} |`),
      '',
      `Enmascaramiento por la dinámica: el paso propio que cae 0,25 s después de una granada a 10 m baja ${duckDb.toFixed(1)} dB ` +
        `por compresores y limitador (antes: ${duckOldDb.toFixed(1)} dB).`
    ].join('\n');
    fs.writeFileSync(path.join(outDir, 'mediciones.md'), md + '\n');
    fs.writeFileSync(path.join(outDir, 'mediciones.json'), JSON.stringify({ rows, duckDb, duckOldDb }, null, 1));
    console.log(md);
  } finally {
    await browser?.close();
    server.close();
    fs.rmSync(oldRoot, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
