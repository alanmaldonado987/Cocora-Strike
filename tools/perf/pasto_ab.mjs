/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/perf/pasto_ab.mjs
// Compara el pasto de hojas sueltas (?pasto=hojas, client/js/world/grassBlades.js) con las matas de siempre en la MISMA
// partida y la misma vista: los alterna en caliente y mide el tiempo entre fotogramas de cada uno. Así el resultado no
// depende de lo cargado que esté el equipo entre una ejecución y otra.
// Uso: PORT=3192 node tools/perf/pasto_ab.mjs [calidad: alta] [radio: 45] [carpeta de capturas]
//   El servidor debe estar abierto en PORT. Práctica en el Cocora, con la cámara fija en la pradera con más pasto del
//   mapa (a la altura de los ojos), mirando al frente, al suelo y desde 9 m de alto.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const calidad = process.argv[2] || 'alta';
const radius = Number(process.argv[3] || 45);
const shots = process.argv[4] || '';
const PORT = Number(process.env.PORT || 3192);
// PASTO_RONDAS=1 PASTO_MS=1000: pasada corta, para sacar solo las capturas
const ROUNDS = Number(process.env.PASTO_RONDAS || 3);
const SAMPLE_MS = Number(process.env.PASTO_MS || 5000);

const browser = await chromium.launch({
  channel: 'chrome', headless: !process.env.GAME_PERF_HEADED,
  args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required']
});
const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`http://localhost:${PORT}/?debug&resfija&calidad=${calidad}&pasto=hojas:${radius}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => { const b = document.getElementById('btn-start-practice'); return b && !b.disabled && window.__boot?.marks?.cargaLista; }, null, { timeout: 180000 });
for (let i = 0; i < 20; i++) {
  await page.evaluate(() => document.getElementById('btn-start-practice')?.click());
  const ok = await page.waitForFunction(() => { const s = window.__cocoro?.localPlayer?.state; return s && s !== 'lobby'; }, null, { timeout: 3000 }).then(() => true, () => false);
  if (ok) break;
}
let landed = false;
for (let i = 0; i < 300 && !landed; i++) {
  landed = (await page.evaluate(() => window.__cocoro.localPlayer.state)) === 'ground';
  if (landed) break;
  if (i % 4 === 1) await page.keyboard.press('KeyF').catch(() => {});
  if (i % 4 === 3) await page.keyboard.press('Space').catch(() => {});
  await page.waitForTimeout(500);
}
if (!landed) {
  // (p. ej. el servidor tenía una partida a medias de otra ejecución: reinícialo)
  console.log('El jugador no llegó al suelo: no hay partida que medir.');
  await browser.close();
  process.exit(1);
}
// Que termine de armarse todo lo de alrededor (pasto, hojas, armas de la práctica)
await page.waitForTimeout(15000);

// Cámara fija en la pradera con más pasto (el jugador cae donde sea: a veces en una roca). El mundo cree que el jugador
// está ahí, así que el pasto se arma alrededor de la cámara (igual que tools/perf/game_perf.mjs installPerfCam).
const spot = await page.evaluate(() => {
  const { localPlayer: lp, camera: cam, world: w } = window.__cocoro;
  const cover = w.groundCover;
  let best = null;
  for (let x = -280; x <= 280; x += 20) {
    for (let z = -280; z <= 280; z += 20) {
      let n = 0;
      for (let dx = -40; dx <= 40; dx += 10) for (let dz = -40; dz <= 40; dz += 10) if (cover.canGrowAt(x + dx, z + dz) !== -Infinity) n++;
      if (!best || n > best.n) best = { x, z, n };
    }
  }
  const y = w.mapData.getTerrainHeightAt(best.x, best.z) + 1.7;
  const ahead = w.mapData.getTerrainHeightAt(best.x + 30, best.z);
  window.__views = {
    frente: { x: best.x, y, z: best.z, tx: best.x + 30, ty: ahead + 0.8, tz: best.z },
    suelo: { x: best.x, y, z: best.z, tx: best.x + 2.5, ty: y - 1.7, tz: best.z },
    // (desde 9 m de alto se ve dónde acaban las hojas y siguen las matas)
    alto: { x: best.x, y: y + 9, z: best.z, tx: best.x + 55, ty: ahead, tz: best.z }
  };
  window.__perfCam = window.__views.frente;
  const lpu = lp.update;
  lp.update = function (...a) {
    const r = lpu.apply(this, a);
    const pc = window.__perfCam;
    cam.position.set(pc.x, pc.y, pc.z);
    cam.lookAt(pc.tx, pc.ty, pc.tz);
    cam.updateMatrixWorld();
    return r;
  };
  lp.renderViewmodel = function () {};
  const wu = w.update;
  w.update = function (dt, t, p, s) { return wu.call(this, dt, t, p, s, window.__perfCam); };
  const wrb = w.updateRenderBudget;
  w.updateRenderBudget = function (v, c, dt) { return wrb.call(this, window.__perfCam, c, dt); };
  return best;
});
console.log(`pradera en (${spot.x}, ${spot.z}): ${spot.n} de 81 puntos con pasto`);
await page.waitForTimeout(20000);

/** Tiempo entre fotogramas durante `ms`, con las hojas o con las matas. */
const sample = (blades, view, ms) => page.evaluate(async ({ blades, view, ms }) => {
  const c = window.__cocoro;
  c.world.grassBlades.setEnabled(blades);
  window.__perfCam = window.__views[view];
  await new Promise((r) => setTimeout(r, 1500)); // que asiente
  const dts = [];
  let last = performance.now();
  const end = last + ms;
  await new Promise((done) => {
    const tick = (t) => {
      dts.push(t - last);
      last = t;
      if (t < end) requestAnimationFrame(tick);
      else done();
    };
    requestAnimationFrame(tick);
  });
  dts.shift();
  dts.sort((a, b) => a - b);
  const at = (q) => +dts[Math.min(dts.length - 1, Math.floor(dts.length * q))].toFixed(1);
  return { fps: +(1000 / (dts.reduce((a, b) => a + b, 0) / dts.length)).toFixed(1), p50: at(0.5), p95: at(0.95), hojas: c.world.grassBlades.stats.blades };
}, { blades, view, ms });

const out = { gpu: await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; }), calidad, radius, vistas: {} };
for (const [name, view] of [['al frente', 'frente'], ['al suelo', 'suelo'], ['desde arriba', 'alto']]) {
  const rows = { hojas: [], matas: [] };
  for (let r = 0; r < ROUNDS; r++) {
    rows.matas.push(await sample(false, view, SAMPLE_MS));
    rows.hojas.push(await sample(true, view, SAMPLE_MS));
    if (shots && r === 0) {
      fs.mkdirSync(shots, { recursive: true });
      for (const [tag, on] of [['matas', false], ['hojas', true]]) {
        await page.evaluate((v) => window.__cocoro.world.grassBlades.setEnabled(v), on);
        await page.waitForTimeout(800);
        await page.screenshot({ path: path.join(shots, `pasto_${name.replaceAll(' ', '_')}_${tag}.png`) });
      }
    }
  }
  out.vistas[name] = rows;
  for (const k of ['matas', 'hojas']) console.log(`${name} · ${k}: ${rows[k].map((s) => `${s.fps} fps (p95 ${s.p95} ms)`).join(' | ')}${k === 'hojas' ? ` · ${rows[k][0].hojas} hojas` : ''}`);
}
if (errors.length) console.log('errores:', errors.slice(0, 5));
console.log(JSON.stringify(out));
await browser.close();
