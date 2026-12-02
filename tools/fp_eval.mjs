/* eslint-disable no-undef, no-unused-vars -- el código de page.evaluate corre en el navegador */
// tools/fp_eval.mjs: evalúa una expresión en el arnés (window.*) e imprime el resultado. Uso: node tools/fp_eval.mjs "<expr JS que devuelve JSON>"
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const expr = process.argv[2];
const PORT = Number(process.env.PORT || 3101);
const health = async () => { try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; } };
let server = null;
if (!(await health())) {
  const env = { ...process.env, PORT: String(PORT) }; delete env.NO_COLOR;
  server = spawn(process.execPath, ['server/index.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 80 && !(await health()); i++) await new Promise((r) => setTimeout(r, 250));
}
const harness = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'fp_harness.html'), 'utf8');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.route(`http://localhost:${PORT}/__fp.html`, (r) => r.fulfill({ contentType: 'text/html', body: harness }));
await page.goto(`http://localhost:${PORT}/__fp.html`);
await page.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
const res = await page.evaluate(async (e) => JSON.stringify(await eval(e), null, 1), expr);
console.log(res);
await browser.close();
server?.kill();
