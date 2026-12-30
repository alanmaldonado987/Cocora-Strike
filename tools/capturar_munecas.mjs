/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/capturar_munecas.mjs
// Imágenes de las muñecas de los personajes (banco tools/capturar_munecas.html): por cada uno, el peso de la mano pintado
// como en Blender y el brazo con la muñeca doblada abajo, arriba y girada. Una imagen por lado. Ver docs/PESOS_MUNECA.md.
// Levanta un servidor del juego en el puerto PORT (3191 por defecto), sin tocar las cuentas, y lo cierra al terminar.
//
// Uso: node tools/capturar_munecas.mjs [carpeta] [--ids novia,guerrillero,...] [--glb <carpeta>]
//   --glb: toma de esa carpeta los .glb de personajes que tenga, en vez de los del juego (para comparar antes y después).
//   Sin --ids: ejecutiva, guerrillero, garra y base. Con más de 6 se ven pequeños.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takeChromeLock, freeChromeLock } from './lib/chromeLock.mjs';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const ids = (opt('--ids') || 'ejecutiva,guerrillero,garra,base').split(',');
const glbDir = opt('--glb');
const out = path.resolve(args[0] || 'capturas/munecas');
const PORT = Number(process.env.PORT || 3191);
fs.mkdirSync(out, { recursive: true });

const health = async () => { try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; } };
if (await health()) throw new Error(`el puerto ${PORT} está ocupado: usa otro con PORT=…`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'munecas-'));
const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir }, stdio: 'ignore' });
const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'capturar_munecas.html'), 'utf8');
await takeChromeLock('capturar_munecas');
let browser;
try {
  for (let i = 0; i < 120 && !(await health()); i++) await new Promise((r) => setTimeout(r, 250));
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] })
    .catch(() => chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] }));
  const page = await browser.newPage({ viewport: { width: 1500, height: Math.min(2400, 250 * Math.max(3, ids.length)) } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('ERROR', m.text()); });
  await page.route(`http://localhost:${PORT}/__munecas.html`, (r) => r.fulfill({ contentType: 'text/html', body: html }));
  if (glbDir) {
    await page.route('**/assets/models/characters/*.glb*', (r) => {
      const f = path.resolve(glbDir, path.basename(new URL(r.request().url()).pathname));
      return fs.existsSync(f) ? r.fulfill({ contentType: 'model/gltf-binary', body: fs.readFileSync(f) }) : r.continue();
    });
  }
  await page.goto(`http://localhost:${PORT}/__munecas.html`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 180000 });
  await page.evaluate((list) => window.setup(list), ids);
  for (const [side, name] of [['Left', 'izquierda'], ['Right', 'derecha']]) {
    await page.evaluate((s) => window.shoot(s), side);
    const file = path.join(out, `munecas_${name}.png`);
    await page.screenshot({ path: file });
    console.log(file);
  }
} finally {
  await browser?.close();
  freeChromeLock('capturar_munecas');
  // Espera a que el servidor suelte su carpeta de datos antes de borrarla
  await new Promise((r) => { server.once('exit', r); server.kill(); setTimeout(r, 5000); });
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* el sistema la limpia */ }
}
