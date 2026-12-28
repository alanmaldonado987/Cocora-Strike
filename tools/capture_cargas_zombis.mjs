/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/capture_cargas_zombis.mjs
// Las fotos de la pantalla de carga del Modo Zombie (client/assets/ui/carga/zombis/NN.webp): zombis y personajes del
// juego combatiendo en el Pueblo atómico de noche, con Chrome sin ventana y la GPU (~1 min).
// Uso: node tools/capture_cargas_zombis.mjs [--explorar <carpeta>] [--solo 1,3] [--crudo]
//   --explorar: no toca el juego; deja las fotos en <carpeta>. --crudo: sin el acabado de sangre, para encuadrar.
// Las escenas están en tools/cargas_zombis_vistas.mjs y la parte del navegador en tools/carga_zombis_scene.js.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takeChromeLock, freeChromeLock } from './lib/chromeLock.mjs';
import { ESCENAS, PERSONAJES } from './cargas_zombis_vistas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const explore = opt('--explorar');
const only = opt('--solo')?.split(',').map(Number);
const raw = args.includes('--crudo');
const PORT = Number(process.env.PORT || 3106);
const SEED = 20261224; // la misma de las fotos de los mapas
const OUT = path.join(ROOT, 'client', 'assets', 'ui', 'carga', 'zombis');

const up = async () => {
  try { return (await fetch(`http://localhost:${PORT}/`)).ok; } catch { return false; }
};
const server = spawn(process.execPath, ['tools/capture_splash.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
for (let i = 0; i < 80 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));

await takeChromeLock('capture_cargas_zombis');
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const scene = fs.readFileSync(path.join(ROOT, 'tools', 'carga_zombis_scene.js'), 'utf8');
  await page.route('**/__zombis-scene.js', (r) => r.fulfill({ contentType: 'text/javascript', body: scene }));
  await page.goto(`http://localhost:${PORT}/?debug&calidad=alta`);
  await page.waitForFunction(() => window.__cocoro && window.__loading.get() >= 100, null, { timeout: 420000 });
  await page.evaluate(() => import('/__zombis-scene.js').then((m) => { window.__zombis = m; }));
  await page.evaluate(([seed, chars]) => window.__zombis.prepare(seed, chars), [SEED, PERSONAJES]);
  for (const [i, escena] of ESCENAS.entries()) {
    if (only && !only.includes(i + 1)) continue;
    const url = await page.evaluate(([e, o]) => window.__zombis.shot(e, o), [escena, { width: 1600, height: 900, quality: 0.72, seed: 7001 + i * 97, crudo: raw }]);
    const file = path.join(explore ? path.resolve(explore) : OUT, `${String(i + 1).padStart(2, '0')}.webp`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const buf = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    fs.writeFileSync(file, buf);
    console.log(`${path.relative(ROOT, file)} (${Math.round(buf.length / 1024)} KB)`);
  }
} finally {
  await browser?.close();
  freeChromeLock('capture_cargas_zombis');
  server.kill();
}
