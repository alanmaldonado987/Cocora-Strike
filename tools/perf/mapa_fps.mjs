/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/perf/mapa_fps.mjs
// Fotogramas, llamadas de dibujo y triángulos de un mapa en Práctica, desde varios puntos, con la GPU del equipo
// (Chrome por Playwright con ANGLE D3D11) y resolución fija. Para comparar un mapa con otro o un antes y un después.
// Uso: PORT=3107 node tools/perf/mapa_fps.mjs <mapId> "x,z,yaw,pitch;x,z,yaw,pitch;…" [calidad]
//   Arranca el servidor si PORT no responde (con DATA_DIR aparte) y lo cierra al terminar.
//   SIN_VSYNC=1: sin el tope de 60 FPS, para ver cuánto tarda de verdad cada fotograma.
//   MAPA_FPS_QUERY: más parámetros de la URL (p. ej. castillo=simple).
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const [mapId = 'cocora', viewsArg = '0,0,0,0', calidad = 'auto'] = process.argv.slice(2);
const views = viewsArg.split(';').map((v) => v.split(',').map(Number));
const PORT = Number(process.env.PORT || 3107);
const health = async () => { try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; } };
let server = null;
if (!(await health())) {
  server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: path.join(os.tmpdir(), 'mapa_fps_datos') }, stdio: 'ignore' });
  for (let i = 0; i < 120 && !(await health()); i++) await new Promise((r) => setTimeout(r, 250));
}
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--mute-audio', ...(process.env.SIN_VSYNC ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [])] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/?debug&resfija${calidad === 'auto' ? '' : `&calidad=${calidad}`}${process.env.MAPA_FPS_QUERY ? `&${process.env.MAPA_FPS_QUERY}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => { const b = document.getElementById('btn-start-practice'); return b && !b.disabled && window.__boot?.marks?.cargaLista; }, null, { timeout: 180000 });
  const ok = page.locator('#lb-news-ok');
  if (await ok.isVisible().catch(() => false)) await ok.click().catch(() => {});
  await page.selectOption('#map-select', mapId);
  await page.waitForTimeout(800);
  for (let i = 0; i < 20; i++) {
    await page.evaluate(() => document.getElementById('btn-start-practice')?.click());
    if (await page.waitForFunction(() => window.__cocoro?.localPlayer?.state === 'ground', null, { timeout: 4000 }).then(() => true, () => false)) break;
  }
  await page.waitForFunction((id) => window.__cocoro.world.mapData?.mapId === id && window.__cocoro.world.builtMapKey, mapId, { timeout: 120000 });
  await page.waitForTimeout(6000);
  const gpu = await page.evaluate(() => { const gl = window.__cocoro.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; });
  console.log(`mapa ${mapId} · ${gpu}`);
  for (const [x, z, yaw = 0, pitch = 0] of views) {
    const r = await page.evaluate(async ([px, pz, py, pp]) => {
      const c = window.__cocoro, R = c.renderer;
      c.net.devTeleport(px, pz);
      await new Promise((s) => setTimeout(s, 1500));
      c.localPlayer.yaw = py; c.localPlayer.pitch = pp;
      await new Promise((s) => setTimeout(s, 1500));
      let calls = 0, tris = 0, shadow = 0;
      const render = R.render, sm = R.shadowMap, smRender = sm.render;
      R.render = function (sc, cam) { const v = render.call(this, sc, cam); calls += R.info.render.calls; tris += R.info.render.triangles; return v; };
      sm.render = function (...a) { const b = R.info.render.calls; const v = smRender.apply(this, a); shadow += R.info.render.calls - b; return v; };
      const dts = [];
      let last = performance.now();
      await new Promise((done) => { const t0 = last; const f = (t) => { dts.push(t - last); last = t; if (t - t0 < 5000) requestAnimationFrame(f); else done(); }; requestAnimationFrame(f); });
      R.render = render; sm.render = smRender;
      dts.shift(); dts.sort((a, b) => a - b);
      const n = dts.length;
      return { fps: +(1000 / (dts.reduce((s, v) => s + v, 0) / n)).toFixed(1), p50: +dts[n >> 1].toFixed(1), p95: +dts[Math.floor(n * 0.95)].toFixed(1), calls: Math.round(calls / n), shadowCalls: Math.round(shadow / n), tris: Math.round(tris / n), y: +c.camera.position.y.toFixed(1) };
    }, [x, z, yaw, pitch]);
    console.log(`  (${x}, ${z}) yaw ${yaw}: ${r.fps} FPS · p50 ${r.p50} ms · p95 ${r.p95} ms · ${r.calls} llamadas (${r.shadowCalls} de sombra) · ${r.tris.toLocaleString('es')} triángulos · ojos a y=${r.y}`);
  }
  const mem = await page.evaluate(() => { const i = window.__cocoro.renderer.info; return { geometrias: i.memory.geometries, texturas: i.memory.textures, programas: i.programs?.length }; });
  console.log('  memoria', JSON.stringify(mem), errors.length ? `· errores: ${errors.slice(0, 3).join(' | ')}` : '');
} finally {
  await browser.close();
  server?.kill();
}
