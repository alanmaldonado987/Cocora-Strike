/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/capture_personajes.mjs
// Capturas de los 20 personajes en cada postura del juego (banco tools/capture_personajes.html): por postura y vista,
// una imagen por cada 5 personajes (g1..g4), o 1-2 personajes en grande. Luz neutra: no reproduce el contorno ni las sombras del juego.
// Uso: node tools/capture_personajes.mjs <carpeta> [--poses a,b] [--ids novia,maga] [--vistas frente,lado,espalda] [--calidad alta] [--glb <carpeta>]
//   --glb: toma de esa carpeta los .glb de personajes que tenga, en vez de los del juego (para comparar antes y después).
//   sin --poses: todas; sin --ids: los 20 en 4 grupos de 5 (con 1 o 2 ids salen en grande). Escribe además <carpeta>/index.html.
// Ejemplo: node tools/capture_personajes.mjs capturas/personajes --poses idle_fusil,sprint,trepar
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takeChromeLock, freeChromeLock } from './lib/chromeLock.mjs';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const posesArg = opt('--poses');
const idsArg = opt('--ids');
const viewsArg = opt('--vistas') || 'frente,lado';
const calidad = opt('--calidad'); // minima|baja|media|alta: fija la calidad gráfica (el borde de silueta es de «alta»)
const glbDir = opt('--glb');
const out = path.resolve(args[0] || 'capturas/personajes');
const VIEWS = { frente: 0, lado: 90, espalda: 180 };
const views = viewsArg.split(',').map((v) => [v, VIEWS[v]]).filter(([, y]) => y !== undefined);
const PORT = Number(process.env.PORT || 3103);
fs.mkdirSync(out, { recursive: true });

const health = async () => { try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; } };
let server = null;
if (!(await health())) {
  server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 80 && !(await health()); i++) await new Promise((r) => setTimeout(r, 250));
}
const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'capture_personajes.html'), 'utf8');
await takeChromeLock('capture_personajes');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
} catch {
  browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
}
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('ERROR', m.text()); });
  await page.route(`http://localhost:${PORT}/__chars.html*`, (r) => r.fulfill({ contentType: 'text/html', body: html }));
  if (glbDir) {
    await page.route('**/assets/models/characters/*.glb*', (r) => {
      const f = path.resolve(glbDir, path.basename(new URL(r.request().url()).pathname));
      return fs.existsSync(f) ? r.fulfill({ contentType: 'model/gltf-binary', body: fs.readFileSync(f) }) : r.continue();
    });
  }
  await page.goto(`http://localhost:${PORT}/__chars.html${calidad ? `?calidad=${calidad}` : ''}`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 180000 });
  const allIds = await page.evaluate(() => window.ids);
  const allPoses = await page.evaluate(() => window.POSES);
  const ids = idsArg ? idsArg.split(',') : allIds;
  const poses = posesArg ? posesArg.split(',') : allPoses;
  const unknown = [...ids.filter((i) => !allIds.includes(i)), ...poses.filter((p) => !allPoses.includes(p))];
  if (unknown.length) throw new Error(`no existen: ${unknown.join(', ')}. Ids: ${allIds.join(', ')}. Posturas: ${allPoses.join(', ')}`);
  const files = [];
  // Con 1 o 2 ids, cada uno en grande; con más, todos en una rejilla (de 20 en 20)
  const groups = [];
  if (ids.length <= 2) groups.push(ids);
  else for (let i = 0; i < ids.length; i += 5) groups.push(ids.slice(i, i + 5));
  for (const [gi, group] of groups.entries()) {
    await page.evaluate((g) => window.setup(g), group);
    for (const pose of poses) {
      for (const [view, yaw] of views) {
        await page.evaluate(([p, y]) => window.pose(p, y), [pose, yaw]);
        const name = `${pose}_${view}${ids.length <= 2 ? `_${ids.join('-')}` : `_g${gi + 1}`}.png`;
        await page.screenshot({ path: path.join(out, name) });
        files.push({ pose, view, name });
        console.log(name);
      }
    }
  }
  const rows = files.map((f) => `<h3>${f.pose} · ${f.view}</h3><img src="${f.name}" style="max-width:100%">`).join('\n');
  fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Personajes</title><body style="background:#111;color:#eee;font-family:sans-serif">${rows}</body>`);
} finally {
  await browser.close();
  freeChromeLock('capture_personajes');
  server?.kill();
}
