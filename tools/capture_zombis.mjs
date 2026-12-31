/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/capture_zombis.mjs
// Una ficha por zombi del Modo Zombie, sacada del visor client/visor/zombis.html: una columna por postura (quieto,
// caminar, correr, golpe, trepar, morir) y una fila por vista (frente, lado, espalda), con una regla de 1,744 m al lado
// para juzgar la escala. Sirve para revisar modelo, proporciones, pesos de la piel y cómo se ven las animaciones.
// Uso: node tools/capture_zombis.mjs [carpeta] [--ids zombi_doctor,zombi_grimfang] [--poses quieto,golpe] [--todos]
//   Carpeta por defecto: capturas/zombis_revision. --todos incluye los siete zombis de antes. Escribe además index.html.
//   Usa el servidor que haya en el puerto 3000 (o PORT) y, si no hay, arranca uno.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { takeChromeLock, freeChromeLock } from './lib/chromeLock.mjs';
import { startGameServer } from './lib/gameServer.mjs';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
const idsArg = opt('--ids');
const posesArg = opt('--poses');
const todos = flag('--todos');
const out = path.resolve(args[0] || 'capturas/zombis_revision');
const PORT = Number(process.env.PORT || 3000);
fs.mkdirSync(out, { recursive: true });

/** Postura → segundos que se dejan correr antes de la foto (el golpe se dispara a los 0,6 s y llega arriba ~0,17 s después). */
const POSES = { quieto: 1.5, caminar: 1.3, correr: 1.1, golpe: 0.78, trepar: 1.0, morir: 3.9 };
const VIEWS = { frente: 0, lado: Math.PI / 2, espalda: Math.PI };
const TILE_W = 560, TILE_H = 620;

const health = async () => { try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; } };
let server = null;
if (!(await health())) {
  server = startGameServer({ port: PORT });
  for (let i = 0; i < 80 && !(await health()); i++) await new Promise((r) => setTimeout(r, 250));
}
await takeChromeLock('capture_zombis');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
} catch {
  browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
}
try {
  const page = await browser.newPage({ viewport: { width: TILE_W, height: TILE_H } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('ERROR', m.text()); });
  await page.goto(`http://localhost:${PORT}/visor/zombis.html${todos ? '?todos' : ''}`);
  await page.waitForFunction(() => Boolean(window.__visor), null, { timeout: 180000 });
  const allIds = await page.evaluate(() => window.__visor.zombies.map((z) => z.id));
  const ids = idsArg ? idsArg.split(',') : allIds;
  const poses = posesArg ? posesArg.split(',') : Object.keys(POSES);
  const unknown = [...ids.filter((i) => !allIds.includes(i)), ...poses.filter((p) => !POSES[p])];
  if (unknown.length) throw new Error(`no existen: ${unknown.join(', ')}. Ids: ${allIds.join(', ')}. Posturas: ${Object.keys(POSES).join(', ')}`);
  await page.evaluate(() => { window.__visor.setManual(true); document.getElementById('ui').style.display = 'none'; document.getElementById('ayuda').style.display = 'none'; for (const l of document.querySelectorAll('.l')) l.style.display = 'none'; });

  const label = (text, w, size = 22) => Buffer.from(`<svg width="${w}" height="${size + 14}"><text x="8" y="${size + 2}" font-family="sans-serif" font-weight="700" font-size="${size}" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${text}</text></svg>`);
  const files = [];
  for (const id of ids) {
    const tiles = [];
    for (const pose of poses) {
      for (const [view, yaw] of Object.entries(VIEWS)) {
        await page.evaluate(([id, pose, secs, yaw]) => {
          const v = window.__visor;
          v.show(id);
          v.ruler(true);
          v.setAnim(pose);
          const z = v.zombies.find((z) => z.id === id);
          z.root.rotation.y = yaw;
          v.advance(secs);
        }, [id, pose, POSES[pose], yaw]);
        const png = await page.screenshot({ type: 'png' });
        tiles.push({ pose, view, png });
      }
    }
    const cols = poses.length, rows = Object.keys(VIEWS).length;
    const composite = tiles.map((t, i) => ({ input: t.png, left: Math.floor(i / rows) * TILE_W, top: (i % rows) * TILE_H }));
    for (let c = 0; c < cols; c++) composite.push({ input: label(poses[c], TILE_W), left: c * TILE_W, top: 0 });
    for (let r = 0; r < rows; r++) composite.push({ input: label(Object.keys(VIEWS)[r], 140, 18), left: 0, top: r * TILE_H + TILE_H - 34 });
    composite.push({ input: label(id, cols * TILE_W, 30), left: 0, top: rows * TILE_H - 48 });
    const file = path.join(out, `${id}.png`);
    await sharp({ create: { width: cols * TILE_W, height: rows * TILE_H, channels: 3, background: '#202833' } }).composite(composite).png({ compressionLevel: 8 }).toFile(file);
    files.push(file);
    console.log(`${id}: ${path.relative(process.cwd(), file)}`);
  }
  const html = `<!doctype html><meta charset="utf-8"><title>zombis</title><body style="background:#111;color:#eee;font-family:sans-serif">${files.map((f) => `<h2>${path.basename(f, '.png')}</h2><img src="${path.basename(f)}" style="max-width:100%">`).join('')}`;
  fs.writeFileSync(path.join(out, 'index.html'), html);
  console.log(`${files.length} fichas en ${path.relative(process.cwd(), out)}`);
} finally {
  await browser.close();
  await freeChromeLock('capture_zombis');
  server?.kill?.();
}
