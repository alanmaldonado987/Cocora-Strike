// tools/visor_casas.mjs
// Servidor local y API para previsualizar todas las casas de "Modelos 3D/Elementos 3D/Casas 3D"
// (incluyendo las marcadas con NO_INCLUIR) e integrarlas al juego con npm run casas.
// Uso: node tools/visor_casas.mjs [--port 3333]

import express from 'express';
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CASAS_DIR = path.join(ROOT, 'Modelos 3D/Elementos 3D/Casas 3D');
const STRUCTURES_DIR = path.join(ROOT, 'client/assets/models/structures');
const DATA_FILE = path.join(ROOT, 'shared/map/casas3d.data.js');
const HTML_FILE = path.join(ROOT, 'tools/visor_casas.html');

const WHAT_RE = /(finca|casa|house|farm|home|model|hacienda|cabana|cabin|cottage|villa|building|edificio|vivienda|hut|choza|shack|rancho|bohio|lodge|hogar|pueblo|escuela|school|medic|hospital|clinic|tienda|iglesia|church|cantina|taberna)/i;
const BEST_RE = /(finca|casa|house|farm|home|hacienda|villa|cottage|cabin|hut|choza|rancho|bohio)/i;
const SOURCE_EXT = /\.(ts|tsx|js|mjs)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', 'public']);

const KNOWN_KEYS = {
  'destructible-3d-farm-house': 'finca_destructible',
  'V1_modular-colombian-farmhouse-model': 'finca_modular_v1',
  'V2_modular-colombian-farmhouse-model': 'finca_modular_v2',
  'v2_destructible-3d-farm-house': 'finca_destructible_v2',
  'Choza_3d-destructible-hut-model': 'choza_destructible'
};

function keyFor(folder) {
  if (KNOWN_KEYS[folder]) return KNOWN_KEYS[folder];
  const k = folder
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return k.startsWith('casa_') ? k : `casa_${k}`;
}

function sourceFiles(dir, base = dir, out = []) {
  for (const e of fss.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) sourceFiles(p, base, out);
    } else if (SOURCE_EXT.test(e.name) && !/\.(d|test|spec)\.ts$/.test(e.name) && !/^(main|App|index|vite\.config)\./.test(e.name)) {
      out.push(path.relative(base, p).replace(/\\/g, '/'));
    }
  }
  return out;
}

