// tools/capturar_casas.mjs
// Saca imágenes de una casa desde el Visor de Casas 3D (npm run visor:casas), para verla por fuera y por dentro
// antes de integrarla al juego: exterior de frente y de atrás, el andén de cerca, planta sin techo, corte en perspectiva sin techo y
// las vistas de interior que se pidan a la altura de los ojos del jugador.
//
//   node tools/capturar_casas.mjs pueblo-bar
//   node tools/capturar_casas.mjs pueblo-bar --interior "salon:0,5>-3,0" --interior "patio:0,-5>0,-8"
//   node tools/capturar_casas.mjs pueblo-bar pueblo-escuela --dir capturas/pueblo --puerto 3333
//
// --interior "nombre:x,z>tx,tz": la cámara va en (x, z) del modelo, a 1,64 m sobre el piso, mirando a (tx, tz).
// Si la carpeta trae un vistas.json ({ "interior": { "sala": [x, z, tx, tz], … } }) se usan también esas; ahí un
// quinto número es la altura del piso de esa vista (una terraza).
// El visor tiene que estar abierto. Las imágenes van a capturas/casas/ (fuera de git).
// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CASAS = path.join(ROOT, 'Modelos 3D', 'Elementos 3D', 'Casas 3D');
const EYE = 1.64;

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const multi = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
const flagsWithValue = new Set(['--dir', '--puerto', '--interior', '--ancho', '--alto']);
const folders = args.filter((a, i) => !a.startsWith('--') && !flagsWithValue.has(args[i - 1]));
if (!folders.length) {
  console.log('Uso: node tools/capturar_casas.mjs <carpeta> [más carpetas] [--interior "nombre:x,z>tx,tz"] [--dir capturas/casas]');
  process.exit(1);
}
const port = Number(opt('puerto', '3333'));
const outDir = path.resolve(ROOT, opt('dir', 'capturas/casas'));
const W = Number(opt('ancho', '1500'));
const H = Number(opt('alto', '900'));
fs.mkdirSync(outDir, { recursive: true });

const base = `http://localhost:${port}/`;
const up = await fetch(`${base}api/houses`).then((r) => r.ok, () => false);
if (!up) {
  console.error(`El visor no responde en ${base}. Ábrelo con: npm run visor:casas`);
  process.exit(1);
}

