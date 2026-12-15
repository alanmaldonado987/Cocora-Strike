/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/perf/malecon_fps.mjs
// FPS del Gran Malecón del Río en 5 puntos fijos (Central, Norte, Sur, puente levadizo, zona industrial), con la GPU de
// la máquina (Chrome por Playwright, ANGLE D3D11, sin tope de vsync) y la cámara fija en cada punto (misma imagen antes y
// después). Por punto: FPS, tiempo de CPU del hilo principal por fotograma, tiempo de GPU (EXT_disjoint_timer_query),
// llamadas de dibujo, triángulos, programas, geometrías, texturas y montón de JS. Captura cada encuadre.
// Uso: PORT=3100 node tools/perf/malecon_fps.mjs <salida.json> <etiqueta_capturas> [calidad=alta]
//   SHOT_W/SHOT_H (1600×900). SHOTS_DIR (docs). MS_POINT (6000) ms de medida por punto.
//   PROBE=<archivo.js>: cuerpo de una función async que se evalúa en la página en cada punto (diagnóstico); se imprime.
//   POINTS=central,norte: solo esos puntos. QUERY=sinrecorte: más parámetros de la URL (p. ej. sin el recorte del
//   Malecón, para la columna «antes» con el mismo encuadre).
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] || 'malecon_fps.json';
const tag = process.argv[3] || 'antes';
const calidad = process.argv[4] || 'alta';
const PORT = Number(process.env.PORT || 3100);
const W = Number(process.env.SHOT_W || 1600);
const H = Number(process.env.SHOT_H || 900);
const SHOTS = process.env.SHOTS_DIR || 'docs';
const MS_POINT = Number(process.env.MS_POINT || 6000);

const browser = await chromium.launch({
  channel: 'chrome', headless: !process.env.HEADED,
  args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--mute-audio',
    '--disable-gpu-vsync', '--disable-frame-rate-limit', '--autoplay-policy=no-user-gesture-required']
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(`CONSOLE ${m.text()}`); });

await page.addInitScript(() => {
  const fr = (window.__fr = { rec: false, d: [], cpu: [], gpu: [], calls: [], tris: [], shadow: [], last: 0, curCalls: 0, curTris: 0, curShadow: 0 });
  const raf = window.requestAnimationFrame.bind(window);
  let gl = null; let ext = null; const pending = []; const pool = [];
  window.requestAnimationFrame = (cb) => raf((t) => {
    const r = window.__cocoro?.renderer;
    if (!gl && r) { gl = r.getContext(); ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); }
    let q = null;
    if (ext && fr.rec) { q = pool.pop() || gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
    const a = performance.now();
    try { cb(t); } finally {
      const ms = performance.now() - a;
      if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q); }
      if (fr.rec && ms > 0.3) fr.cpu.push(ms);
    }
  });
  let wrapped = false;
  const loop = (t) => {
    const r = window.__cocoro?.renderer;
    if (r && !wrapped) {
      wrapped = true;
      const render = r.render;
      r.render = function (sc, cam) { const v = render.call(this, sc, cam); fr.curCalls += r.info.render.calls; fr.curTris += r.info.render.triangles; return v; };
      const sm = r.shadowMap; const smr = sm.render;
      sm.render = function (...a) { const b = r.info.render.calls; const v = smr.apply(this, a); fr.curShadow += r.info.render.calls - b; return v; };
    }
    if (fr.rec) {
      if (fr.last) fr.d.push(t - fr.last);
      fr.calls.push(fr.curCalls); fr.tris.push(fr.curTris); fr.shadow.push(fr.curShadow);
    }
    fr.last = t; fr.curCalls = 0; fr.curTris = 0; fr.curShadow = 0;
    while (gl && pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = pending.shift();
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && fr.rec) fr.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      pool.push(q);
    }
    raf(loop);
  };
  raf(loop);
});