function scanProject(dir) {
  const builders = [];
  const components = [];
  const factories = [];
  for (const rel of sourceFiles(dir)) {
    const src = fss.readFileSync(path.join(dir, rel), 'utf8');
    const mod = rel.replace(SOURCE_EXT, '.js');
    for (const m of src.matchAll(/export\s+(?:default\s+)?(?:async\s+)?function\s+(\w+)\s*[<(]|export\s+const\s+(\w+)\s*=\s*(?:(?:React\.)?(?:forwardRef|memo)\b|(?:async\s*)?(?:function\b|\())/g)) {
      const name = m[1] || m[2];
      if (/^(generate|create|make|bake)\w*(textur|materi|pack|librar|atlas|palette)/i.test(name)) factories.push({ file: mod, name });
      else if (/^[A-Z]/.test(name) && /\.(tsx|jsx)$/.test(rel) && WHAT_RE.test(name)) components.push({ file: mod, name });
      else if (/^(build|create|make)/i.test(name) && WHAT_RE.test(name)) builders.push({ file: mod, name });
    }
  }
  const score = (n) => (BEST_RE.test(n) ? 0 : 1);
  builders.sort((a, b) => score(a.name) - score(b.name));
  components.sort((a, b) => score(a.name) - score(b.name));
  factories.sort((a, b) => Number(!/(pack|librar|all|set)/i.test(a.name)) - Number(!/(pack|librar|all|set)/i.test(b.name)));
  return { builders, components, factories };
}

function transpile(src, file) {
  const out = /\.(ts|tsx)$/.test(file)
    ? ts.transpileModule(src, {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
      }).outputText
    : src;
  const withExt = (m, a, p, b) => (/\.[a-z]+$/i.test(p) ? m.replace(/\.(ts|tsx)(['"])$/, '.js$2') : `${a}${p}.js${b}`);
  const KNOWN = /^(three|three\/|react|react\/|@react-three\/|zustand)/;
  const stub = (spec, names) => `const ${names} = __anyLib;`;
  let pre = '';
  const out2 = out.replace(/import\s+([^'";]+?)\s+from\s+['"]([^'"]+)['"];?/g, (m, what, spec) => {
    if (spec.startsWith('.') || spec.startsWith('/') || KNOWN.test(spec)) return m;
    pre ||= "import __anyLib from '/mini/any.js';\n";
    const parts = [];
    const ns = what.match(/\*\s+as\s+(\w+)/);
    const def = what.match(/^\s*(\w+)\s*(,|$)/);
    const named = what.match(/\{([^}]*)\}/);
    if (ns) parts.push(stub(spec, ns[1]));
    if (def) parts.push(stub(spec, def[1]));
    if (named) parts.push(`const { ${named[1].replace(/\btype\s+\w+\s*,?/g, '').replace(/\bas\b/g, ':')} } = __anyLib;`);
    return parts.join('\n');
  });
  return (pre + out2)
    .replace(/(from\s+['"])(\.{1,2}\/[^'"]+?)(['"])/g, withExt)
    .replace(/(import\(\s*['"])(\.{1,2}\/[^'"]+?)(['"])/g, withExt)
    .replace(/three\/examples\/jsm\//g, 'three/addons/');
}

const MINI = {
  'react.js': `export const Fragment = Symbol.for('mini.fragment');
export function createElement(type, props, ...children) {
  const p = { ...(props || {}) };
  if (children.length) p.children = children.length === 1 ? children[0] : children;
  return { $$mini: true, type, props: p };
}
export const forwardRef = (render) => (props) => render(props, props.ref ?? null);
export const memo = (c) => c;
export const useMemo = (f) => f();
export const useCallback = (f) => f;
export const useEffect = (f) => { f(); };
export const useLayoutEffect = useEffect;
export const useRef = (v = null) => ({ current: v });
export const useState = (v) => [typeof v === 'function' ? v() : v, () => {}];
export const useReducer = (r, i, init) => [init ? init(i) : i, () => {}];
export const useContext = (c) => c?.value;
export const useId = () => 'mini';
export const createContext = (value) => ({ value, Provider: ({ children }) => children });
export const Suspense = ({ children }) => children;
export default { createElement, Fragment, forwardRef, memo, useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState, useReducer, useContext, useId, createContext, Suspense };`,
  'jsx-runtime.js': `import { Fragment } from './react.js';
export { Fragment };
export function jsx(type, props) { return { $$mini: true, type, props: props || {} }; }
export const jsxs = jsx;
export const jsxDEV = jsx;`,
  'zustand.js': `function make(init) {
  let state;
  const set = (p) => { state = { ...state, ...(typeof p === 'function' ? p(state) : p) }; };
  const get = () => state;
  const hook = (sel) => (sel ? sel(state) : state);
  hook.getState = get;
  hook.setState = set;
  hook.subscribe = () => () => {};
  state = init(set, get, hook);
  return hook;
}
export const create = (init) => (init ? make(init) : make);
export const createStore = create;
export const useStore = (api, sel) => (sel ? sel(api.getState()) : api.getState());
export default create;`,
  'any.js': `const NOOP = new Proxy(function noop() {}, { get: (t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : NOOP), apply: () => NOOP, construct: () => NOOP });
export default NOOP;`,
  'r3f.js': `const pass = ({ children }) => children ?? null;
export const useFrame = () => {};
export const useThree = () => ({});
export const useLoader = () => null;
export const useTexture = () => null;
export const useGLTF = () => ({ scene: null });
export const extend = () => {};
export const Canvas = pass;
export const OrbitControls = () => null;
export const Environment = () => null;
export const Html = () => null;
export const Text = () => null;
export const ContactShadows = () => null;
export const Sky = () => null;
export const Stars = () => null;
export const Grid = () => null;
export const PerspectiveCamera = () => null;
export const Float = pass;
export const Center = pass;
export const Bounds = pass;
export default {};`
};

async function readBakedMap() {
  try {
    const mod = await import(`${pathToFileURL(DATA_FILE).href}?t=${Date.now()}`);
    return mod.CASAS_3D || {};
  } catch {
    return {};
  }
}

async function listHouses() {
  const bakedMap = await readBakedMap();
  const bakedByFolder = new Map();
  for (const [clave, info] of Object.entries(bakedMap)) {
    bakedByFolder.set(info.folder, { clave, ...info });
  }

  const houses = [];
  for (const e of fss.readdirSync(CASAS_DIR, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const dir = path.join(CASAS_DIR, e.name);
    const hasNoIncluir = fss.existsSync(path.join(dir, 'NO_INCLUIR'));
    const hiddenByPrefix = e.name.startsWith('_') || e.name.startsWith('.');
    let cfg = {};
    try {
      cfg = JSON.parse(fss.readFileSync(path.join(dir, 'casa.json'), 'utf8'));
    } catch {
      /* sin casa.json */
    }
    const clave = typeof cfg.clave === 'string' && /^[a-z][a-z0-9_]*$/.test(cfg.clave) ? cfg.clave : keyFor(e.name);
    const scan = scanProject(dir);
    const glbFile = fss.readdirSync(dir).find((f) => /\.glb$/i.test(f)) || null;
    const kind = scan.builders.length || scan.components.length ? 'project' : glbFile ? 'glb' : 'unknown';
    const baked = bakedByFolder.get(e.name) || null;
    let glbSizeKB = null;
    if (baked) {
      const glbPath = path.join(STRUCTURES_DIR, `${baked.clave}.glb`);
      if (fss.existsSync(glbPath)) {
        glbSizeKB = Math.round(fss.statSync(glbPath).size / 1024);
      }
    }
    houses.push({
      folder: e.name,
      kind,
      glbFile,
      included: !hasNoIncluir && !hiddenByPrefix,
      hasNoIncluir,
      hiddenByPrefix,
      integrated: Boolean(baked),
      clave: baked ? baked.clave : clave,
      config: {
        clave: cfg.clave || '',
        largo: Number(cfg.largo) > 0 ? Number(cfg.largo) : null,
        ancho: Number(cfg.ancho) > 0 ? Number(cfg.ancho) : null
      },
      baked: baked ? { ...baked, glbSizeKB } : null,
      scan
    });
  }
  houses.sort((a, b) => Number(b.integrated) - Number(a.integrated) || a.folder.localeCompare(b.folder));
  return houses;
}

function safeFolder(folder) {
  if (!folder || folder.includes('..') || folder.includes('/') || folder.includes('\\')) return null;
  const full = path.join(CASAS_DIR, folder);
  if (!fss.existsSync(full) || !fss.statSync(full).isDirectory()) return null;
  return full;
}

const app = express();
app.use(express.json());

app.get('/', async (_req, res) => {
  res.type('html').send(await fs.readFile(HTML_FILE, 'utf8'));
});

app.use('/three', express.static(path.join(ROOT, 'node_modules/three')));
app.use('/baked', express.static(STRUCTURES_DIR));

app.get('/mini/:name', (req, res) => {
  const body = MINI[req.params.name];
  if (!body) return res.status(404).send('// not found');
  res.type('application/javascript').send(body);
});

app.get('/mini/zustand-extra/*', (_req, res) => {
  res.type('application/javascript').send(
    'const id = (f) => f; export const persist = id; export const devtools = id; export const subscribeWithSelector = id; export const immer = id; export const combine = (a, f) => (set, get, api) => ({ ...a, ...f(set, get, api) }); export const createJSONStorage = () => null; export const shallow = Object.is; export const useShallow = id; export default id;'
  );
});

app.get('/glb/:folder/:file', (req, res) => {
  const dir = safeFolder(req.params.folder);
  if (!dir) return res.status(404).send('not found');
  const filePath = path.join(dir, path.basename(req.params.file));
  if (!fss.existsSync(filePath)) return res.status(404).send('not found');
  res.type('model/gltf-binary').sendFile(filePath);
});

app.get('/p/:folder/*', async (req, res) => {
  const dir = safeFolder(req.params.folder);
  if (!dir) return res.status(404).type('application/javascript').send('export default {};');
  const rel = (req.params[0] || '').replace(/\.js$/, '');
  for (const ext of ['.ts', '.tsx', '.js', '.mjs']) {
    const f = path.join(dir, rel + ext);
    if (!fss.existsSync(f)) continue;
    try {
      const code = transpile(await fs.readFile(f, 'utf8'), f);
      return res.type('application/javascript').send(code);
    } catch (e) {
      return res.status(500).type('application/javascript').send(`throw new Error(${JSON.stringify(e.message)});`);
    }
  }
  return res.type('application/javascript').send('export default {};');
});

app.get('/api/houses', async (_req, res) => {
  res.json({ houses: await listHouses() });
});

app.post('/api/houses/:folder/toggle-include', async (req, res) => {
  const dir = safeFolder(req.params.folder);
  if (!dir) return res.status(404).json({ error: 'Carpeta no encontrada' });
  const marker = path.join(dir, 'NO_INCLUIR');
  if (fss.existsSync(marker)) {
    await fs.unlink(marker);
  } else {
    await fs.writeFile(marker, 'Excluida del juego desde el Visor de Casas 3D.\n', 'utf8');
  }
  res.json({ houses: await listHouses() });
});

app.post('/api/houses/:folder/config', async (req, res) => {
  const dir = safeFolder(req.params.folder);
  if (!dir) return res.status(404).json({ error: 'Carpeta no encontrada' });
  const cfgPath = path.join(dir, 'casa.json');
  const next = {};
  const { clave, largo, ancho } = req.body || {};
  if (typeof clave === 'string' && clave.trim()) {
    if (!/^[a-z][a-z0-9_]*$/.test(clave.trim())) {
      return res.status(400).json({ error: 'La clave debe empezar por letra minúscula y usar solo a-z, 0-9 y _' });
    }
    next.clave = clave.trim();
  }
  if (largo !== null && largo !== '' && Number(largo) > 0) next.largo = Number(largo);
  if (ancho !== null && ancho !== '' && Number(ancho) >= 0.5 && Number(ancho) <= 2) next.ancho = Number(ancho);

  if (Object.keys(next).length === 0) {
    if (fss.existsSync(cfgPath)) await fs.unlink(cfgPath);
  } else {
    await fs.writeFile(cfgPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  }
  res.json({ houses: await listHouses() });
});

let baking = false;
app.post('/api/bake', async (_req, res) => {
  if (baking) return res.status(409).json({ error: 'Ya hay un horneado en curso' });
  baking = true;
  try {
    const result = await new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(ROOT, 'tools/bake_casas_3d.mjs')], { cwd: ROOT });
      let out = '';
      child.stdout.on('data', (d) => { out += d.toString(); });
      child.stderr.on('data', (d) => { out += d.toString(); });
      child.on('close', (code) => resolve({ ok: code === 0, code, output: out }));
      child.on('error', (err) => resolve({ ok: false, code: 1, output: String(err) }));
    });
    res.json({ ...result, houses: await listHouses() });
  } finally {
    baking = false;
  }
});

const portArg = process.argv.indexOf('--port');
const PORT = Number((portArg >= 0 ? process.argv[portArg + 1] : null) || process.env.PORT || 3333);

app.listen(PORT, () => {
  console.log(`Visor de Casas 3D listo en http://localhost:${PORT}`);
});
