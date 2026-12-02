/* eslint-disable no-undef, no-unused-vars -- el código de page.evaluate corre en el navegador */
// tools/fp_screenshots.mjs
// Capturas de la primera persona en modo práctica (navegador real con SwiftShader).
// Uso: node tools/fp_screenshots.mjs <carpetaSalida> [armas,coma] [miras,coma] [modos: hip,ads,sprint,walk]
//   PORT=3101 (el servidor se arranca solo si PORT no responde)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] || 'fp_shots';
const weapons = (process.argv[3] || 'pistol,smg,assault_rifle,shotgun,sniper,fists').split(',');
const sights = (process.argv[4] || 'auto').split(',');
const modes = (process.argv[5] || 'hip,ads').split(',');
const PORT = Number(process.env.PORT || 3101);
const W = Number(process.env.SHOT_W || 960);
const H = Number(process.env.SHOT_H || 540);
fs.mkdirSync(out, { recursive: true });

async function health() {
  try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; }
}
let server = null;
if (!(await health())) {
  const env = { ...process.env, PORT: String(PORT) };
  delete env.NO_COLOR;
  server = spawn(process.execPath, ['server/index.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 80 && !(await health()); i++) await new Promise((r) => setTimeout(r, 250));
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
await page.goto(`http://localhost:${PORT}/?debug&calidad=baja`);
await page.fill('#nickname-input', 'Tester').catch(() => {});
if (await page.locator('#btn-join-lobby').isVisible().catch(() => false)) await page.click('#btn-join-lobby');
// El botón de práctica está oculto detrás del menú principal: se pulsa por DOM cuando ya está habilitado
await page.waitForFunction(() => { const b = document.getElementById('btn-start-practice'); return b && !b.disabled; }, null, { timeout: 60000 });
await page.evaluate(() => document.getElementById('btn-start-practice').click());
await page.waitForFunction(() => window.__cocoro?.localPlayer, null, { timeout: 60000 });
// Esperar a estar en tierra (avión + paracaídas): se fuerza el salto si hace falta
for (let i = 0; i < 240; i++) {
  const st = await page.evaluate(() => window.__cocoro.localPlayer.state);
  if (st === 'ground') break;
  if (i % 10 === 5) await page.keyboard.press('KeyF').catch(() => {});
  if (i % 10 === 8) await page.keyboard.press('Space').catch(() => {});
  await page.waitForTimeout(1000);
}
console.log('inicio de captura; estado', await page.evaluate(() => window.__cocoro.localPlayer.state));
await page.evaluate(() => { const lp = window.__cocoro.localPlayer; lp.cameraMode = 'first'; });
await page.waitForTimeout(1500);

const wait = (ms) => page.waitForTimeout(ms);
const t0 = Date.now();
await page.evaluate(() => { const lp = window.__cocoro.localPlayer; lp.pitch = -0.04; });
async function shot(name) {
  await page.screenshot({ path: path.join(out, name + '.png') });
}
for (const w of weapons) {
  const ok = await page.evaluate((id) => { const lp = window.__cocoro.localPlayer; lp.cameraMode = 'first'; return lp.trySwitchWeapon ? lp.trySwitchWeapon(id) : null; }, w);
  await wait(900);
  const list = sights.includes('auto') ? ['auto'] : sights;
  for (const s of list) {
    if (s !== 'auto') {
      const compat = await page.evaluate(async ([id, sid]) => {
        const m = await import('/shared/sights.js');
        const lp = window.__cocoro.localPlayer;
        lp.ensureSightState();
        if (sid !== 'iron' && !m.isSightCompatible(id, sid)) return false;
        lp.sightChoice[id] = sid;
        return true;
      }, [w, s]);
      if (!compat) continue;
    }
    for (const mode of modes) {
      await page.evaluate((md) => {
        const lp = window.__cocoro.localPlayer;
        lp.aimingZoom = md === 'ads';
        lp.__fakeSprint = md === 'sprint';
      }, mode);
      if (mode === 'walk' || mode === 'sprint') await page.keyboard.down('KeyW');
      if (mode === 'sprint') await page.keyboard.down('ShiftLeft');
      await page.evaluate(() => { const r = window.__cocoro.localPlayer.fpRig; r._adsS.value = window.__cocoro.localPlayer.aimingZoom ? 1 : 0; r._equipS.value = 1; window.__cocoro.localPlayer.fovSpring.vel = 0; }); await wait(6000);
      const info = await page.evaluate(() => { const lp = window.__cocoro.localPlayer; return `${lp.equipped} sight=${lp.getActiveSightId()} fov=${lp.camera.fov.toFixed(1)}`; });
      console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${w} ${s} ${mode}: ${info}`);
      await shot(`${w}_${s}_${mode}`);
      if (mode === 'walk' || mode === 'sprint') { await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); }
    }
  }
  await page.evaluate(() => { window.__cocoro.localPlayer.aimingZoom = false; });
}
await browser.close();
server?.kill();