await page.goto(`http://localhost:${PORT}/?debug&resfija&calidad=${calidad}${process.env.QUERY ? `&${process.env.QUERY}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.fill('#nickname-input', 'Perf').catch(() => {});
if (await page.locator('#btn-join-lobby').isVisible().catch(() => false)) await page.click('#btn-join-lobby', { timeout: 180000 });
await page.waitForFunction(() => { const b = document.getElementById('btn-start-practice'); return b && !b.disabled && window.__boot?.marks?.cargaLista; }, null, { timeout: 180000 });
await page.selectOption('#map-select', 'malecon_rio');
await page.evaluate(() => document.getElementById('map-select').dispatchEvent(new Event('change', { bubbles: true })));
await page.waitForTimeout(1500);
for (let i = 0; i < 30; i++) {
  await page.evaluate(() => document.getElementById('btn-start-practice')?.click());
  const ok = await page.waitForFunction(() => { const s = window.__cocoro?.localPlayer?.state; return s && s !== 'lobby'; }, null, { timeout: 3000 }).then(() => true, () => false);
  if (ok) break;
}
// Esperar el mapa del Malecón y saltar
await page.waitForFunction(() => /malecon/.test(window.__cocoro?.world?.mapData?.mapId || ''), null, { timeout: 240000 });
for (let i = 0; i < 400; i++) {
  const st = await page.evaluate(() => window.__cocoro.localPlayer.state);
  if (st === 'ground') break;
  await page.evaluate(() => window.__cocoro.net.requestJump());
  await page.waitForTimeout(500);
}
await page.waitForTimeout(4000);

// Cámara fija: la cámara y el "espectador" del mundo se ponen en la pose, el arma no se dibuja
await page.evaluate(() => {
  const { localPlayer: lp, camera: cam, world: w } = window.__cocoro;
  window.__perfCam = null;
  const lpu = lp.update;
  lp.update = function (...a) {
    const r = lpu.apply(this, a); const pc = window.__perfCam;
    if (pc) {
      cam.position.set(pc.x, pc.y, pc.z); cam.lookAt(pc.tx, pc.ty, pc.tz); cam.updateMatrixWorld();
      if (lp.avatar?.root) lp.avatar.root.visible = false; // el cuerpo propio no tapa el encuadre
    }
    return r;
  };
  const rv = lp.renderViewmodel;
  lp.renderViewmodel = function (...a) { return window.__perfCam ? undefined : rv.apply(this, a); };
  const wu = w.update;
  w.update = function (dt, t, p, s, lpArg, v) { return wu.call(this, dt, t, p, s, window.__perfCam || lpArg, window.__perfCam || v); };
  const wrb = w.updateRenderBudget;
  w.updateRenderBudget = function (v, c, dt) { return wrb.call(this, window.__perfCam || v, c, dt); };
  // El HUD tapa la captura: fuera
  for (const el of document.querySelectorAll('#hud-screen, #hud, .hud')) if (el instanceof HTMLElement) el.style.visibility = 'hidden';
});

// Puntos en el marco del corredor unido (cx a lo largo del río, cz hacia la ciudad); la avenida va en cz ≈ shift del sector
const POINTS = [
  { key: 'central', name: 'Central (avenida)', cx: -560, cz: -40, h: 1.7, tcx: -480, tcz: -40, th: 1.5 },
  { key: 'norte', name: 'Norte (avenida)', cx: -260, cz: -37, h: 1.7, tcx: -180, tcz: -37, th: 1.5 },
  { key: 'sur', name: 'Sur (avenida)', cx: 250, cz: -34, h: 1.7, tcx: 330, tcz: -34, th: 1.5 },
  { key: 'puente', name: 'Puente levadizo', cx: 600, cz: -30, h: 6, tcx: 649, tcz: -34, th: 2 },
  { key: 'industrial', name: 'Zona industrial (alto)', cx: 520, cz: 20, h: 25, tcx: 545, tcz: 110, th: 0 }
];
const S = Math.SQRT1_2;
const results = [];
const only = process.env.POINTS ? process.env.POINTS.split(',') : null;
const probe = process.env.PROBE ? fs.readFileSync(process.env.PROBE, 'utf8') : null;
for (const p of POINTS) {
  if (only && !only.includes(p.key)) continue;
  const pose = await page.evaluate(([pt, s]) => {
    const { world: w, net } = window.__cocoro;
    const map = w.mapData;
    const toW = (cx, cz) => [(cx - cz) * s, (cx + cz) * s];
    const [x, z] = toW(pt.cx, pt.cz); const [tx, tz] = toW(pt.tcx, pt.tcz);
    const g = (a, b) => (map.getGroundHeightAt ? map.getGroundHeightAt(a, b, 999) : map.getTerrainHeightAt(a, b));
    const y = g(x, z) + pt.h; const ty = g(tx, tz) + pt.th;
    net.devTeleport(x, z);
    window.__perfCam = { x, y, z, tx, ty, tz };
    return window.__perfCam;
  }, [p, S]);
  await page.waitForTimeout(5000); // streaming de vegetación, subidas a la GPU
  if (probe) {
    const pr = await page.evaluate(`(async () => { ${probe} })()`);
    console.log(`--- sonda ${p.key}\n${typeof pr === 'string' ? pr : JSON.stringify(pr, null, 1)}`);
  }
  await page.evaluate(() => { const f = window.__fr; f.d = []; f.cpu = []; f.gpu = []; f.calls = []; f.tris = []; f.shadow = []; f.last = 0; f.rec = true; });
  await page.waitForTimeout(MS_POINT);
  const r = await page.evaluate(() => {
    const f = window.__fr; f.rec = false;
    const R = window.__cocoro.renderer;
    return { d: f.d, cpu: f.cpu, gpu: f.gpu, calls: f.calls, tris: f.tris, shadow: f.shadow,
      programs: R.info.programs?.length, geometries: R.info.memory.geometries, textures: R.info.memory.textures,
      contextLost: R.getContext().isContextLost(),
      heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(0) : null };
  });
  const med = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return +s[Math.floor(s.length / 2)].toFixed(2); };
  const p95 = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return +s[Math.floor(0.95 * (s.length - 1))].toFixed(2); };
  const sum = r.d.reduce((a, b) => a + b, 0);
  const row = {
    punto: p.name, fps: +(1000 * r.d.length / sum).toFixed(1), frameMs: med(r.d), frameP95: p95(r.d),
    cpuMs: med(r.cpu), cpuP95: p95(r.cpu), gpuMs: med(r.gpu), gpuP95: p95(r.gpu),
    calls: med(r.calls), shadowCalls: Math.max(...r.shadow, 0), trisK: +(med(r.tris) / 1000).toFixed(0),
    programs: r.programs, geometries: r.geometries, textures: r.textures, heapMB: r.heapMB, contextLost: r.contextLost, pose
  };
  results.push(row);
  console.log(JSON.stringify(row));
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `fps_${tag}_${p.key}.jpg`), type: 'jpeg', quality: 88, timeout: 120000 }).catch((e) => console.log('sin captura', e.message));
}
const gpuName = await page.evaluate(() => { const gl = window.__cocoro.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; });
fs.writeFileSync(out, JSON.stringify({ gpu: gpuName, calidad, W, H, results, errors: errors.slice(0, 30) }, null, 2));
console.log('GPU', gpuName, 'errores', errors.length);
await browser.close();
