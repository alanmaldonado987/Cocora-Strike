/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/medir_huecos.mjs
// Mide cuánto fondo se ve a través del cuerpo de cada personaje en las posturas del juego (banco tools/capture_personajes.html).
// Dibuja cada cuerpo dos veces desde 8 ángulos y 2 alturas: con el lado de material que usa el juego y con dos caras.
// Cuenta como hueco el píxel que con dos caras es cuerpo y con el material del juego es fondo. No ve las rajas de un
// cuerpo que ya es de dos caras (por ellas se ve la tela de dentro): para esas, mirar las capturas.
// Uso: node tools/medir_huecos.mjs [--ids novia,maga] [--poses sprint,trepar] [--json salida.json] [--fotos carpeta]
//   --fotos: guarda la peor vista de cada cuerpo con hueco (izquierda: como en el juego; derecha: los huecos en rojo).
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
const idsArg = opt('--ids');
const posesArg = opt('--poses');
const jsonOut = opt('--json');
const fotos = opt('--fotos');
const PORT = Number(process.env.PORT || 3103);
/** Por debajo de esto es ruido de borde (un píxel de silueta que cambia entre los dos dibujos). */
const UMBRAL = 0.05;

const health = async () => { try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; } };
let server = null;
if (!(await health())) {
  server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 80 && !(await health()); i++) await new Promise((r) => setTimeout(r, 250));
}
const here = path.dirname(fileURLToPath(import.meta.url));
// El banco de capturas, con sus piezas a la vista para medir
const html = fs.readFileSync(path.join(here, 'capture_personajes.html'), 'utf8')
  .replace('window.ready = true;', 'window.bench = { THREE, renderer, scene, camera, ground, avatars: () => avatars };\nwindow.ready = true;');
if (!html.includes('window.bench')) throw new Error('capture_personajes.html cambió: no se pudo exponer el banco');

