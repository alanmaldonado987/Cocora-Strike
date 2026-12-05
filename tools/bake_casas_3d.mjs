// tools/bake_casas_3d.mjs
// Hornea las casas de los proyectos de "Modelos 3D/Elementos 3D/Casas 3D" (destructible-3d-farm-house,
// V1_ y V2_modular-colombian-farmhouse-model: generadores procedurales en TypeScript + Three.js) a GLB listos para el
// juego en client/assets/models/structures/<clave>.glb.
// - Transpila el TypeScript de cada proyecto (sin bundler) y lo ejecuta en Chrome sin ventana (Playwright), porque
//   las texturas se pintan en <canvas>.
// - Exporta solo la casa intacta: sin luces, fuego/humo, trozos pre-fracturados ni hojas de puerta (el juego pone
//   sus propias puertas en los vanos). Las texturas se reducen a TEX px.
// - Cada malla queda en metros, base en y = 0 y centrada en XZ (como el resto de plantillas del juego).
// Uso: node tools/bake_casas_3d.mjs [--dump]   (--dump: solo lista la jerarquía de cada modelo)
// Luego: npm run build:collision (cajas de colisión). Solo hace falta volver a hornear si cambian los proyectos.
/* global document */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { chromium } from '@playwright/test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CASAS = path.join(ROOT, 'Modelos 3D/Elementos 3D/Casas 3D');
const OUT = path.join(ROOT, 'client/assets/models/structures');
const DUMP = process.argv.includes('--dump');
const TEX = 512;

/** Proyectos: carpeta, módulo de entrada y código que construye la raíz dentro de la página. */
const PROJECTS = [
  {
    key: 'finca_destructible',
    dir: 'destructible-3d-farm-house',
    entry: 'src/utils/fincaBuilder.ts',
    build: `
      const tex = await import('/p/src/utils/proceduralTextures.js');
      const m = await import('/p/src/utils/fincaBuilder.js');
      const h = m.buildFincaModel(tex.generateFincaTexturePack());
      const skip = new Set();
      if (h.doorPivot) skip.add(h.doorPivot);
      return { root: h.rootGroup, skip, doors: h.doorPivot ? [h.doorPivot] : [] };`
  },
  {
    key: 'finca_modular_v1',
    dir: 'V1_modular-colombian-farmhouse-model',
    entry: 'src/engine/fincaBuilder.ts',
    build: `
      const m = await import('/p/src/engine/fincaBuilder.js');
      const h = m.buildColombianFinca('cobalt_blue');
      const doors = [];
      for (const o of h.root.children) if (o.isMesh && /^door_/.test(o.name)) doors.push(o);
      return { root: h.root, skip: new Set(doors), doors };`
  },
  {
    key: 'finca_modular_v2',
    dir: 'V2_modular-colombian-farmhouse-model',
    entry: 'src/engine/fincaBuilder.ts',
    build: `
      const tex = await import('/p/src/engine/pbrTextures.js');
      const m = await import('/p/src/engine/fincaBuilder.js');
      const f = m.buildColombianFinca(tex.createFincaMaterialLibrary());
      const skip = new Set();
      for (const d of f.doors) skip.add(d.pivot);
      return { root: f.root, skip, doors: f.doors.map((d) => d.pivot) };`
  }
];