/** Vistas de interior de la línea de comandos y del vistas.json de la carpeta. */
function interiorViews(folder) {
  /** @type {Record<string, number[]>} */
  const out = {};
  const file = path.join(CASAS, folder, 'vistas.json');
  if (fs.existsSync(file)) Object.assign(out, JSON.parse(fs.readFileSync(file, 'utf8')).interior || {});
  if (folders.length === 1) {
    for (const v of multi('interior')) {
      const m = /^([\w-]+):(-?[\d.]+),(-?[\d.]+)>(-?[\d.]+),(-?[\d.]+)$/.exec(v);
      if (!m) throw new Error(`--interior mal escrito: ${v}`);
      out[m[1]] = m.slice(2).map(Number);
    }
  }
  return out;
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true });
let failed = 0;
try {
  for (const folder of folders) {
    // El visor reparte la ventana entre la lista, la vista 3D y el detalle: se agranda para que la vista mida W × H
    const page = await browser.newPage({ viewport: { width: W + 640, height: H + 190 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}?casa=${encodeURIComponent(folder)}`);
    const ready = await page
      .waitForFunction((f) => globalThis.__visor?.state.selected?.folder === f && globalThis.__visor.state.meshes.length > 0, folder, { timeout: 60000 })
      .then(() => true, () => false);
    if (!ready) {
      console.error(`${folder}: el visor no la cargó${errors.length ? ` (${errors[0]})` : ' (¿existe la carpeta?)'}`);
      failed++;
      await page.close();
      continue;
    }
    // Escena de presentación: cielo, pasto y sin la rejilla (el visor queda como estaba: es otra pestaña)
    const info = await page.evaluate(() => {
      const v = globalThis.__visor;
      v.scene.background.set('#a8c8e6');
      for (const o of v.scene.children) {
        if (o.type === 'GridHelper') o.visible = false;
        if (o.isMesh && o.geometry?.type === 'PlaneGeometry') o.material.color.set('#6c7a55');
      }
      v.controls.enableDamping = false;
      // Fuera los rótulos y botones que el visor pone sobre la vista 3D
      const css = globalThis.document.createElement('style');
      css.textContent = '.viewport-wrap > *:not(#canvas-host), #canvas-host > *:not(canvas) { visibility: hidden !important; }';
      globalThis.document.head.appendChild(css);
      // El muñeco de 2 m y demás ayudas: los grupos de la escena que no son la casa
      const own = new Set(v.state.meshes);
      v.helpers = v.scene.children.filter((o) => {
        if (!o.isGroup) return false;
        let house = false;
        o.traverse((c) => { if (own.has(c)) house = true; });
        return !house;
      });
      const doors = v.state.meshes.filter((m) => /^(door|puerta)[_-]/i.test(m.name) || /^(door|puerta)[_-]/i.test(m.parent?.name || ''));
      let floor = Infinity;
      for (const d of doors) {
        d.geometry.computeBoundingBox();
        const y = d.geometry.boundingBox.min.y * d.scale.y + d.getWorldPosition(v.camera.position.clone()).y;
        floor = Math.min(floor, y);
      }
      const s = v.state.size;
      return { size: [s.x, s.y, s.z], floor: Number.isFinite(floor) ? floor : 0.2, meshes: v.state.meshes.length };
    });
    const canvas = page.locator('#canvas-host canvas');
    const shot = async (name, view) => {
      await page.evaluate((q) => {
        const v = globalThis.__visor;
        v.state.hideRoof = !!q.noRoof;
        v.applyRoofVisibility();
        for (const o of v.helpers) o.visible = !q.inside;
        // Por dentro, más luz de ambiente: el visor solo trae el sol y el cuarto queda en sombra
        for (const o of v.scene.children) if (o.isHemisphereLight) o.intensity = q.inside ? 2.1 : 0.85;
        v.camera.fov = q.fov;
        v.camera.near = q.inside ? 0.05 : 0.1;
        v.camera.updateProjectionMatrix();
        v.camera.position.set(q.pos[0], q.pos[1], q.pos[2]);
        v.controls.target.set(q.target[0], q.target[1], q.target[2]);
        v.controls.update();
        return new Promise((res) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => res(null))));
      }, view);
      const file = path.join(outDir, `${folder}_${name}.jpg`);
      await canvas.screenshot({ path: file, type: 'jpeg', quality: 88 });
      return file;
    };
    const [sx, sy, sz] = info.size;
    const d = Math.max(sx, sz, 10);
    const eye = info.floor + EYE;
    const views = {
      // El frente de la casa mira a +z (la calle)
      '1_frente': { pos: [d * 0.55, sy * 0.9, d * 1.2], target: [0, sy * 0.3, 0], fov: 48 },
      '2_calle': { pos: [-sx * 0.2, 1.7, sz * 0.5 + 9], target: [sx * 0.1, sy * 0.4, sz * 0.5], fov: 62 },
      // El andén de cerca, para ver la baldosa o el adoquín
      '3_anden': { pos: [sx * 0.16, 2.3, sz * 0.5 + 0.9], target: [-sx * 0.04, 0.2, sz * 0.5 - 1.3], fov: 58 },
      '4_atras': { pos: [-d * 0.7, sy * 1.5, -d * 1.1], target: [0, sy * 0.2, 0], fov: 48 },
      // (un pelo hacia +z: así la calle queda abajo en la imagen)
      '5_planta': { pos: [0, d * 1.45, 0.02], target: [0, 0, 0], fov: 48, noRoof: true },
      '6_corte': { pos: [d * 0.5, d * 1.0, d * 0.95], target: [0, 0.5, -sz * 0.05], fov: 48, noRoof: true }
    };
    const inside = interiorViews(folder);
    let n = 7;
    // Un quinto número es la altura del piso de esa vista (una terraza, un altillo)
    for (const [name, [x, z, tx, tz, floorY]] of Object.entries(inside)) {
      const y = floorY === undefined ? eye : floorY + EYE;
      views[`${n++}_${name}`] = { pos: [x, y, z], target: [tx, y - 0.25, tz], fov: 74, inside: true };
    }
    const files = [];
    for (const [name, view] of Object.entries(views)) files.push(await shot(name, view));
    console.log(`${folder}: ${info.meshes} piezas, ${sx.toFixed(1)} × ${sy.toFixed(1)} × ${sz.toFixed(1)} m, piso a ${info.floor.toFixed(2)} m`);
    for (const f of files) console.log(`  ${path.relative(ROOT, f).replace(/\\/g, '/')}`);
    if (errors.length) console.log(`  errores de la página: ${errors.slice(0, 3).join(' | ')}`);
    await page.close();
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