await takeChromeLock('medir_huecos');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
} catch {
  browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
}
const result = {};
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.route(`http://localhost:${PORT}/__chars.html*`, (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(`http://localhost:${PORT}/__chars.html`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 180000 });
  const allIds = await page.evaluate(() => window.ids);
  const allPoses = await page.evaluate(() => window.POSES);
  const ids = idsArg ? idsArg.split(',') : allIds;
  const poses = posesArg ? posesArg.split(',') : allPoses;
  if (fotos) fs.mkdirSync(path.resolve(fotos), { recursive: true });

  for (const id of ids) {
    const r = await page.evaluate(async ([id, poses, wantPhoto]) => {
      const { THREE, renderer, scene, ground, avatars } = window.bench;
      const S = 256;
      window.setup([id]);
      const a = avatars()[0];
      // Mallas del cuerpo: cada una con su material del juego y una copia de dos caras
      const meshes = [];
      a.root.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        const list = Array.isArray(o.material) ? o.material : [o.material];
        const two = list.map((m) => { const c = m.clone(); c.side = THREE.DoubleSide; return c; });
        meshes.push({ o, game: o.material, two: Array.isArray(o.material) ? two : two[0], sides: list.map((m) => m.side) });
      });
      const rt = new THREE.WebGLRenderTarget(S, S);
      const bufA = new Uint8Array(S * S * 4), bufB = new Uint8Array(S * S * 4);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
      const bg = scene.background;
      const hips = a.bones?.get?.('Hips') || null;
      const center = new THREE.Vector3();
      const out = { poses: {}, photo: null };
      let worst = { pct: 0 };
      const draw = (buf) => {
        renderer.setRenderTarget(rt);
        renderer.render(scene, cam);
        renderer.readRenderTargetPixels(rt, 0, 0, S, S, buf);
        renderer.setRenderTarget(null);
      };
      const isBg = (b, i) => b[i] > 250 && b[i + 1] < 5 && b[i + 2] > 250;
      for (const pose of poses) {
        window.pose(pose, 0);
        ground.visible = false;
        scene.background = new THREE.Color(1, 0, 1);
        if (hips) hips.getWorldPosition(center); else center.copy(a.root.position).setY(0.9);
        let hole = 0, body = 0, maxPct = 0, maxView = '';
        for (const h of [0.35, -0.9, 1.6]) {
          for (let k = 0; k < 8; k++) {
            const az = (k * Math.PI) / 4;
            cam.position.set(center.x + Math.sin(az) * 4.6, center.y + h, center.z + Math.cos(az) * 4.6);
            cam.lookAt(center);
            for (const m of meshes) m.o.material = m.game;
            draw(bufA);
            for (const m of meshes) m.o.material = m.two;
            draw(bufB);
            let ho = 0, bo = 0;
            for (let i = 0; i < bufA.length; i += 4) {
              if (isBg(bufB, i)) continue;
              bo++;
              if (isBg(bufA, i)) ho++;
            }
            hole += ho; body += bo;
            const pct = bo ? (100 * ho) / bo : 0;
            if (pct > maxPct) { maxPct = pct; maxView = `${k * 45}°/${h}`; }
            if (wantPhoto && pct > worst.pct) {
              // Lado a lado: como en el juego y los huecos en rojo
              const cv = document.createElement('canvas');
              cv.width = S * 2; cv.height = S;
              const ctx = cv.getContext('2d');
              const img = ctx.createImageData(S * 2, S);
              for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
                const src = ((S - 1 - y) * S + x) * 4, d1 = (y * S * 2 + x) * 4, d2 = d1 + S * 4;
                for (let c = 0; c < 4; c++) { img.data[d1 + c] = bufA[src + c]; img.data[d2 + c] = bufA[src + c]; }
                if (!isBg(bufB, src) && isBg(bufA, src)) { img.data[d2] = 255; img.data[d2 + 1] = 0; img.data[d2 + 2] = 0; }
                else if (!isBg(bufA, src)) { img.data[d2] >>= 1; img.data[d2 + 1] >>= 1; img.data[d2 + 2] >>= 1; }
              }
              ctx.putImageData(img, 0, 0);
              worst = { pct, pose, view: `${k * 45}°/${h}`, url: cv.toDataURL('image/png') };
            }
          }
        }
        for (const m of meshes) m.o.material = m.game;
        scene.background = bg;
        ground.visible = true;
        out.poses[pose] = { pct: body ? (100 * hole) / body : 0, maxPct, maxView };
      }
      for (const m of meshes) (Array.isArray(m.two) ? m.two : [m.two]).forEach((c) => c.dispose());
      rt.dispose();
      if (worst.url) out.photo = worst;
      return out;
    }, [id, poses, Boolean(fotos)]);
    const list = Object.entries(r.poses).sort((x, y) => y[1].maxPct - x[1].maxPct);
    const bad = list.filter(([, v]) => v.maxPct >= UMBRAL);
    const mean = list.reduce((s, [, v]) => s + v.pct, 0) / Math.max(1, list.length);
    console.log(`${id.padEnd(12)} media ${mean.toFixed(2)} %  peor ${list[0][0]} ${list[0][1].maxPct.toFixed(2)} % (${list[0][1].maxView})  posturas con hueco: ${bad.length}`);
    if (bad.length) console.log(`             ${bad.slice(0, 8).map(([p, v]) => `${p} ${v.maxPct.toFixed(2)}`).join(', ')}`);
    if (fotos && r.photo && r.photo.pct >= UMBRAL) {
      fs.writeFileSync(path.join(path.resolve(fotos), `${id}_${r.photo.pose}.png`), Buffer.from(r.photo.url.split(',')[1], 'base64'));
    }
    delete r.photo;
    result[id] = r;
  }
  if (jsonOut) fs.writeFileSync(path.resolve(jsonOut), JSON.stringify(result, null, 1));
} finally {
  await browser.close();
  freeChromeLock('medir_huecos');
  server?.kill();
}