/** TS -> JS (ESM) con rutas relativas con extensión y three/examples -> three/addons. */
function transpile(src, file) {
  const out = ts.transpileModule(src, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  return out
    .replace(/(from\s+['"])(\.{1,2}\/[^'"]+?)(['"])/g, (m, a, p, b) => (/\.[a-z]+$/i.test(p) ? m : `${a}${p}.js${b}`))
    .replace(/(import\(\s*['"])(\.{1,2}\/[^'"]+?)(['"])/g, (m, a, p, b) => (/\.[a-z]+$/i.test(p) ? m : `${a}${p}.js${b}`))
    .replace(/three\/examples\/jsm\//g, 'three/addons/');
}

const PAGE = `<!doctype html><html><head><script type="importmap">
{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}
</script></head><body></body></html>`;

async function bakeProject(browser, proj) {
  const projRoot = path.join(CASAS, proj.dir);
  const page = await browser.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(`  [${proj.key}] ${m.text()}`);
  });
  page.on('pageerror', (e) => console.log(`  [${proj.key}] pageerror ${e.message}`));
  await page.route('http://bake.local/**', async (route) => {
    const url = new URL(route.request().url());
    const p = decodeURIComponent(url.pathname);
    try {
      if (p === '/' || p === '/index.html') return route.fulfill({ contentType: 'text/html', body: PAGE });
      if (p.startsWith('/three/')) {
        const body = await fs.readFile(path.join(ROOT, 'node_modules/three', p.slice('/three/'.length)));
        return route.fulfill({ contentType: 'text/javascript', body });
      }
      if (p.startsWith('/p/')) {
        const rel = p.slice(3).replace(/\.js$/, '');
        for (const ext of ['.ts', '.tsx', '.js']) {
          const f = path.join(projRoot, rel + ext);
          try {
            const src = await fs.readFile(f, 'utf8');
            return route.fulfill({ contentType: 'text/javascript', body: ext === '.js' ? src : transpile(src, f) });
          } catch {
            /* siguiente extensión */
          }
        }
      }
      return route.fulfill({ status: 404, body: 'no' });
    } catch (e) {
      return route.fulfill({ status: 500, body: String(e) });
    }
  });
  await page.goto('http://bake.local/');
  const result = await page.evaluate(
    async ({ build, dump, tex }) => {
      const THREE = await import('three');
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
      const make = new Function('THREE', `return (async () => {${build}})();`);
      const { root, skip, doors } = await make(THREE);
      root.updateMatrixWorld(true);

      const isFx = (o) => {
        const n = (o.name || '').toLowerCase();
        return (
          o.isLight ||
          o.isSprite ||
          o.isPoints ||
          o.isLine ||
          /flame|fire|fuego|llama|smoke|humo|steam|vapor|spark|ember|glow|hotspot|marker|helper|debug|crack|grieta|_fractured|fracturedchunk|debris|rubble|escombro|water|agua/.test(n)
        );
      };
      const meshes = [];
      const lines = [];
      const walk = (o, depth, hidden) => {
        const skipped = skip.has(o) || isFx(o) || hidden || o.userData?.isFracturedChunk;
        if (dump && depth < 4) {
          const b = new THREE.Box3().setFromObject(o);
          lines.push(`${'  '.repeat(depth)}${o.type} "${o.name}" ${o.visible ? '' : '(oculto) '}${skipped ? '[fuera] ' : ''}` +
            (b.isEmpty() ? '' : `[${b.min.toArray().map((v) => v.toFixed(2))} .. ${b.max.toArray().map((v) => v.toFixed(2))}]`));
        }
        if (o.isMesh && !skipped && o.visible) meshes.push(o);
        for (const c of o.children) walk(c, depth + 1, skipped || !o.visible);
      };
      walk(root, 0, false);

      // Vanos de puerta (pivotes que no se exportan): caja de mundo de la hoja
      const doorBoxes = doors.map((d) => {
        const b = new THREE.Box3().setFromObject(d);
        return { min: b.min.toArray(), max: b.max.toArray() };
      });

      // Materiales nuevos (MeshStandard) con texturas reducidas
      const texCache = new Map();
      const shrink = (t, color, max = tex) => {
        if (!t || !t.image) return null;
        if (texCache.has(t)) return texCache.get(t);
        const img = t.image;
        const w = img.width || img.naturalWidth;
        const h = img.height || img.naturalHeight;
        if (!w || !h) return null;
        const s = Math.min(1, max / Math.max(w, h));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * s));
        c.height = Math.max(1, Math.round(h * s));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const nt = new THREE.CanvasTexture(c);
        nt.wrapS = t.wrapS;
        nt.wrapT = t.wrapT;
        nt.repeat.copy(t.repeat);
        nt.offset.copy(t.offset);
        nt.flipY = t.flipY;
        nt.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        // JPEG: los GLB quedan ~10 veces más livianos que con PNG (las texturas son procedurales, sin alfa)
        nt.userData.mimeType = 'image/jpeg';
        texCache.set(t, nt);
        return nt;
      };
      const matCache = new Map();
      const convert = (m) => {
        if (matCache.has(m)) return matCache.get(m);
        const nm = new THREE.MeshStandardMaterial({
          name: m.name || 'mat',
          color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
          map: shrink(m.map, true),
          normalMap: shrink(m.normalMap, false, tex / 2),
          roughnessMap: shrink(m.roughnessMap, false, tex / 2),
          roughness: m.roughness ?? 0.8,
          metalness: m.metalness ?? 0,
          vertexColors: Boolean(m.vertexColors),
          transparent: Boolean(m.transparent) && (m.opacity ?? 1) < 0.99,
          opacity: m.opacity ?? 1,
          side: m.side ?? THREE.FrontSide
        });
        if (m.normalScale) nm.normalScale.copy(m.normalScale);
        if (m.emissive) nm.emissive.copy(m.emissive);
        matCache.set(m, nm);
        return nm;
      };

      // Mallas en coordenadas de mundo (sin jerarquía), recentradas: base y = 0, centro XZ = 0
      const box = new THREE.Box3();
      for (const o of meshes) box.expandByObject(o);
      const center = box.getCenter(new THREE.Vector3());
      const shift = new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z);
      const out = new THREE.Group();
      out.name = 'casa';
      let tris = 0;
      for (const o of meshes) {
        let g = o.geometry.clone();
        // Sin atributos que el juego no usa (uv2, tangentes, colores raros) para no inflar el GLB
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(shift, o.matrixWorld));
        const mats = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
        if (Array.isArray(mats) && !g.groups.length) g.addGroup(0, g.index ? g.index.count : g.attributes.position.count, 0);
        if (!Array.isArray(mats) && !mats.vertexColors) g.deleteAttribute('color');
        const nm = new THREE.Mesh(g, mats);
        nm.name = o.name;
        out.add(nm);
        tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      }
      const size = box.getSize(new THREE.Vector3());
      const shiftV = [-center.x, -box.min.y, -center.z];
      const doorsLocal = doorBoxes.map((b) => ({
        min: b.min.map((v, i) => v + shiftV[i]),
        max: b.max.map((v, i) => v + shiftV[i])
      }));
      const info = { meshes: meshes.length, tris, size: size.toArray(), materials: matCache.size, doors: doorsLocal };
      if (dump) return { lines, info };
      const glb = await new GLTFExporter().parseAsync(out, { binary: true, maxTextureSize: tex });
      const bytes = new Uint8Array(glb);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { info, b64: btoa(bin) };
    },
    { build: proj.build, dump: DUMP, tex: TEX }
  );
  await page.close();
  return result;
}

