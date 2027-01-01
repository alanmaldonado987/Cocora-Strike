// tools/capture_cinematics.mjs
// Graba clips de carga livianos (`client/assets/video/boot.mp4` y `load_plane.mp4`) directamente desde el motor del
// juego usando Playwright + ffmpeg (H.264 +faststart, 1280x720, 30 fps, <= 3.5 MB) para las pantallas de carga sin
// bloqueo (`client/index.html` y `client/js/ui/mapLoading.js`).
// Uso: node tools/capture_cinematics.mjs [--solo boot|plane] [--duracion 6]
/* global window, document */

import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { startGameServer } from './lib/gameServer.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT_DIR = path.join(ROOT, 'client/assets/video');
const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;

function parseArgs(argv) {
  const opts = { only: null, duration: 6 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--solo' && argv[i + 1]) opts.only = argv[++i];
    else if (argv[i] === '--duracion' && argv[i + 1]) opts.duration = Math.max(2, Math.min(12, Number(argv[++i]) || 6));
  }
  return opts;
}

function hasFfmpeg() {
  return spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
}

function encodeMp4(framesPattern, outPath) {
  const r = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-framerate', String(FPS),
      '-i', framesPattern,
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-crf', '25',
      '-preset', 'slow',
      '-movflags', '+faststart',
      '-an',
      outPath
    ],
    { stdio: 'inherit' }
  );
  if (r.status !== 0) throw new Error(`ffmpeg falló al codificar ${outPath}`);
}

/** Captura una secuencia de frames controlando la cámara desde `__cocoro` sobre el mapa cargado. */
async function captureClip(page, workDir, name, totalFrames, stepFn) {
  const dir = path.join(workDir, name);
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < totalFrames; i++) {
    const u = totalFrames > 1 ? i / (totalFrames - 1) : 0;
    await page.evaluate(stepFn, u);
    const framePath = path.join(dir, `f_${String(i).padStart(4, '0')}.png`);
    await page.screenshot({ path: framePath, type: 'png' });
  }
  await mkdir(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, `${name}.mp4`);
  encodeMp4(path.join(dir, 'f_%04d.png'), outPath);
  console.log(`[capture_cinematics] generado ${path.relative(ROOT, outPath)}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!hasFfmpeg()) {
    console.error('[capture_cinematics] falta ffmpeg en PATH. Instálalo para codificar los clips .mp4.');
    process.exit(1);
  }
  const server = await startGameServer({ port: 3198, accounts: false });
  const workDir = await mkdtemp(path.join(tmpdir(), 'cocora-cin-'));
  const browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
    await page.goto(`${server.url}/?debug&sincinematicas`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__boot?.marks?.cargaLista > 0, { timeout: 90_000 });
    // Entrar en Práctica para tener el Valle del Cocora y las aeronaves cargados
    await page.evaluate(() => {
      document.getElementById('btn-start-practice')?.click();
    });
    await page.waitForFunction(() => window.__cocoro?.localPlayer?.active === true, { timeout: 90_000 });
    await page.evaluate(() => {
      document.body.classList.add('cinematic-on');
      const g = window.__cocoro;
      if (g?.world?.planeMesh) {
        g.world.aircraftExternalControl = true;
        g.world.setActiveAircraft('ac130');
        g.world.planeMesh.visible = true;
      }
    });

    const totalFrames = Math.round(opts.duration * FPS);
    if (!opts.only || opts.only === 'boot') {
      await captureClip(page, workDir, 'boot', totalFrames, (u) => {
        const { camera, world } = window.__cocoro;
        const a = u * Math.PI * 0.45;
        camera.position.set(Math.sin(a) * 115, 58 - u * 12, Math.cos(a) * 115);
        camera.lookAt(0, 22, 0);
        world.planeMesh.visible = false;
      });
    }
    if (!opts.only || opts.only === 'plane') {
      await captureClip(page, workDir, 'load_plane', totalFrames, (u) => {
        const { camera, world } = window.__cocoro;
        world.planeMesh.visible = true;
        world.planeMesh.position.set(0, 145, -40 + u * 80);
        world.planeMesh.rotation.set(0, 0, Math.sin(u * Math.PI * 2) * 0.03);
        world.planeMesh.updateMatrixWorld(true);
        world.getActiveAircraftRig?.()?.setThrottle?.(1);
        world.getActiveAircraftRig?.()?.setDoorsOpen?.(true);
        world.getActiveAircraftRig?.()?.update?.(1 / 30, { pitch: 0, roll: 0 });
        camera.position.set(16 - u * 4, 149 - u * 2, -26 + u * 78);
        camera.lookAt(0, 145, -36 + u * 80);
      });
    }
  } finally {
    await browser.close();
    await server.close();
    await rm(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
