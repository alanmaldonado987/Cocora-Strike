/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/perf/contenedores_fps.mjs
// Compara en el Carguero los contenedores de siempre con los HD (?contenedores=hd, client/js/world/containersHd.js): tres
// cámaras fijas, resolución fija y la GPU de la máquina, sin tope de vsync. Los dos juegos de modelos van en la misma página
// y se cambia de uno a otro cada BLOCK fotogramas: una gráfica integrada cambia de velocidad sola (calor, otros programas) y
// midiendo por tandas de segundos salía el doble o la mitad con los mismos modelos. Se compara el tiempo de GPU.
// Uso: node tools/perf/contenedores_fps.mjs <carpeta de salida> [calidad=alta]
//   base = los de siempre; hd = detallado de cerca; hdtodo = todos detallados. MS_POINT (9000) ms por cámara.
//   Abre y cierra su propio servidor.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freeChromeLock, takeChromeLock } from '../lib/chromeLock.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.resolve(process.argv[2] || 'capturas/contenedores');
const calidad = process.argv[3] || 'alta';
const MODES = ['base', 'hd', 'hdtodo'];
const PORT = Number(process.env.PORT || 3107);
const MS = Number(process.env.MS_POINT || 9000);
fs.mkdirSync(out, { recursive: true });

const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', NAV: '0', ERROR_LOG_DIR: out }, stdio: 'ignore' });
const up = async () => { try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; } };
for (let i = 0; i < 160 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));

