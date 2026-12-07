// tools/sound/measure_audio_boot.mjs
// Costo de arranque del banco de sonidos en Chrome por el camino real de GPU (ANGLE/D3D11, como el juego): cuánto
// tarda en bajar y decodificar todo el banco, cuánto hilo principal bloquea (tareas largas) y cuánta memoria ocupa
// decodificado. ANTES (commit viejo, servido en :3114) contra AHORA (árbol actual, :3115), varias pasadas cada uno.
//
// Uso: node tools/sound/measure_audio_boot.mjs [--antes 74c720a] [--pasadas 3]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const oldCommit = opt('--antes', '74c720a');
const RUNS = Number(opt('--pasadas', 3));

const oldRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cocora-boot-antes-'));
execSync(`git archive ${oldCommit} client/js/audio client/assets/sounds | tar -x -C "${oldRoot}"`, { cwd: ROOT, shell: 'bash' });

const TYPES = { '.js': 'text/javascript', '.json': 'application/json', '.wav': 'audio/wav', '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
function serve(root, port) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end('<!doctype html><title>arranque</title><canvas id="c" width="64" height="64"></canvas>');
    }
    const file = url.startsWith('/shared/') ? path.join(ROOT, url) : path.join(root, 'client', url);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      return fs.createReadStream(file).pipe(res);
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

/* global AudioContext, document */
const PAGE = async () => {
  // GPU de verdad: un contexto WebGL vivo mientras se decodifica (el juego tiene el suyo)
  const gl = document.getElementById('c').getContext('webgl2');
  const renderer = gl ? gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) : 'sin WebGL';
  let longMs = 0;
  const obs = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) longMs += e.duration;
  });
  obs.observe({ type: 'longtask', buffered: false });
  const { SoundEngine } = await import('/js/audio/audio.js');
  const e = new SoundEngine();
  e.musicWanted = false;
  const t0 = performance.now();
  e.init(new AudioContext());
  await e.loadSampleBank();
  const ms = performance.now() - t0;
  await new Promise((r) => setTimeout(r, 200));
  obs.disconnect();
  let bytes = 0;
  const seen = new Set();
  for (const list of e.samples.values()) for (const b of list) {
    if (seen.has(b)) continue;
    seen.add(b);
    bytes += b.length * b.numberOfChannels * 4;
  }
  return { ms, longMs, mb: bytes / 1048576, names: e.samples.size, renderer: String(renderer) };
};

async function main() {
  const oldSrv = await serve(oldRoot, 3114);
  const newSrv = await serve(ROOT, 3115);
  let browser;
  try {
    browser = await chromium.launch({
      channel: process.env.PW_CHANNEL || 'chrome',
      headless: process.env.HEADED !== '1',
      args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
    });
    const res = { antes: [], ahora: [] };
    for (let i = 0; i < RUNS; i++) {
      for (const [k, port] of [['antes', 3114], ['ahora', 3115]]) {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        page.on('crash', () => console.error('[crash]', k));
        page.on('console', (m) => m.type() === 'error' && console.error('[consola]', k, m.text()));
        page.on('pageerror', (er) => console.error('[pageerror]', k, er.message));
        await page.goto(`http://127.0.0.1:${port}/`);
        res[k].push(await page.evaluate(PAGE));
        await ctx.close();
      }
    }
    const med = (list, key) => {
      const v = list.map((x) => x[key]).sort((a, b) => a - b);
      return v[Math.floor(v.length / 2)];
    };
    const out = {};
    for (const k of ['antes', 'ahora']) {
      out[k] = { ms: Math.round(med(res[k], 'ms')), longMs: Math.round(med(res[k], 'longMs')), mb: +med(res[k], 'mb').toFixed(1), names: res[k][0].names };
    }
    out.renderer = res.ahora[0].renderer;
    out.extraMs = out.ahora.ms - out.antes.ms;
    out.extraLongMs = out.ahora.longMs - out.antes.longMs;
    console.log(JSON.stringify({ ...out, pasadas: res }, null, 1));
  } finally {
    await browser?.close();
    oldSrv.close();
    newSrv.close();
    fs.rmSync(oldRoot, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
