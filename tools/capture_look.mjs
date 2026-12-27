/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/capture_look.mjs
// Compara los colores de la imagen de Ajustes (core/postFx.js: suave, cine, no) en los mapas del juego: una imagen por vista
// con las dos mitades del mismo cuadro, una al lado de la otra. Mismo mundo y encuadres que tools/capture_cargas.mjs.
// Uso: node tools/capture_look.mjs <carpeta> [--mapas cocora,carguero] [--vistas 1,6] [--looks suave,cine] [--noche] [--suelo]
// `--looks cine-,cine` compara los materiales realistas: a la izquierda sin ellos.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { takeChromeLock, freeChromeLock } from './lib/chromeLock.mjs';
import { VISTAS } from './cargas_vistas.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
/** Vistas a la altura de los ojos (--suelo): ahí se juzgan los materiales. */
const SUELO = {
  cocora: [
    { p: [-50, 1.7, -88], t: [-57, 0.8, -97], fov: 60 }, // rocas junto al río
    { p: [-1, 1.7, 105], t: [-7, 0.8, 116], fov: 60 }, // rocas del sur
    { p: [14, 1.7, 13], t: [8, 0.6, 4], fov: 60 }, // plaza y peñascos
    { p: [50, 1.7, -186], t: [56, 0.8, -193], fov: 60 }, // muro de piedra
    { p: [-28, 1.7, -40], t: [-52, 0.5, -60], fov: 65 }, // sendero y orilla del puente colgante
    { p: [186, 1.7, -120], t: [178, 2, -148], fov: 65 }, // pasto y finca
    { p: [3, 1.7, -177], t: [3, 7, -192], fov: 65 }, // árbol de selva
    { p: [68, 1.7, -54], t: [61, 4, -47], fov: 65 }, // árbol de niebla
    { p: [-72, 1.7, -304], t: [-72, 4, -295], fov: 65 }, // guadua
    { p: [243, 1.7, 209], t: [243, 1, 213], fov: 65 }, // mata para esconderse
    { p: [-52, 3, -128], t: [-50, 0, -108], fov: 65 } // vado y rápidos
  ],
  // [cx, altura, cz] del corredor, como en cargas_vistas.mjs
  malecon_rio: [
    { p: [188, 1.7, -52], t: [182, 1.5, -69], fov: 60 }, // plaza de Shakira y césped
    { p: [225, 1.7, -50], t: [205, 1.2, -66], fov: 60 }, // locales de comida
    { p: [-228, 1.7, -22], t: [-240, 6, -45], fov: 65 }, // adoquín de la Luna del Río
    { p: [-20, 1.7, -8], t: [-31, 0.5, -23], fov: 65 }, // glorieta de la 72
    { p: [105, 1.7, -28], t: [140, 1, -55], fov: 65 }, // separador con árboles
    { p: [190, 1.7, -25], t: [150, 1.5, -29], fov: 65 }, // franja verde del separador
    { p: [385, 1.7, 14], t: [425, 1, -12], fov: 65 }, // puente de La Campiña
    { p: [560, 1.7, 30], t: [590, 3, 60], fov: 65 }, // bodegas y patio
    { p: [715, 1.7, -8], t: [740, 6, -25], fov: 65 }, // glorieta de la Aleta
    { p: [-60, 1.7, -70], t: [-110, 1, -100], fov: 65 } // orilla y horizonte
  ].map((v) => ({ ...v, rotated: true, base: 0 })),
  pueblo_atomico: [
    { p: [-20, 1.7, -30], t: [-34, 2.4, -42], fov: 65 }, // jardín, tablas y techo
    { p: [20, 1.7, 24], t: [40, 1, 27], fov: 65 }, // calle y acera
    { p: [30, 1.7, -36], t: [22, 1.6, -44], fov: 65 }, // casa y entrada
    { p: [-28, 1.7, -14], t: [-38, 1, -6], fov: 65 }, // patio con cerca
    { p: [-60, 1.7, 62], t: [-90, 8, 85], fov: 65 }, // arena, reja y cerros
    { p: [0, 1.7, 10], t: [0, 2, -20], fov: 65 }, // callejón y materas
    { p: [71, 1.7, 0], t: [110, 22, -30], fov: 70 } // cerros desde la calle
  ],
  // [x, altura sobre la cubierta, z]
  carguero: [
    { p: [14, 1.7, -48], t: [6, 1, -30], fov: 65 }, // cubierta y pilas
    { p: [15, 1.7, -20], t: [15, 1.4, 5], fov: 65 }, // pasillo de la borda
    { p: [0, 1.7, -30], t: [3, 1.5, -15], fov: 65 }, // contenedores de cerca
    { p: [15.5, 2.2, 10], t: [60, -8, -20], fov: 65 }, // mar desde la borda
    { p: [12.9, 1.7, 22], t: [10, 6, 60], fov: 65 }, // torre
    { p: [70, 4, -70], t: [0, -2, -20], fov: 55 }, // casco y espuma desde el agua
    { p: [26, 6, 76], t: [4, -9, 110], fov: 65 } // estela
  ].map((v) => ({ ...v, base: 21 }))
};
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i < 0 ? def : args[i + 1];
};
const out = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'capturas/look');
const maps = opt('--mapas', Object.keys(VISTAS).join(',')).split(',');
const ground = args.includes('--suelo');
const picks = opt('--vistas', ground ? '1,2,3,4,5,6,7,8,9,10,11' : '1,6').split(',').map(Number);
const looks = opt('--looks', 'suave,cine').split(',');
const night = args.includes('--noche');
const PORT = Number(process.env.PORT || 3106);
const SEED = 20261224;
const SIZE = { width: 1280, height: 720, quality: 0.9 };

fs.mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['tools/capture_splash.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
const up = async () => {
  try { return (await fetch(`http://localhost:${PORT}/`)).ok; } catch { return false; }
};
for (let i = 0; i < 80 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));

await takeChromeLock('capture_look');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/api\/|404/.test(m.text())) console.log('CONSOLE', m.text().slice(0, 400)); });
  await page.goto(`http://localhost:${PORT}/?debug&calidad=alta`);
  await page.waitForFunction(() => window.__cocoro && window.__loading.get() >= 100, null, { timeout: 420000 });
  await page.evaluate(() => import('/__carga-scene.js').then((m) => { window.__carga = m; }));
  for (const mapId of maps) {
    await page.evaluate(([id, seed]) => window.__carga.buildMap(id, seed), [mapId, SEED]);
    if (night) await page.evaluate(() => window.__cocoro.world.applyTimeOfDay('night'));
    for (const n of picks) {
      const urls = await page.evaluate(([v, l, s]) => window.__carga.shotLooks(v, l, s), [ground ? SUELO[mapId][n - 1] : VISTAS[mapId].fotos[n - 1], looks, SIZE]);
      const imgs = urls.map((u) => Buffer.from(u.slice(u.indexOf(',') + 1), 'base64'));
      const file = path.join(out, `${mapId}${ground ? '_suelo' : ''}${night ? '_noche' : ''}_${n}.jpg`);
      await sharp({ create: { width: SIZE.width * imgs.length, height: SIZE.height, channels: 3, background: '#000' } })
        .composite(imgs.map((input, i) => ({ input, left: i * SIZE.width, top: 0 })))
        .jpeg({ quality: 88 })
        .toFile(file);
      console.log(`${path.relative(ROOT, file)} (${looks.join(' | ')})`);
    }
  }
} finally {
  await browser?.close();
  freeChromeLock('capture_look');
  server.kill();
}
