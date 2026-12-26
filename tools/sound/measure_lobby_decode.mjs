// tools/sound/measure_lobby_decode.mjs
// Tirones en la sala mientras se decodifican los sonidos diferidos (sampleBank.js DEFERRED_SAMPLE) en ratos libres:
// el juego real servido en :3115 (PORT=3115 HOST=127.0.0.1 npm start), Chrome por el camino real de GPU (ANGLE/D3D11).
// Mide, con requestAnimationFrame, el fotograma más largo:
//   - mientras el jugador mueve el ratón por el menú (no debe decodificarse nada: los pasos no avanzan),
//   - con el jugador quieto mientras se decodifica todo (objetivo: ningún fotograma de más de ~100 ms),
//   - y en reposo después, como referencia.
//
// Uso: node tools/sound/measure_lobby_decode.mjs [url]

import { chromium } from '@playwright/test';

const url = process.argv[2] || 'http://127.0.0.1:3115/';

/* global window, requestAnimationFrame, document */
async function main() {
  const browser = await chromium.launch({
    channel: process.env.PW_CHANNEL || 'chrome',
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    // Registro de fotogramas
    await page.evaluate(() => {
      window.__frames = [];
      let last = performance.now();
      const loop = (t) => {
        window.__frames.push([t, t - last]);
        last = t;
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });
    // Los avatares de la sala se calientan primero (también en ratos libres)
    await page.waitForFunction(() => window.__boot?.marks?.avatares, null, { timeout: 180000 });
    const worst = (t0, t1) => page.evaluate(([a, b]) => window.__frames.filter(([t]) => t >= a && t <= b).reduce((m, [, d]) => Math.max(m, d), 0), [t0, t1]);
    const now = () => page.evaluate(() => performance.now());
    const steps = () => page.evaluate(() => window.__boot.audioDeferred?.steps ?? 0);

    // 1) Jugador usando el menú: ratón cada 100 ms durante 3 s
    const moveFor = async (n) => {
      for (let i = 0; i < n; i++) {
        await page.mouse.move(300 + (i % 10) * 40, 300 + (i % 3) * 30);
        await page.waitForTimeout(100);
      }
    };
    // (el primer paso puede caer antes del primer movimiento: se cuenta desde que el ratón ya se mueve)
    await moveFor(3);
    const s0 = await steps();
    const a0 = await now();
    await moveFor(30);
    const a1 = await now();
    const s1 = await steps();
    // 2) Quieto: se decodifica todo en ratos libres
    const b0 = await now();
    await page.waitForFunction(() => window.__boot?.marks?.sonidos, null, { timeout: 180000 });
    const b1 = await now();
    // 3) Reposo de referencia
    await page.waitForTimeout(3000);
    const c1 = await now();
    // 4) Referencia: el mismo uso del menú sin nada que decodificar
    const d0 = await now();
    await moveFor(30);
    const d1 = await now();
    const res = {
      renderer: await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        return gl ? gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'sin WebGL';
      }),
      interactuando: { ms: Math.round(a1 - a0), pasosDecodificados: s1 - s0, peorFotogramaMs: Math.round(await worst(a0, a1)) },
      quietoDecodificando: { ms: Math.round(b1 - b0), pasos: await steps(), peorFotogramaMs: Math.round(await worst(b0, b1)) },
      reposo: { peorFotogramaMs: Math.round(await worst(b1, c1)) },
      interactuandoSinDecodificar: { peorFotogramaMs: Math.round(await worst(d0, d1)) },
      stats: await page.evaluate(() => window.__boot.audioDeferred)
    };
    console.log(JSON.stringify(res, null, 1));
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