const rows = [];
await takeChromeLock('contenedores_fps');
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--mute-audio', '--disable-gpu-vsync', '--disable-frame-rate-limit']
  });
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
    await page.addInitScript((MODES) => {
      const BLOCK = 6; // fotogramas seguidos con el mismo modelo; los 2 primeros no cuentan
      const fr = (window.__fr = { rec: false, mix: false, n: 0, c: 0, t: 0, by: {}, calls: [] });
      const raf = window.requestAnimationFrame.bind(window);
      let gl = null; let ext = null; let wrapped = false; const pending = [];
      window.requestAnimationFrame = (cb) => raf((t) => {
        const r = window.__cocoro?.renderer;
        if (r && !wrapped) {
          wrapped = true;
          gl = r.getContext(); ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
          const render = r.render;
          r.render = function (s, c) { const v = render.call(this, s, c); fr.c += r.info.render.calls; fr.t += r.info.render.triangles; return v; };
        }
        const mode = MODES[Math.floor(fr.n / BLOCK) % MODES.length];
        if (fr.mix) window.__mode(mode);
        fr.c = 0; fr.t = 0;
        const q = ext && fr.rec ? gl.createQuery() : null;
        if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
        try { cb(t); } finally { if (q) gl.endQuery(ext.TIME_ELAPSED_EXT); }
        if (fr.c > 20) { // solo el fotograma del juego, no otros avisos de la página
          if (q && fr.n % BLOCK >= 2) pending.push({ q, mode, c: fr.c, t: fr.t });
          fr.n++;
          fr.calls.push(fr.c);
        }
        while (pending.length && gl.getQueryParameter(pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
          const p = pending.shift();
          const b = (fr.by[p.mode] ??= { gpu: [], calls: [], tris: [] });
          if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { b.gpu.push(gl.getQueryParameter(p.q, gl.QUERY_RESULT) / 1e6); b.calls.push(p.c); b.tris.push(p.t); }
          gl.deleteQuery(p.q);
        }
      });
    }, MODES);
    await page.goto(`http://localhost:${PORT}/?debug&resfija&calidad=${calidad}&contenedores=hd`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.fill('#nickname-input', 'Perf').catch(() => {});
    if (await page.locator('#btn-join-lobby').isVisible().catch(() => false)) await page.click('#btn-join-lobby', { timeout: 120000 });
    await page.waitForFunction(() => { const b = document.getElementById('btn-start-practice'); return b && !b.disabled && window.__boot?.marks?.cargaLista; }, null, { timeout: 180000 });
    await page.selectOption('#map-select', 'carguero');
    await page.waitForTimeout(1000);
    for (let i = 0; i < 30; i++) {
      await page.evaluate(() => document.getElementById('btn-start-practice')?.click());
      if (await page.waitForFunction(() => { const s = window.__cocoro?.localPlayer?.state; return s && s !== 'lobby'; }, null, { timeout: 3000 }).then(() => true, () => false)) break;
    }
    await page.waitForFunction(() => window.__cocoro?.world?.mapData?.mapId === 'carguero' && window.__cocoro.world.containersView, null, { timeout: 120000 });
    await page.waitForFunction(() => window.__cocoro.localPlayer.state === 'ground', null, { timeout: 60000 });
    // Los de siempre, en el mismo mundo: el mismo módulo del juego, sin la opción de la dirección
    await page.evaluate(async () => {
      const w = window.__cocoro.world;
      const main = /** @type {HTMLScriptElement} */ (document.querySelector('script[src*="js/main.js"]')).src;
      const url = main.replace('js/main.js', 'js/world/scenarioPieces.js');
      const { buildScenarioPieces } = await import(url);
      const { search } = location;
      history.replaceState(null, '', '?debug');
      const base = new w.scene.constructor();
      await buildScenarioPieces(base, w.mapData);
      history.replaceState(null, '', search);
      w.structuresGroup.add(base);
      window.__mode = (mode) => {
        base.visible = mode === 'base';
        for (const m of w.containersView.meshes) m.visible = mode !== 'base';
        w.containersView.hd.distance = mode === 'hdtodo' ? 999 : 28;
      };
      window.__mode('base');
    });
    // Cámara fija, sin arma, cuerpo propio ni HUD
    const points = await page.evaluate(() => {
      const { localPlayer: lp, camera: cam, world: w } = window.__cocoro;
      const lpu = lp.update;
      lp.update = function (...a) {
        const r = lpu.apply(this, a); const pc = window.__perfCam;
        if (pc) { cam.position.set(pc.x, pc.y, pc.z); cam.lookAt(pc.tx, pc.ty, pc.tz); cam.updateMatrixWorld(); if (lp.avatar?.root) lp.avatar.root.visible = false; }
        return r;
      };
      const rv = lp.renderViewmodel;
      lp.renderViewmodel = function (...a) { return window.__perfCam ? undefined : rv.apply(this, a); };
      const wu = w.update;
      w.update = function (dt, t, p, s, viewer, v) { return wu.call(this, dt, t, p, s, window.__perfCam || viewer, window.__perfCam || v); };
      const wrb = w.updateRenderBudget;
      w.updateRenderBudget = function (v, c, dt) { return wrb.call(this, window.__perfCam || v, c, dt); };
      const css = document.createElement('style');
      css.textContent = 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important; }';
      document.head.appendChild(css);
      const list = w.mapData.containers;
      const blocked = (x, z) => list.some((c) => c.tier === 0 && x > c.foot.minX - 0.4 && x < c.foot.maxX + 0.4 && z > c.foot.minZ - 0.4 && z < c.foot.maxZ + 0.4);
      const front = (c, d, s) => [c.x + Math.sin(c.yaw) * d + Math.cos(c.yaw) * s, c.z + Math.cos(c.yaw) * d - Math.sin(c.yaw) * s];
      const c = list.filter((k) => k.tier === 0 && !/abierto/.test(k.model)).find((k) => { const [x, z] = front(k, 6.2, 1.6); return !blocked(x, z) && !blocked(...front(k, 4.5, 0.6)); });
      const [x, z] = front(c, 6.2, 1.6);
      const y = c.y;
      return {
        cerca: { x, y: y + 1.65, z, tx: c.x + Math.sin(c.yaw) * 3, ty: y + 1.35, tz: c.z + Math.cos(c.yaw) * 3 },
        pasillo: { x: 0, y: y + 1.7, z: -38, tx: 0.6, ty: y + 2.6, tz: 0 },
        aerea: { x: -24, y: y + 30, z: -30, tx: 0, ty: y, tz: 10 }
      };
    });
    await page.evaluate((p) => { window.__perfCam = p; }, points.cerca);
    // Mundo dibujándose y texturas ya subidas (dos lecturas iguales con 1,5 s de por medio)
    for (let i = 0, prev = -1; i < 20; i++) {
      const [calls, textures] = await page.evaluate(async () => {
        const f = window.__fr; f.calls = []; f.rec = true;
        await new Promise((r) => setTimeout(r, 1500));
        f.rec = false;
        return [Math.min(...f.calls.slice(-5), f.calls.length ? 1e9 : 0), window.__cocoro.renderer.info.memory.textures];
      });
      if (calls > 50 && textures === prev) break;
      prev = textures;
    }
    // Todo dibujado una vez en cada modo: programas y texturas listos antes de medir
    for (const mode of MODES) for (const pose of Object.values(points)) {
      await page.evaluate(([p, m]) => { window.__perfCam = p; window.__mode(m); }, [pose, mode]);
      await page.waitForTimeout(400);
    }
    const q = (xs, k) => { const o = [...xs].sort((a, b) => a - b); return o.length ? o[Math.floor(k * (o.length - 1))] : 0; };
    for (const [key, pose] of Object.entries(points)) {
      for (const mode of MODES) {
        await page.evaluate(([p, m]) => { window.__perfCam = p; window.__mode(m); }, [pose, mode]);
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(out, `${key}_${mode}_${calidad}.jpg`), type: 'jpeg', quality: 90 });
      }
      await page.evaluate(() => Object.assign(window.__fr, { by: {}, n: 0, mix: true, rec: true }));
      await page.waitForTimeout(MS);
      const by = await page.evaluate(() => { window.__fr.rec = false; window.__fr.mix = false; return window.__fr.by; });
      const base = q(by.base.gpu, 0.5);
      for (const mode of MODES) {
        const b = by[mode];
        const row = { punto: key, modelo: mode, calidad, gpu25: +q(b.gpu, 0.25).toFixed(1), gpu50: +q(b.gpu, 0.5).toFixed(1), gpu75: +q(b.gpu, 0.75).toFixed(1), masQueBase: `${Math.round((q(b.gpu, 0.5) / base - 1) * 100)} %`, calls: q(b.calls, 0.5), trisK: Math.round(q(b.tris, 0.5) / 1000), fotogramas: b.gpu.length };
        rows.push(row);
        console.log(JSON.stringify(row));
      }
    }
    console.log('GPU', await page.evaluate(() => { const gl = window.__cocoro.renderer.getContext(); return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL); }));
    await page.close();
  }
} finally {
  await browser?.close();
  freeChromeLock('contenedores_fps');
  server.kill();
}
fs.writeFileSync(path.join(out, `medidas_${calidad}.json`), JSON.stringify(rows, null, 1));