await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** Comprime el GLB como el resto de modelos del juego (meshopt, se decodifica con MeshoptDecoder). */
async function compress(buf) {
  const doc = await io.readBinary(new Uint8Array(buf));
  await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  return Buffer.from(await io.writeBinary(doc));
}

/** @type {Record<string, any>} */
const data = {};
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true });
try {
  for (const proj of PROJECTS) {
    const r = await bakeProject(browser, proj);
    const i = r.info;
    console.log(
      `${proj.key.padEnd(20)} ${i.meshes} mallas, ${Math.round(i.tris)} triángulos, ${i.materials} materiales, ` +
        `${i.size.map((v) => v.toFixed(2)).join(' x ')} m, puertas: ${JSON.stringify(i.doors.map((d) => [d.min.map((v) => +v.toFixed(2)), d.max.map((v) => +v.toFixed(2))]))}`
    );
    if (DUMP) {
      console.log(r.lines.join('\n'));
      continue;
    }
    data[proj.key] = {
      dims: i.size.map((v) => +v.toFixed(3)),
      doors: i.doors.map((d) => [...d.min, ...d.max].map((v) => +v.toFixed(3)))
    };
    const buf = await compress(Buffer.from(r.b64, 'base64'));
    await fs.writeFile(path.join(OUT, `${proj.key}.glb`), buf);
    console.log(`  -> client/assets/models/structures/${proj.key}.glb (${(buf.length / 1024).toFixed(0)} KB)`);
  }
} finally {
  await browser.close();
}
if (!DUMP) {
  const lines = [
    '// shared/map/casas3d.data.js',
    '// GENERADO por tools/bake_casas_3d.mjs. No editar a mano.',
    '// Casas de "Modelos 3D/Elementos 3D/Casas 3D" horneadas a client/assets/models/structures/<clave>.glb:',
    '// dims = tamaño del modelo en metros (x, y, z; base en y = 0, centrado en XZ) y doors = hojas de puerta que se',
    '// quitaron del modelo (caja [x0, y0, z0, x1, y1, z1] en esas coordenadas): el juego pone ahí sus puertas.',
    '// @ts-check',
    '',
    '/** @type {Readonly<Record<string, { dims: number[], doors: number[][] }>>} */',
    `export const CASAS_3D = Object.freeze(${JSON.stringify(data, null, 2)});`,
    ''
  ];
  await fs.writeFile(path.join(ROOT, 'shared/map/casas3d.data.js'), lines.join('\n'));
  console.log('-> shared/map/casas3d.data.js');
}
