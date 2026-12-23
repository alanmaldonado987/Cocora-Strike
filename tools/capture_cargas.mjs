/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/capture_cargas.mjs
// Arte de las pantallas de carga con los mapas y modelos reales del juego, con Chrome sin ventana:
//   - client/assets/ui/carga/<mapa>/NN.webp: las vistas de cada mapa (tools/cargas_vistas.mjs), pantalla de carga del mapa
//   - client/assets/ui/splash.jpg, splash_43.jpg (4:3, tabletas) y splash_movil.jpg (vertical): los 4 mapas en columnas con personajes, pantalla de arranque
// Uso: node tools/capture_cargas.mjs [--mapas cocora,carguero] [--solo-splash | --sin-splash] [--explorar <carpeta>]
//   --explorar: no toca el juego; deja en <carpeta> las vistas de `EXPLORAR` (o las del mapa) para escoger encuadres.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takeChromeLock, freeChromeLock } from './lib/chromeLock.mjs';
import { VISTAS } from './cargas_vistas.mjs';
import { incrustarPortadas } from './lib/portadaMini.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const flag = (name) => {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const mapsArg = opt('--mapas');
const explore = opt('--explorar');
const viewsFile = opt('--vistas'); // otro módulo con { VISTAS }, para probar encuadres
const onlySplash = flag('--solo-splash');
const noSplash = flag('--sin-splash');
const views = viewsFile ? (await import(`file://${path.resolve(viewsFile).replaceAll('\\', '/')}`)).VISTAS : VISTAS;
const maps = mapsArg ? mapsArg.split(',') : Object.keys(views);
const PORT = Number(process.env.PORT || 3105);
const SEED = 20261224; // la misma siempre: las fotos se pueden repetir
const OUT = path.join(ROOT, 'client', 'assets', 'ui');

const up = async () => {
  try { return (await fetch(`http://localhost:${PORT}/`)).ok; } catch { return false; }
};
const server = spawn(process.execPath, ['tools/capture_splash.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
for (let i = 0; i < 80 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));

const save = (file, dataUrl) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  fs.writeFileSync(file, buf);
  console.log(`${path.relative(ROOT, file)} (${Math.round(buf.length / 1024)} KB)`);
};

await takeChromeLock('capture_cargas');
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/')) console.log(r.status(), r.url()); });
  await page.goto(`http://localhost:${PORT}/?debug&calidad=alta`);
  await page.waitForFunction(() => window.__cocoro && window.__loading.get() >= 100, null, { timeout: 420000 });
  console.log('GPU:', await page.evaluate(() => {
    const gl = window.__cocoro.renderer.getContext();
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  }));
  await page.evaluate(() => import('/__carga-scene.js').then((m) => { window.__carga = m; }));

  for (const mapId of maps) {
    const t = Date.now();
    await page.evaluate(([id, seed]) => window.__carga.buildMap(id, seed), [mapId, SEED]);
    console.log(`${mapId}: armado en ${Math.round((Date.now() - t) / 1000)} s`);
    const list = views[mapId].fotos;
    if (!onlySplash) {
      for (const [i, v] of list.entries()) {
        const url = await page.evaluate(([view, filter]) => window.__carga.shot(view, { width: 1600, height: 900, quality: 0.74, filter }), [v, views[mapId].filtro]);
        const n = String(i + 1).padStart(2, '0');
        save(explore ? path.join(path.resolve(explore), `${mapId}_${n}.webp`) : path.join(OUT, 'carga', mapId, `${n}.webp`), url);
      }
    }
    if (!noSplash && views[mapId].columna) {
      const { columna, columnaMovil, filtro } = views[mapId];
      await page.evaluate(([id, wide, tall, filter]) => window.__carga.keepColumns(id, wide, tall, filter), [mapId, columna, columnaMovil ?? columna, filtro]);
    }
  }

  if (!noSplash && (await page.evaluate(() => window.__carga.columnCount())) === 4) {
    const dir = explore ? path.resolve(explore) : OUT;
    save(path.join(dir, 'splash.jpg'), await page.evaluate(() => window.__carga.splash({ width: 1920, height: 1080 })));
    save(path.join(dir, 'splash_43.jpg'), await page.evaluate(() => window.__carga.splash({ width: 1440, height: 1080 })));
    save(path.join(dir, 'splash_movil.jpg'), await page.evaluate(() => window.__carga.splash({ width: 900, height: 1600 })));
    if (!explore) await incrustarPortadas();
  }
} finally {
  await browser?.close();
  freeChromeLock('capture_cargas');
  server.kill();
}
