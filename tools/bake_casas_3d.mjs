// tools/bake_casas_3d.mjs
// Integra en el juego, sin editar código, los modelos 3D de una carpeta de "Modelos 3D/Elementos 3D":
//   npm run casas     -> "Casas 3D": casas destructibles del mapa (shared/map/destructibleHouses.js)
//   npm run puentes   -> "Puentes": puentes sobre el río (shared/map/bridges.js)
// Cada subcarpeta es un modelo:
// - Proyecto con generador procedural (TypeScript/JavaScript + Three.js): se busca solo la función exportada que lo
//   arma (build…/create… con casa/finca/house… o puente/bridge… en el nombre) y, si necesita texturas o materiales,
//   la que los crea (generate…/create…/make…/bake… con Texture/Material/Pack/Library). También sirve un componente de
//   React Three Fiber (p. ej. <Bridge />): se dibuja con un intérprete mínimo de JSX a Three.js, sin instalar React.
//   Se ejecuta en Chrome sin ventana (Playwright) porque las texturas se pintan en <canvas>.
// - Carpeta con un .glb (sin proyecto): se usa ese modelo.
// - Carpetas que empiezan por "_" o "." o que tienen un archivo NO_INCLUIR se ignoran.
// Por cada modelo: client/assets/models/structures/<clave>.glb (solo el modelo intacto, en metros, base en y = 0 y
// centrado en XZ; sin luces, fuego/humo, trozos pre-rotos ni hojas de puerta; texturas JPEG reducidas y geometría
// meshopt) y su entrada en el archivo de datos de la colección (shared/map/casas3d.data.js o puentes3d.data.js).
// Casas: las hojas de puerta se reconocen por el nombre (door…/puerta…) o por lo que devuelve el generador
// (doorPivot, doors). Puentes: el largo queda a lo largo de X y se mide el tablero (largo, ancho y perfil de alturas)
// para apoyarlo a ras de la tierra. Luego se regeneran las cajas de colisión (tools/build_collision_proxy.mjs).
// Opcional en cada carpeta, casa.json / puente.json: { "largo": 12 } (metros del lado mayor; si el modelo no viene en
// metros), { "ancho": 1.3 } (agranda solo en horizontal, x y z, sin tocar la altura: cuartos más anchos con puertas y
// ventanas a la misma altura) y { "clave": "mi_modelo" } (nombre en el juego). Más de MAX_TRIS triángulos se simplifica solo.
// { "alto": 1.25 } hace lo mismo que "ancho" pero hacia arriba: techos, puertas, ventanas y altillo más altos, con la
// misma planta. Las escaleras quedan más empinadas: mide los peldaños después (node tools/medir_casas.mjs).
// casa.json admite además { "juntas": 0.05 } (metros; las rendijas más angostas que eso entre bloques o tablas del
// mismo material se cierran; 0.05 si no se pone, 0 = como venga) y { "muroContinuo": 2 } (los bloques unidos reciben
// una textura corrida, que se repite cada tantos metros, en vez de la textura entera en cada bloque).
// puente.json admite además { "paso": 4 }: metros libres entre barandas (4 si no se pone, para que pase un carro; 0 = como venga).
// Opciones: --puentes / --eventos (otra colección), --dump (solo lista la jerarquía, no escribe nada), --sin-colision.
// Guía corta: docs/CASAS_3D.md
/* global document */
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { chromium } from '@playwright/test';
import { NodeIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt, weld, simplify } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'client/assets/models/structures');
const DUMP = process.argv.includes('--dump');
const TEX = 512;
/** Triángulos máximos por modelo (las fincas actuales tienen 10 000 - 21 000). */
const MAX_TRIS = 40000;

/**
 * Colecciones de modelos. what: regex del nombre del generador/componente; keyPrefix: prefijo de las claves nuevas;
 * keys: claves fijas de los que ya estaban en el juego; tiny: largo (m) al que se lleva un modelo que no viene en metros.
 */
const COLLECTIONS = {
  casas: {
    label: 'casas',
    article: 'las',
    dir: 'Modelos 3D/Elementos 3D/Casas 3D',
    data: 'shared/map/casas3d.data.js',
    exportName: 'CASAS_3D',
    cfgFile: 'casa.json',
    keyPrefix: 'casa',
    what: /(finca|casa|house|farm|home|model|hacienda|cabana|cabin|cottage|villa|building|edificio|vivienda|hut|choza|shack|rancho|bohio|lodge|hogar|pueblo|escuela|school|medic|hospital|clinic|tienda|iglesia|church|cantina|taberna)/i,
    best: /(finca|casa|house|farm|home|hacienda|villa|cottage|cabin|hut|choza|rancho|bohio)/i,
    doors: true,
    bridge: false,
    tiny: 12,
    // Alto mínimo de la puerta (m): si el modelo la trae más baja, la casa se agranda entera
    doorMin: 2.5,
    keys: {
      'destructible-3d-farm-house': 'finca_destructible',
      'V1_modular-colombian-farmhouse-model': 'finca_modular_v1',
      'V2_modular-colombian-farmhouse-model': 'finca_modular_v2',
      'v2_destructible-3d-farm-house': 'finca_destructible_v2',
      'Choza_3d-destructible-hut-model': 'choza_destructible'
    }
  },
  eventos: {
    label: 'eventos',
    article: 'los',
    dir: 'Modelos 3D/Elementos 3D/Evento Navidad',
    data: 'shared/map/eventos3d.data.js',
    exportName: 'EVENTOS_3D',
    cfgFile: 'evento.json',
    keyPrefix: 'evento',
    what: /(tree|arbol|navidad|christmas|xmas|pesebre|evento|monument)/i,
    best: /(tree|arbol|navidad|christmas)/i,
    doors: false,
    bridge: false,
    tiny: 20,
    // Piezas grandes y muy detalladas (un árbol de 80 m): se simplifican menos
    maxTris: 110000,
    // Solo las carpetas de `keys`: en esta carpeta también están los regalos y el dron, que no son decorado del mapa.
    // El árbol de Navidad es el GLB de "Arbol" (reemplazó al proyecto animated-3d-christmas-tree).
    onlyKeys: true,
    keys: {
      Arbol: 'arbol_navidad'
    }
  },
  puentes: {
    label: 'puentes',
    article: 'los',
    dir: 'Modelos 3D/Elementos 3D/Puentes',
    data: 'shared/map/puentes3d.data.js',
    exportName: 'PUENTES_3D',
    cfgFile: 'puente.json',
    keyPrefix: 'puente',
    what: /(bridge|puente|pasarela)/i,
    best: /(bridge|puente)/i,
    doors: false,
    bridge: true,
    // Paso libre (m) entre barandas y torres: cabe el carro más ancho (Hummer, 2,2 m) con holgura a los lados
    paso: 4,
    tiny: 14,
    keys: {
      'V1_destructible-3d-wooden-bridge': 'puente_madera_v1',
      'V2_destructible-3d-wooden-bridge': 'puente_madera_v2'
    }
  }
};
const COL = COLLECTIONS[process.argv.includes('--puentes') ? 'puentes' : process.argv.includes('--eventos') ? 'eventos' : 'casas'];
const MAX_TRIS_COL = COL.maxTris ?? MAX_TRIS;
const CASAS = path.join(ROOT, COL.dir);
const DATA = path.join(ROOT, COL.data);
const KEY_OF_FOLDER = COL.keys;

/** Clave de juego para una carpeta: minúsculas, sin tildes, solo letras, números y "_". */
function keyFor(folder) {
  if (KEY_OF_FOLDER[folder]) return KEY_OF_FOLDER[folder];
  const k = folder
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const pre = `${COL.keyPrefix}_`;
  return k.startsWith(pre) ? k : `${pre}${k}`;
}

const SOURCE_EXT = /\.(ts|tsx|js|mjs)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', 'public']);

/** Archivos fuente de un proyecto (sin node_modules, dist, componentes de interfaz ni el arranque de la app). */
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

/**
 * Funciones exportadas útiles de un proyecto: generadores del modelo (build…/create…), componentes de React Three
 * Fiber que lo dibujan y fábricas de texturas/materiales.
 * @returns {{ builders: Array<{ file: string, name: string }>, components: Array<{ file: string, name: string }>, factories: Array<{ file: string, name: string }> }}
 */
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
      else if (/^[A-Z]/.test(name) && /\.(tsx|jsx)$/.test(rel) && COL.what.test(name)) components.push({ file: mod, name });
      else if (/^(build|create|make)/i.test(name) && COL.what.test(name)) builders.push({ file: mod, name });
    }
  }
  // Primero los generadores del modelo completo y las fábricas de juegos completos (pack/librería) frente a una textura
  const score = (n) => (COL.best.test(n) ? 0 : 1);
  builders.sort((a, b) => score(a.name) - score(b.name));
  components.sort((a, b) => score(a.name) - score(b.name));
  factories.sort((a, b) => Number(!/(pack|librar|all|set)/i.test(a.name)) - Number(!/(pack|librar|all|set)/i.test(b.name)));
  return { builders, components, factories };
}

/** Los modelos de la carpeta: proyectos con generador o componente, o carpetas con un .glb. */
function discover() {
  const out = [];
  for (const e of fss.readdirSync(CASAS, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('_') || e.name.startsWith('.')) continue;
    const dir = path.join(CASAS, e.name);
    if (fss.existsSync(path.join(dir, 'NO_INCLUIR'))) continue;
    if (COL.onlyKeys && !KEY_OF_FOLDER[e.name]) continue;
    // casa.json / puente.json (opcional): { "largo": metros del lado mayor, "clave": "nombre_en_el_juego" }
    let cfg = {};
    try {
      cfg = JSON.parse(fss.readFileSync(path.join(dir, COL.cfgFile), 'utf8'));
    } catch {
      /* sin archivo de opciones */
    }
    const key = typeof cfg.clave === 'string' && /^[a-z][a-z0-9_]*$/.test(cfg.clave) ? cfg.clave : keyFor(e.name);
    const largo = Number(cfg.largo) > 0 ? Number(cfg.largo) : 0;
    const ancho = Number(cfg.ancho) >= 0.5 && Number(cfg.ancho) <= 2 ? Number(cfg.ancho) : 1;
    const alto = Number(cfg.alto) >= 0.5 && Number(cfg.alto) <= 2 ? Number(cfg.alto) : 1;
    const paso = Number(cfg.paso) >= 0 ? Number(cfg.paso) : COL.paso ?? 0;
    const juntas = Number(cfg.juntas) >= 0 && Number(cfg.juntas) <= 0.15 ? Number(cfg.juntas) : 0.05;
    const muroContinuo = Number(cfg.muroContinuo) >= 0.5 && Number(cfg.muroContinuo) <= 8 ? Number(cfg.muroContinuo) : 0;
    const scan = scanProject(dir);
    if (scan.builders.length || scan.components.length) {
      out.push({ key, folder: e.name, dir, kind: 'project', largo, ancho, alto, paso, juntas, muroContinuo, ...scan });
      continue;
    }
    const glb = fss.readdirSync(dir).find((f) => /\.glb$/i.test(f));
    if (glb) out.push({ key, folder: e.name, dir, kind: 'glb', glb, largo, ancho, alto, paso, juntas, muroContinuo });
    else console.log(`  (se ignora "${e.name}": no tiene un generador, un componente ni un .glb)`);
  }
  const seen = new Set();
  for (const c of out) {
    let k = c.key;
    for (let i = 2; seen.has(k); i++) k = `${c.key}_${i}`;
    c.key = k;
    seen.add(k);
  }
  return out;
}

/** TS -> JS (ESM) con rutas relativas con extensión y three/examples -> three/addons. */
function transpile(src, file) {
  const out = /\.(ts|tsx)$/.test(file)
    ? ts.transpileModule(src, {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
      }).outputText
    : src;
  const withExt = (m, a, p, b) => (/\.[a-z]+$/i.test(p) ? m.replace(/\.(ts|tsx)(['"])$/, '.js$2') : `${a}${p}.js${b}`);
  // Librerías que no están en el mapa de imports de la página (clsx, iconos, sonido…): un objeto que no hace nada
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

const PAGE = `<!doctype html><html><head><script type="importmap">
{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/",
"react":"/mini/react.js","react/jsx-runtime":"/mini/jsx-runtime.js","react/jsx-dev-runtime":"/mini/jsx-runtime.js",
"@react-three/fiber":"/mini/r3f.js","@react-three/drei":"/mini/r3f.js",
"zustand":"/mini/zustand.js","zustand/":"/mini/zustand-extra/"}}
</script></head><body></body></html>`;

/**
 * React mínimo para dibujar una vez un componente de React Three Fiber: los hooks se ejecutan en el acto y el JSX
 * queda como árbol de elementos { type, props } que la página convierte en objetos de Three.js.
 */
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
  // Estado global con zustand: create(fn) devuelve un hook que lee el estado inicial (nada cambia en un horneado)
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
  // Cualquier otra librería que el modelo no necesite para dibujarse: todo lo que se pida existe y no hace nada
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

/** Ejecuta en la página el generador (o carga el .glb), limpia la casa y la exporta a GLB. */
async function bakeHouse(browser, casa) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log(`  [${casa.key}] error en la página: ${e.message}`));
  page.on('crash', () => console.log(`  [${casa.key}] la página se cerró (¿modelo o texturas demasiado grandes?)`));
  page.on('console', (m) => m.type() === 'error' && console.log(`  [${casa.key}] ${m.text()}`));
  const served = [];
  await page.route('http://bake.local/**', async (route) => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname);
    try {
      if (p === '/__served') return route.fulfill({ contentType: 'application/json', body: JSON.stringify(served) });
      if (p === '/' || p === '/index.html') return route.fulfill({ contentType: 'text/html', body: PAGE });
      if (p.startsWith('/three/')) {
        return route.fulfill({ contentType: 'text/javascript', body: await fs.readFile(path.join(ROOT, 'node_modules/three', p.slice(7))) });
      }
      if (p.startsWith('/glb/')) return route.fulfill({ contentType: 'model/gltf-binary', path: path.join(casa.dir, p.slice(5)) });
      if (p.startsWith('/mini/') && MINI[p.slice(6)]) return route.fulfill({ contentType: 'text/javascript', body: MINI[p.slice(6)] });
      if (p.startsWith('/mini/zustand-extra/')) {
        // zustand/middleware y compañía: los middlewares devuelven la misma función de estado
        return route.fulfill({ contentType: 'text/javascript', body: 'const id = (f) => f; export const persist = id; export const devtools = id; export const subscribeWithSelector = id; export const immer = id; export const combine = (a, f) => (set, get, api) => ({ ...a, ...f(set, get, api) }); export const createJSONStorage = () => null; export const shallow = Object.is; export const useShallow = id; export default id;' });
      }
      if (p.startsWith('/p/')) {
        const rel = p.slice(3).replace(/\.js$/, '');
        for (const ext of ['.ts', '.tsx', '.js', '.mjs']) {
          const f = path.join(casa.dir, rel + ext);
          if (!fss.existsSync(f)) continue;
          if (!served.includes(p)) served.push(p);
          return route.fulfill({ contentType: 'text/javascript', body: transpile(await fs.readFile(f, 'utf8'), f) });
        }
        // Hojas de estilo, imágenes o dependencias que el generador no necesita: módulo vacío
        return route.fulfill({ contentType: 'text/javascript', body: 'export default {};' });
      }
      return route.fulfill({ status: 404, body: 'no' });
    } catch (e) {
      return route.fulfill({ status: 500, body: String(e) });
    }
  });
  await page.goto('http://bake.local/');
  const result = await page
    .evaluate(
    async ({ casa, dump, tex }) => {
      const THREE = await import('three');
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');

      // ---- 1. La casa: el .glb o lo que devuelve el generador del proyecto ----
      /** @type {any} */
      let made = null;
      /** Módulos del proyecto que se cargaron (pueden declarar piezas: { kind: 'shutter', group }) */
      const loadedModules = new Set();
      let how = '';
      if (casa.kind === 'glb') {
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
        const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`/glb/${encodeURIComponent(casa.glb)}`);
        made = gltf.scene;
        how = casa.glb;
      } else {
        const load = async (f) => {
          try {
            const mod = await import(`/p/${f.file}`);
            loadedModules.add(mod);
            return mod;
          } catch {
            return null;
          }
        };
        const looksLikeHouse = (r) => {
          const root = r?.isObject3D ? r : r && (r.root || r.rootGroup || r.scene || r.group || Object.values(r).find((v) => v?.isObject3D));
          if (!root?.isObject3D) return null;
          let n = 0;
          root.traverse((o) => { if (o.isMesh) n++; });
          return n >= 5 ? root : null;
        };
        const factories = [];
        for (const f of casa.factories) {
          const mod = await load(f);
          if (typeof mod?.[f.name] === 'function') factories.push([f.name, mod[f.name]]);
        }
        for (const b of casa.builders) {
          const mod = await load(b);
          const fn = mod?.[b.name];
          if (typeof fn !== 'function') continue;
          const attempts = [[`${b.name}()`, () => fn()], ...factories.map(([n, f]) => [`${b.name}(${n}())`, () => fn(f())])];
          for (const [label, call] of attempts) {
            try {
              const r = await call();
              if (looksLikeHouse(r)) {
                made = r;
                how = label;
                // Si el módulo trae una función que ubica las piezas (updatePoses, applyState…), se aplica una vez
                for (const [n, f] of Object.entries(mod)) {
                  if (typeof f === 'function' && f !== fn && /^(update|apply|settle|snap|place)\w*(pose|state|transform|layout|parts)/i.test(n)) {
                    try {
                      f(r, 1, true);
                      how += ` + ${n}()`;
                    } catch {
                      /* no aplicaba */
                    }
                  }
                }
                break;
              }
            } catch {
              /* siguiente combinación */
            }
          }
          if (made) break;
        }
        // Componentes de React Three Fiber (<Bridge />…): se dibujan una vez con el React mínimo de /mini
        if (!made && casa.components.length) {
          const { Fragment } = await import('/mini/react.js');
          // Props que el componente no recibe del juego (daño, callbacks): todo vale 0 y llamarlo no hace nada
          const ZERO = new Proxy(function zero() {}, {
            get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'length' ? 0 : k === Symbol.iterator ? function* () { yield 0; } : k === 'then' ? undefined : ZERO),
            apply: () => ZERO
          });
          const props = new Proxy({}, { get: (t, k) => (k === 'ref' || k === 'children' ? null : ZERO) });
          const set = (obj, k, v) => {
            const path = k.split('-');
            let o = obj;
            for (let i = 0; i < path.length - 1; i++) o = o?.[path[i]];
            const last = path[path.length - 1];
            if (!o) return;
            const cur = o[last];
            if (cur?.isColor) cur.set(v);
            else if (cur?.copy && v && typeof v === 'object' && (v.isVector3 || v.isEuler || v.isQuaternion || v.isMatrix4)) cur.copy(v);
            else if (cur?.set && Array.isArray(v)) cur.set(...v);
            else if (cur?.setScalar && typeof v === 'number') cur.setScalar(v);
            else o[last] = v;
          };
          const apply = (obj, p) => {
            for (const [k, v] of Object.entries(p)) {
              if (['children', 'args', 'attach', 'key', 'ref', 'object', 'dispose'].includes(k) || /^on[A-Z]/.test(k)) continue;
              set(obj, k, v);
            }
            if (p.ref && typeof p.ref === 'object' && 'current' in p.ref) p.ref.current = obj;
            else if (typeof p.ref === 'function' && !p.ref.name?.includes('zero')) {
              try {
                p.ref(obj);
              } catch {
                /* ref de interfaz: no importa al horneado */
              }
            }
          };
          const draw = (el, parent) => {
            if (el == null || typeof el !== 'object') return;
            if (Array.isArray(el)) return el.forEach((c) => draw(c, parent));
            if (!el.$$mini) return;
            const { type, props: p } = el;
            if (type === Fragment) return draw(p.children, parent);
            if (typeof type === 'function') return draw(type(p), parent);
            if (type === 'primitive') {
              if (p.object?.isObject3D) {
                apply(p.object, p);
                parent.add(p.object);
              }
              return;
            }
            const C = type[0].toUpperCase() + type.slice(1);
            if (/Light$|Camera$|^Fog/.test(C)) return;
            if (/Geometry$/.test(C) && THREE[C]) {
              if (parent.isMesh) parent.geometry = new THREE[C](...(p.args || []));
              return;
            }
            if (/Material$/.test(C) && THREE[C]) {
              const m = new THREE[C]();
              apply(m, p);
              if (parent.isMesh) parent.material = m;
              return;
            }
            const Ctor = THREE[C];
            if (typeof Ctor !== 'function') return draw(p.children, parent);
            const obj = new Ctor(...(p.args || []));
            apply(obj, p);
            parent.add(obj);
            draw(p.children, obj);
          };
          for (const c of casa.components) {
            const mod = await load(c);
            const Comp = mod?.[c.name] ?? (typeof mod?.default === 'function' && mod.default.name === c.name ? mod.default : null);
            if (typeof Comp !== 'function') continue;
            try {
              const g = new THREE.Group();
              draw({ $$mini: true, type: Comp, props }, g);
              if (looksLikeHouse(g)) {
                made = g;
                how = `<${c.name} />`;
                break;
              }
            } catch (e) {
              console.error(`<${c.name} />: ${e.message}`);
            }
          }
        }
        if (!made) return { error: `ningún generador ni componente armó el modelo (probados: ${[...casa.builders, ...casa.components].map((b) => b.name).join(', ')})` };
      }
      const root = made.isObject3D ? made : made.root || made.rootGroup || made.scene || made.group || Object.values(made).find((v) => v?.isObject3D);
      root.updateMatrixWorld(true);

      // ---- 2. Hojas de puerta: las que dice el generador o, si no, por el nombre ----
      const DOOR_NAME = /^(door|puerta)/i;
      const NOT_DOOR = /(frame|marco|jamb|fractur|chunk|debris|handle_only)/i;
      let doors = [];
      if (!casa.doors) {
        /* puentes: sin puertas */
      } else if (made.doorPivot?.isObject3D) doors.push(made.doorPivot);
      if (casa.doors && Array.isArray(made.doors)) for (const d of made.doors) if ((d?.pivot || d)?.isObject3D) doors.push(d.pivot || d);
      if (casa.doors && !doors.length) {
        const found = [];
        const inFractured = (o) => {
          for (let p = o; p; p = p.parent) if (/fractur/i.test(p.name || '')) return true;
          return false;
        };
        root.traverse((o) => { if (o !== root && DOOR_NAME.test(o.name || '') && !NOT_DOOR.test(o.name) && !inFractured(o)) found.push(o); });
        // La más profunda de cada rama (un grupo "door_leaves" con varias hojas no cuenta como una sola puerta)
        doors = found.filter((o) => !found.some((k) => k !== o && k.parent && (() => { for (let p = k.parent; p; p = p.parent) if (p === o) return true; return false; })()));
      }
      const skip = new Set(doors);

      // ---- 2b. Ventanas: vidrios y contraventanas. Se quitan del modelo: el juego pone en cada vano un vidrio que se
      // rompe solo y, si la ventana tenía contraventanas, hojas que se abren con E y se pueden romper a tiros.
      const GLASS_NAME = /(glass|vidrio|cristal)/i;
      const SHUTTER_NAME = /(shutter|postigo|contraventana)/i;
      const PIVOT_NAME = /(pivot|pivote|bisagra|hinge)/i;
      const underFractured = (o) => {
        for (let p = o; p; p = p.parent) if (/fractur/i.test(p.name || '')) return true;
        return false;
      };
      // Vano abierto: una ventana que es solo el hueco, sin vidrio ni hojas (las de una escuela de pueblo). El modelo la
      // marca con una caja invisible del tamaño del hueco llamada vano_<nombre>; sale en `windows` con -1 contraventanas
      // y el juego le pone solo el alféizar para saltarla
      const VANO_NAME = /^(vano|hueco)[_-]/i;
      const glassNodes = new Set();
      const shutterNodes = new Set();
      const vanoNodes = new Set();
      // Una hoja de contraventana: menos de 2 m de ancho y alto, y sin vidrios adentro (no un grupo de varias ventanas)
      const isLeaf = (o) => {
        const sz = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
        if (Math.max(sz.x, sz.y, sz.z) > 2.2) return false;
        let glass = false;
        o.traverse((c) => { if (c.isMesh && GLASS_NAME.test(c.name || '')) glass = true; });
        return !glass;
      };
      if (casa.doors) {
        // Piezas declaradas por el proyecto en arreglos exportados ({ kind: 'shutter', group: Object3D }, …), también en
        // los módulos que el componente cargó por dentro
        for (const f of await (await fetch('/__served')).json()) {
          try {
            loadedModules.add(await import(f));
          } catch {
            /* no se pudo */
          }
        }
        for (const mod of loadedModules) {
          for (const v of Object.values(mod)) {
            if (!Array.isArray(v)) continue;
            for (const e of v) {
              const kind = String(e?.kind ?? e?.type ?? e?.tipo ?? '');
              const obj = [e?.group, e?.pivot, e?.mesh, e?.object].find((o) => o?.isObject3D);
              if (!obj) continue;
              if (SHUTTER_NAME.test(kind) && isLeaf(obj)) shutterNodes.add(obj);
              else if (GLASS_NAME.test(kind)) glassNodes.add(obj);
            }
          }
        }
        root.traverse((o) => {
          if (o === root || skip.has(o) || underFractured(o)) return;
          const n = o.name || '';
          if (VANO_NAME.test(n)) {
            vanoNodes.add(o);
            return;
          }
          const mat = o.isMesh && !Array.isArray(o.material) ? o.material : null;
          if (o.isMesh && (GLASS_NAME.test(n) || (mat?.transparent && (mat.opacity ?? 1) < 0.8))) glassNodes.add(o);
          if (SHUTTER_NAME.test(n) && isLeaf(o)) {
            // La hoja entera: subir mientras el padre sea su bisagra/pivote o parte de la misma contraventana
            let top = o;
            while (top.parent && top.parent !== root && (PIVOT_NAME.test(top.parent.name || '') || SHUTTER_NAME.test(top.parent.name || '')) && isLeaf(top.parent)) top = top.parent;
            shutterNodes.add(top);
          }
        });
        // Grupos-pivote sin nombre de contraventana pero que solo contienen hojas (p. ej. "Ventana_Pivote_Izq")
        root.traverse((o) => {
          if (o === root || shutterNodes.has(o) || !PIVOT_NAME.test(o.name || '') || doors.includes(o)) return;
          let has = false;
          o.traverse((c) => { if (c !== o && shutterNodes.has(c)) has = true; });
          if (has) shutterNodes.add(o);
        });
      }
      const within = (o, set) => {
        for (let p = o.parent; p; p = p.parent) if (set.has(p)) return true;
        return false;
      };
      for (const o of [...shutterNodes]) if (within(o, shutterNodes)) shutterNodes.delete(o);
      for (const o of [...glassNodes]) if (within(o, glassNodes) || within(o, shutterNodes) || shutterNodes.has(o)) glassNodes.delete(o);
      for (const o of [...glassNodes, ...shutterNodes, ...vanoNodes]) skip.add(o);
      // Agrupar por ventana: vidrios que se tocan (a 25 cm) y las contraventanas a menos de 1 m de ellos
      const boxOf = (o) => new THREE.Box3().setFromObject(o);
      /** @type {Array<{ box: THREE.Box3, shutters: number }>} */
      const windowsRaw = [];
      for (const g of glassNodes) {
        const b = boxOf(g);
        if (b.isEmpty()) continue;
        const hit = windowsRaw.find((w) => w.box.clone().expandByScalar(0.25).intersectsBox(b));
        if (hit) hit.box.union(b);
        else windowsRaw.push({ box: b, shutters: 0 });
      }
      for (const sh of shutterNodes) {
        const b = boxOf(sh);
        if (b.isEmpty()) continue;
        let best = null;
        let bestD = 1.0;
        for (const w of windowsRaw) {
          if (w.shutters < 0) continue;
          const d = w.box.distanceToPoint(b.getCenter(new THREE.Vector3()));
          if (d < bestD) {
            bestD = d;
            best = w;
          }
        }
        if (best) best.shutters++;
        else windowsRaw.push({ box: b, shutters: 1 });
      }
      for (const v of vanoNodes) {
        const b = boxOf(v);
        if (!b.isEmpty()) windowsRaw.push({ box: b, shutters: -1 });
      }

      // ---- 3. Mallas de la casa intacta (sin efectos, trozos pre-rotos, ocultos ni puertas) ----
      const isFx = (o) => {
        const n = (o.name || '').toLowerCase();
        return (
          o.isLight || o.isSprite || o.isPoints || o.isLine ||
          /flame|fire|fuego|llama|smoke|humo|steam|vapor|spark|ember|glow|hotspot|marker|helper|debug|crack|grieta|_fractured|fracturedchunk|debris|rubble|escombro|water|agua/.test(n)
        );
      };
      const meshes = [];
      const lines = [];
      const walk = (o, depth, hidden) => {
        const skipped = skip.has(o) || isFx(o) || hidden || o.userData?.isFracturedChunk;
        if (dump && depth < 4) {
          const b = new THREE.Box3().setFromObject(o);
          lines.push(`${'  '.repeat(depth)}${o.type} "${o.name}" ${o.visible ? '' : '(oculto) '}${skip.has(o) ? '[puerta] ' : skipped ? '[fuera] ' : ''}` +
            (b.isEmpty() ? '' : `[${b.min.toArray().map((v) => v.toFixed(2))} .. ${b.max.toArray().map((v) => v.toFixed(2))}]`));
        }
        if (o.isMesh && !skipped && o.visible) meshes.push(o);
        for (const c of o.children) walk(c, depth + 1, skipped || !o.visible);
      };
      walk(root, 0, false);
      const windowBoxes = windowsRaw.map((w) => ({ min: w.box.min.toArray(), max: w.box.max.toArray(), shutters: w.shutters }));
      const doorBoxes = doors.map((d) => {
        const b = new THREE.Box3().setFromObject(d);
        return { min: b.min.toArray(), max: b.max.toArray() };
      });

      // ---- 4. Materiales MeshStandard con texturas reducidas (JPEG) ----
      const texCache = new Map();
      const shrink = (t, color, max = tex, keepAlpha = false) => {
        if (!t || !t.image) return null;
        const cacheKey = keepAlpha ? `${t.uuid}|alpha` : t;
        if (texCache.has(cacheKey)) return texCache.get(cacheKey);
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
        // JPEG: los GLB quedan ~10 veces más livianos que con PNG. Las texturas con recorte o transparencia (agujas
        // de pino, hojas, letreros) van en PNG: el JPEG no guarda el canal alfa y las tarjetas se verían como cuadros
        nt.userData.mimeType = keepAlpha ? 'image/png' : 'image/jpeg';
        texCache.set(cacheKey, nt);
        return nt;
      };
      const matCache = new Map();
      const convert = (m) => {
        if (matCache.has(m)) return matCache.get(m);
        // Recorte por transparencia (alphaMode MASK) o mezcla (BLEND) con la textura: se conserva el canal alfa
        const usesAlpha = (m.alphaTest ?? 0) > 0 || Boolean(m.transparent) || Boolean(m.alphaMap);
        const nm = new THREE.MeshStandardMaterial({
          name: m.name || 'mat',
          color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
          map: shrink(m.map, true, tex, usesAlpha),
          alphaMap: shrink(m.alphaMap, false, tex, true),
          alphaTest: m.alphaTest ?? 0,
          normalMap: shrink(m.normalMap, false, tex / 2),
          roughnessMap: shrink(m.roughnessMap, false, tex / 2),
          roughness: m.roughness ?? 0.8,
          metalness: m.metalness ?? 0,
          vertexColors: Boolean(m.vertexColors),
          // Transparente si el original lo era (mezcla con el alfa de la textura o con opacity), salvo el recorte (MASK)
          transparent: Boolean(m.transparent) && (!((m.alphaTest ?? 0) > 0) || (m.opacity ?? 1) < 0.99),
          opacity: m.opacity ?? 1,
          side: m.side ?? THREE.FrontSide
        });
        if (m.normalScale) nm.normalScale.copy(m.normalScale);
        // La emisión se conserva (luces, faroles), salvo la blanca sin mapa que traen algunos GLB y deja todo "quemado"
        const whiteGlow = m.emissive && !m.emissiveMap && m.emissive.r > 0.98 && m.emissive.g > 0.98 && m.emissive.b > 0.98;
        if (m.emissive && !whiteGlow) {
          nm.emissive.copy(m.emissive);
          nm.emissiveIntensity = m.emissiveIntensity ?? 1;
        }
        matCache.set(m, nm);
        return nm;
      };

      // ---- 5. Todo en coordenadas de mundo, recentrado (base y = 0, centro XZ = 0) y en metros ----
      const box = new THREE.Box3();
      for (const o of meshes) box.expandByObject(o);
      if (box.isEmpty()) return { error: 'la casa no tiene mallas' };
      const center = box.getCenter(new THREE.Vector3());
      const raw = box.getSize(new THREE.Vector3());
      const longest = Math.max(raw.x, raw.z);
      // casa.json { "largo": m } manda; un modelo de menos de 3 m (exportado a tamaño 1, como los de Meshy) se lleva a 12 m
      let scale = 1;
      let scaled = '';
      if (casa.largo > 0) {
        scale = casa.largo / longest;
        scaled = `escalada a ${casa.largo} m de largo (casa.json)`;
      } else if (longest < 3) {
        scale = casa.tiny / longest;
        scaled = `escalado a ${casa.tiny} m de largo (el modelo no venía en metros; ajusta con { "largo": … })`;
      }
      // A la medida del personaje (1,8 m): la puerta más baja de la casa queda de al menos DOOR_MIN m de alto
      if (casa.doors && !(casa.largo > 0) && doorBoxes.length) {
        const doorH = Math.min(...doorBoxes.map((b) => b.max[1] - b.min[1])) * scale;
        if (doorH > 0.5 && doorH < casa.doorMin) {
          const k = Math.min(1.8, casa.doorMin / doorH, 24 / (longest * scale));
          scale *= k;
          scaled = `${scaled ? `${scaled}; ` : ''}agrandada x${k.toFixed(2)} para que la puerta mida ${(doorH * k).toFixed(2)} m (el personaje mide 1,8 m)`;
        }
      }
      // casa.json { "ancho": k }: agranda en x y z (no en y) después de ajustar la puerta, así el alto del interior no cambia
      const ancho = casa.ancho > 0 ? casa.ancho : 1;
      if (ancho !== 1) scaled = `${scaled ? `${scaled}; ` : ''}ensanchada x${ancho} en horizontal (casa.json)`;
      // casa.json { "alto": k }: lo mismo hacia arriba (techos, puertas, ventanas y altillo más altos, misma planta)
      const alto = casa.alto > 0 ? casa.alto : 1;
      if (alto !== 1) scaled = `${scaled ? `${scaled}; ` : ''}subida x${alto} en altura (casa.json)`;
      const shift = new THREE.Matrix4()
        .makeScale(scale * ancho, scale * alto, scale * ancho)
        .multiply(new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z));
      const out = new THREE.Group();
      out.name = 'casa';
      let tris = 0;
      for (const o of meshes) {
        const g = o.geometry.clone();
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
        if (!g.attributes.normal) g.computeVertexNormals();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(shift, o.matrixWorld));
        const mats = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
        if (Array.isArray(mats) && !g.groups.length) g.addGroup(0, g.index ? g.index.count : g.attributes.position.count, 0);
        if (!Array.isArray(mats) && !mats.vertexColors && g.attributes.color) g.deleteAttribute('color');
        const nm = new THREE.Mesh(g, mats);
        nm.name = o.name;
        // Grupo del modelo al que pertenece la pieza (hijo directo de la raíz, p. ej. "Papa_Noel"): queda en los
        // extras del GLB para elegir piezas por grupo (colisión del árbol: ERA_PROXY_PARTS)
        const path = [];
        for (let a = o; a && a !== root; a = a.parent) path.unshift(a);
        // Se saltan los envoltorios de un solo hijo (la raíz "Cocora_Strike_2027" de un GLB, por ejemplo)
        const top = path.find((a) => a.parent && a.parent.children.length > 1);
        if (top && top !== o && top.name) nm.userData.grupo = top.name;
        out.add(nm);
        tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      }
      // Piezas con las mismas texturas que solo cambian de tono (un material por tabla, por ejemplo): el tono pasa a
      // color por vértice y comparten un material. Se ven igual y el juego las dibuja con una llamada en vez de cientos.
      const byTextures = new Map();
      for (const m of out.children) {
        const mat = m.material;
        // Solo piezas con textura y sin brillo propio: las luces de colores y los materiales lisos quedan como están
        if (Array.isArray(mat) || mat.transparent || !mat.map || mat.emissive.getHex() !== 0) continue;
        const k = [mat.map?.uuid, mat.normalMap?.uuid, mat.roughnessMap?.uuid, mat.side, mat.alphaTest, Math.round(mat.roughness * 10), Math.round(mat.metalness * 10)].join('|');
        if (!byTextures.has(k)) byTextures.set(k, []);
        byTextures.get(k).push(m);
      }
      for (const list of byTextures.values()) {
        if (new Set(list.map((m) => m.material)).size < 2) continue;
        const shared = list[0].material.clone();
        shared.color.set(0xffffff);
        shared.vertexColors = true;
        for (const m of list) {
          const g = m.geometry;
          const n = g.attributes.position.count;
          const c = m.material.color;
          const prev = m.material.vertexColors ? g.attributes.color : null;
          const col = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) {
            col[i * 3] = c.r * (prev ? prev.getX(i) : 1);
            col[i * 3 + 1] = c.g * (prev ? prev.getY(i) : 1);
            col[i * 3 + 2] = c.b * (prev ? prev.getZ(i) : 1);
          }
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
          m.material = shared;
        }
      }
      // ---- 5b. Juntas. Un muro hecho de bloques o tablas sueltos (cajas del mismo material separadas unos centímetros,
      // pensadas para caer una a una) deja rendijas por las que se ve el otro lado. Las caras enfrentadas de dos cajas
      // a menos de casa.juntas m se llevan al punto medio. Solo casas: el tablero de un puente conserva sus rendijas.
      let joints = 0;
      let continuous = 0;
      if (casa.doors && casa.juntas > 0) {
        const TOL = 0.025;
        const blocks = [];
        for (const m of out.children) {
          if (Array.isArray(m.material)) continue;
          const P = m.geometry.attributes.position;
          // Una caja de BoxGeometry sin girar: 24 vértices, todos en las esquinas de su caja envolvente
          if (P.count !== 24) continue;
          const b = new THREE.Box3().setFromBufferAttribute(P);
          const lo = b.min.toArray();
          const hi = b.max.toArray();
          let boxy = true;
          for (let i = 0; i < P.count && boxy; i++) {
            const v = [P.getX(i), P.getY(i), P.getZ(i)];
            for (let a = 0; a < 3; a++) if (Math.min(v[a] - lo[a], hi[a] - v[a]) > TOL) boxy = false;
          }
          if (boxy) blocks.push({ m, min: lo, max: hi, nmin: [...lo], nmax: [...hi], key: m.material.map ? m.material.map.uuid : m.material.uuid, joined: false });
        }
        for (let a = 0; a < 3; a++) {
          for (const A of blocks) {
            for (const B of blocks) {
              if (A === B || A.key !== B.key) continue;
              const gap = B.min[a] - A.max[a];
              // (también las que ya se tocan a ras: gap ~ 0)
              if (gap < -0.0005 || gap > casa.juntas) continue;
              // Enfrentadas: se solapan en los otros dos ejes (los bloques trabados solo se solapan a medias)
              let facing = true;
              for (const o of [(a + 1) % 3, (a + 2) % 3]) {
                const overlap = Math.min(A.max[o], B.max[o]) - Math.max(A.min[o], B.min[o]);
                if (overlap < Math.min(0.05, 0.3 * Math.min(A.max[o] - A.min[o], B.max[o] - B.min[o]))) facing = false;
              }
              if (!facing) continue;
              // A ras, sin montarse: dos caras en el mismo plano con tonos distintos parpadean entre sí. Que no quede una
              // rendija de décimas de milímetro depende de compress(): todas las piezas con la misma rejilla
              const mid = (A.max[a] + B.min[a]) / 2;
              A.nmax[a] = Math.max(A.nmax[a], mid);
              B.nmin[a] = Math.min(B.nmin[a], mid);
              A.joined = B.joined = true;
              joints++;
            }
          }
        }
        for (const k of blocks) {
          if (!k.joined) continue;
          const g = k.m.geometry;
          const P = g.attributes.position;
          for (let i = 0; i < P.count; i++) {
            const v = [P.getX(i), P.getY(i), P.getZ(i)];
            // Cada vértice va a la esquina que le toca de la caja nueva: una tabla girada unas décimas de grado queda
            // recta, que si no deja una cuña abierta contra la de al lado
            for (let a = 0; a < 3; a++) v[a] = v[a] - k.min[a] < k.max[a] - v[a] ? k.nmin[a] : k.nmax[a];
            P.setXYZ(i, v[0], v[1], v[2]);
          }
          P.needsUpdate = true;
          // casa.json { "muroContinuo": m }: la textura corre por todo el muro (se repite en espejo cada m metros, así
          // no necesita ser continua en sus bordes) en vez de ir entera en cada bloque
          const N = g.attributes.normal;
          const U = g.attributes.uv;
          if (casa.muroContinuo > 0 && N && U && k.m.material.map) {
            for (let i = 0; i < P.count; i++) {
              const ax = Math.abs(N.getX(i));
              const ay = Math.abs(N.getY(i));
              const az = Math.abs(N.getZ(i));
              const u = ay >= ax && ay >= az ? P.getX(i) : ax >= az ? P.getZ(i) : P.getX(i);
              const w = ay >= ax && ay >= az ? P.getZ(i) : P.getY(i);
              U.setXY(i, u / casa.muroContinuo, w / casa.muroContinuo);
            }
            U.needsUpdate = true;
            for (const t of [k.m.material.map, k.m.material.normalMap, k.m.material.roughnessMap]) {
              if (t) t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
            }
            continuous++;
          }
        }
      }
      const size = raw.clone().multiplyScalar(scale);
      size.x *= ancho;
      size.y *= alto;
      size.z *= ancho;
      const shiftV = [-center.x, -box.min.y, -center.z];
      const doorsLocal = doorBoxes
        .map((b) => ({ min: b.min.map((v, i) => (v + shiftV[i]) * scale), max: b.max.map((v, i) => (v + shiftV[i]) * scale) }))
        // Una hoja de puerta de verdad: de 1,6 a 3,5 m de alto y de 0,5 a 2 m de ancho
        .filter((d) => {
          const h = d.max[1] - d.min[1];
          const w = Math.max(d.max[0] - d.min[0], d.max[2] - d.min[2]);
          return h > 1.6 && h < 3.5 && w > 0.5 && w < 2.0;
        })
        .map((d) => ({ min: d.min.map((v, i) => (i === 1 ? v * alto : v * ancho)), max: d.max.map((v, i) => (i === 1 ? v * alto : v * ancho)) }));
      // ---- 6. Puentes: el largo a lo largo de X y la medida del tablero (para apoyarlo a ras de la tierra) ----
      let bridge = null;
      let removedForPath = 0;
      if (casa.bridge) {
        if (size.z > size.x) {
          for (const m of out.children) m.geometry.rotateY(Math.PI / 2);
          size.set(size.z, size.y, size.x);
        }
        out.updateMatrixWorld(true);
        const ray = new THREE.Raycaster();
        const down = new THREE.Vector3(0, -1, 0);
        // Superficies que toca un rayo vertical en (x, z), de arriba abajo
        const hitsAt = (x, z) => {
          ray.set(new THREE.Vector3(x, size.y + 1, z), down);
          return ray.intersectObject(out, true).map((h) => h.point.y);
        };
        // Tablero cerca de (x, z) a la altura `ref` (±0,35 m): entre tablas hay ranuras, así que se mira un entorno de
        // 20 cm x 60 cm; por encima pueden pasar vigas y cables y por debajo largueros y postes
        const deckNear = (x, ref, z = 0) => {
          let best = -Infinity;
          for (let dx = -0.2; dx <= 0.2 + 1e-6; dx += 0.1) {
            for (let dz = -0.3; dz <= 0.3 + 1e-6; dz += 0.15) {
              for (const y of hitsAt(x + dx, z + dz)) if (Math.abs(y - ref) < 0.35 && y > best) best = y;
            }
          }
          return best;
        };
        // En el centro del puente el tablero es lo primero que toca el rayo (las sogas y vigas van a los lados)
        let ref = -Infinity;
        for (let dx = -0.5; dx <= 0.5 + 1e-6; dx += 0.1) for (const dz of [0, 0.2, -0.2]) ref = Math.max(ref, hitsAt(dx, dz)[0] ?? -Infinity);
        if (!Number.isFinite(ref)) return { error: 'no se encontró el tablero del puente en el centro' };
        const step = 0.25;
        const xs = [];
        for (let x = -size.x / 2; x <= size.x / 2 + 1e-6; x += step) xs.push(x);
        const c = xs.findIndex((x) => x >= -step / 2);
        const ys = new Array(xs.length).fill(-Infinity);
        ys[c] = deckNear(xs[c], ref);
        // Se sigue el tablero hacia cada extremo, cada punto a la altura del anterior (sin huecos de más de 0,5 m)
        const grow = (dir) => {
          let last = c;
          for (let i = c + dir; i >= 0 && i < xs.length && Math.abs(i - last) * step <= 0.5; i += dir) {
            const y = deckNear(xs[i], ys[last]);
            if (Number.isFinite(y)) {
              ys[i] = y;
              last = i;
            }
          }
          return last;
        };
        if (!Number.isFinite(ys[c])) ys[c] = ref;
        const i0 = grow(-1);
        const i1 = grow(1);
        let half = Math.min(-xs[i0], xs[i1]);
        const profile = [];
        for (let x = -half; x <= half + 1e-6; x += 0.5) {
          const k = Math.max(i0, Math.min(i1, Math.round((x + size.x / 2) / step)));
          let y = ys[k];
          for (let d = 1; !Number.isFinite(y) && d < 6; d++) y = Number.isFinite(ys[k - d]) ? ys[k - d] : ys[k + d];
          profile.push(+y.toFixed(3));
        }
        // Ancho: hasta donde sigue habiendo tablero a esa altura, a lo ancho
        const mid = ys[c];
        let w0 = 0;
        let w1 = 0;
        while (w1 < size.z / 2 && Number.isFinite(deckNearZ(w1 + 0.05))) w1 += 0.05;
        while (w0 < size.z / 2 && Number.isFinite(deckNearZ(-(w0 + 0.05)))) w0 += 0.05;
        function deckNearZ(z) {
          let best = -Infinity;
          for (let dx = -0.6; dx <= 0.6 + 1e-6; dx += 0.1) for (const y of hitsAt(xs[c] + dx, z)) if (Math.abs(y - mid) < 0.25) best = Math.max(best, y);
          return best;
        }
        // El paso sobre el tablero queda libre: se quitan las piezas que lo cruzan entre la rodilla y la cabeza (p. ej.
        // tirantes en X de las torres puestos sobre el camino)
        const clearHalfZ = Math.max(0.3, (w0 + w1) / 2 - 0.35);
        // Altura más alta del tablero entre x0 y x1
        const deckTop = (x0, x1) => {
          let top = -Infinity;
          for (let k = 0; k < profile.length; k++) {
            const x = -half + k * 0.5;
            if (x >= x0 - 0.5 && x <= x1 + 0.5) top = Math.max(top, profile[k]);
          }
          return top;
        };
        const box = new THREE.Box3();
        const blocking = out.children.filter((m) => {
          box.setFromObject(m);
          // También 2,5 m más allá de cada extremo: por ahí se sube, a la altura del extremo del tablero
          if (box.max.x < -half - 2.5 || box.min.x > half + 2.5 || box.max.z < -clearHalfZ || box.min.z > clearHalfZ) return false;
          const top = deckTop(Math.max(-half, Math.min(half, box.min.x)), Math.min(half, Math.max(-half, box.max.x)));
          // Entera por encima del tablero desde la rodilla (0,3 m) y por debajo de la cabeza (1,9 m)
          return Number.isFinite(top) && box.min.y > top + 0.3 && box.min.y < top + 1.9;
        });
        for (const m of blocking) out.remove(m);
        removedForPath = blocking.length;
        // Paso libre: lo que hay entre las piezas de los lados (barandas, torres, tirantes) desde la rodilla hasta la cabeza
        let clear = (w0 + w1) / 2;
        for (const m of out.children) {
          box.setFromObject(m);
          if (box.max.x < -half || box.min.x > half || (box.min.z < 0 && box.max.z > 0)) continue;
          const top = deckTop(Math.max(-half, box.min.x), Math.min(half, box.max.x));
          if (box.max.y > top + 0.3 && box.min.y < top + 1.9) clear = Math.min(clear, Math.abs(box.min.z), Math.abs(box.max.z));
        }
        // Ensanche hasta `paso` m: cada lado se corre entero hacia afuera (postes, sogas y torres no se deforman) y las
        // piezas que cruzan el puente (tablones, travesaños) se alargan por el centro, con la veta a su tamaño
        const push = casa.paso > 0 ? Math.max(0, casa.paso / 2 - clear) : 0;
        if (push > 0) {
          const core = Math.min(0.3, clear / 2);
          for (const m of out.children) {
            const g = m.geometry;
            const p = g.attributes.position;
            const uv = g.attributes.uv;
            box.setFromObject(m);
            const across = box.min.z < -core && box.max.z > core;
            const grow = across ? (box.max.z - box.min.z + 2 * push) / (box.max.z - box.min.z) : 1;
            if (across && uv) {
              // Eje de la textura que corre a lo ancho: el que más cambia con z
              let cu = 0;
              let cv = 0;
              const I = g.index;
              const n = I ? I.count : p.count;
              for (let t = 0; t < n; t++) {
                const e = t % 3 === 2 ? t - 2 : t + 1;
                const a = I ? I.getX(t) : t;
                const b = I ? I.getX(e) : e;
                const dz = Math.abs(p.getZ(b) - p.getZ(a));
                cu += dz * Math.abs(uv.getX(b) - uv.getX(a));
                cv += dz * Math.abs(uv.getY(b) - uv.getY(a));
              }
              for (let i = 0; i < uv.count; i++) {
                if (cu >= cv) uv.setX(i, uv.getX(i) * grow);
                else uv.setY(i, uv.getY(i) * grow);
              }
              for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
                for (const k of ['map', 'normalMap', 'roughnessMap']) if (mat[k]) mat[k].wrapS = mat[k].wrapT = THREE.RepeatWrapping;
              }
            }
            for (let i = 0; i < p.count; i++) {
              const z = p.getZ(i);
              p.setZ(i, Math.abs(z) > core ? z + Math.sign(z) * push : (z * (core + push)) / core);
            }
            p.needsUpdate = true;
            g.computeBoundingBox();
            g.computeBoundingSphere();
          }
          size.z += 2 * push;
          w0 += push;
          w1 += push;
          scaled = `${scaled ? `${scaled}; ` : ''}ensanchado ${(2 * push).toFixed(2)} m: paso libre de ${(clear * 2).toFixed(2)} a ${casa.paso.toFixed(2)} m`;
        }
        // Peldaños de la entrada (más de 15 cm de subida cada 0,5 m): un carro no los sube. El tablero útil empieza en la
        // plataforma y la tierra del mapa llega a esa altura, con los peldaños enterrados debajo
        let stairs = 0;
        const rise = (i) => profile[i + 1] - profile[i];
        const last = profile.length - 1;
        while (casa.paso > 0 && stairs < 6 && Math.max(rise(stairs), -rise(last - 1 - stairs)) > 0.15) stairs++;
        if (stairs) {
          half -= stairs * 0.5;
          profile.splice(profile.length - stairs, stairs);
          profile.splice(0, stairs);
          scaled = `${scaled}; peldaños de la entrada bajo tierra (${(stairs * 0.5).toFixed(1)} m a cada lado)`;
        }
        bridge = { half: +half.toFixed(3), endY: +((profile[0] + profile[profile.length - 1]) / 2).toFixed(3), width: +(w0 + w1).toFixed(3), step: 0.5, profile };
      }
      const windowsLocal = windowBoxes
        .map((b) => ({ min: b.min.map((v, i) => (v + shiftV[i]) * scale), max: b.max.map((v, i) => (v + shiftV[i]) * scale), shutters: b.shutters }))
        // Un vano de ventana de verdad: de 25 cm a 3 m de alto y de ancho
        .filter((w) => {
          const h = w.max[1] - w.min[1];
          const wd = Math.max(w.max[0] - w.min[0], w.max[2] - w.min[2]);
          return h > 0.25 && h < 3 && wd > 0.25 && wd < 3;
        })
        .map((w) => ({ ...w, min: w.min.map((v, i) => (i === 1 ? v * alto : v * ancho)), max: w.max.map((v, i) => (i === 1 ? v * alto : v * ancho)) }));
      // ground: altura (m, ya horneado) del origen del modelo original, que es el nivel del piso (las raíces y el follaje
      // de un árbol pueden bajar de ahí)
      const ground = +(-box.min.y * scale).toFixed(3);
      const info = { ground, how, scaled, joints, continuous, bridge, removedForPath, windows: windowsLocal, meshes: meshes.length, tris, size: size.toArray(), materials: new Set(out.children.flatMap((m) => (Array.isArray(m.material) ? m.material : [m.material]))).size, doors: doorsLocal };
      if (dump) return { lines, info };
      const glb = await new GLTFExporter().parseAsync(out, { binary: true, maxTextureSize: tex });
      const bytes = new Uint8Array(glb);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { info, b64: btoa(bin) };
    },
    {
      casa: {
        kind: casa.kind,
        glb: casa.glb,
        largo: casa.largo,
        ancho: casa.ancho,
        alto: casa.alto ?? 1,
        paso: casa.paso,
        juntas: casa.juntas ?? 0,
        muroContinuo: casa.muroContinuo ?? 0,
        builders: casa.builders || [],
        components: casa.components || [],
        factories: casa.factories || [],
        doors: COL.doors,
        bridge: COL.bridge,
        tiny: COL.tiny,
        doorMin: COL.doorMin ?? 0
      },
      dump: DUMP,
      tex: TEX
    }
    )
    .catch((e) => ({ error: `el navegador no pudo con el modelo (${e.message.split('\n')[0]}); si es muy pesado, redúcelo o expórtalo con texturas de 2K como máximo` }));
  await page.close().catch(() => {});
  return result;
}

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.ERROR))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/**
 * Comprime el GLB como el resto de modelos del juego (meshopt, se decodifica con MeshoptDecoder). Si la casa pasa de
 * MAX_TRIS triángulos se simplifica (cada casa del mapa se trocea en el cliente: con demasiados triángulos pesa).
 */
/**
 * @param {boolean} oneGrid todas las piezas se redondean con la misma rejilla (la del modelo entero) y no cada una con
 *   la suya: dos piezas que se tocan a ras quedan con sus caras exactamente en el mismo sitio, sin la rendija de décimas
 *   de milímetro por la que se cuela la luz. Con 14 bits son pasos de ~1 mm en una casa de 20 m.
 */
async function compress(buf, tris, oneGrid = false) {
  const doc = await io.readBinary(new Uint8Array(buf));
  if (tris > MAX_TRIS_COL) {
    await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: MAX_TRIS_COL / tris, error: 0.01, lockBorder: false }));
  }
  await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizationVolume: oneGrid ? 'scene' : 'mesh' }));
  return Buffer.from(await io.writeBinary(doc));
}

const casas = discover();
console.log(`${COL.label[0].toUpperCase()}${COL.label.slice(1)} en "${path.relative(ROOT, CASAS)}": ${casas.map((c) => `${c.folder} -> ${c.key}`).join(', ') || 'ninguno'}`);
if (!casas.length) process.exit(1);

// Modelos que ya estaban horneados (para borrar los GLB de los que se quitaron de la carpeta)
let previous = {};
try {
  previous = (await import(`${pathToFileURL(DATA).href}?t=${Date.now()}`))[COL.exportName];
} catch {
  /* primera vez */
}

/** @type {Record<string, any>} */
const data = {};
let failed = 0;
const launch = () => chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true });
let browser = await launch();
try {
  for (const casa of casas) {
    // Un modelo demasiado pesado puede tumbar el navegador: se abre otro para la casa siguiente
    if (!browser.isConnected()) browser = await launch();
    const r = await bakeHouse(browser, casa).catch((e) => ({ error: `no se pudo abrir el modelo (${e.message.split('\n')[0]})` }));
    if (r.error) {
      failed++;
      console.log(`✖ ${casa.folder}: ${r.error}`);
      // Si ya estaba en el juego se conserva la versión anterior; si es nueva, queda fuera hasta que se arregle
      if (previous?.[casa.key]) {
        data[casa.key] = previous[casa.key];
        console.log('  se conserva la versión que ya estaba en el juego');
      }
      continue;
    }
    const i = r.info;
    console.log(
      `✔ ${casa.key.padEnd(22)} ${i.how}: ${i.meshes} mallas, ${Math.round(i.tris)} triángulos, ${i.materials} materiales, ` +
        `${i.size.map((v) => v.toFixed(2)).join(' x ')} m, ${i.doors.length} puertas`
    );
    if (i.scaled) console.log(`  · ${i.scaled}`);
    if (i.joints) console.log(`  · ${i.joints} juntas cerradas entre bloques${i.continuous ? `; ${i.continuous} bloques con la textura corrida` : ''}`);
    if (COL.doors && (i.size[1] < 2.5 || Math.max(i.size[0], i.size[2]) > 40)) console.log('  ⚠ medidas raras: ajusta el tamaño con casa.json { "largo": metros }');
    if (i.tris > MAX_TRIS_COL) console.log(`  · ${Math.round(i.tris)} triángulos: se simplifica a unos ${MAX_TRIS_COL}`);
    if (COL.doors) {
      const open = i.windows.filter((w) => w.shutters < 0).length;
      console.log(`  · ${i.windows.length} ventanas (${i.windows.filter((w) => w.shutters > 0).length} con contraventanas${open ? `, ${open} sin vidrio` : ''})`);
    }
    if (COL.doors && !i.doors.length) console.log('  ⚠ sin puertas: nombra las hojas door_… o puerta_… para poder entrar');
    if (i.removedForPath) console.log(`  · se quitaron ${i.removedForPath} piezas que tapaban el paso sobre el tablero`);
    if (i.bridge) console.log(`  · tablero de ${(i.bridge.half * 2).toFixed(2)} m x ${i.bridge.width.toFixed(2)} m, extremos a ${i.bridge.endY.toFixed(2)} m de alto`);
    if (DUMP) {
      console.log(r.lines.join('\n'));
      continue;
    }
    data[casa.key] = COL.bridge
      ? { folder: casa.folder, dims: i.size.map((v) => +v.toFixed(3)), deck: i.bridge }
      : !COL.doors
      ? { folder: casa.folder, dims: i.size.map((v) => +v.toFixed(3)), ground: Math.max(0, i.ground) }
      : {
          folder: casa.folder,
          dims: i.size.map((v) => +v.toFixed(3)),
          doors: i.doors.map((d) => [...d.min, ...d.max].map((v) => +v.toFixed(3))),
          windows: i.windows.map((w) => [...w.min, ...w.max, w.shutters].map((v) => +v.toFixed(3)))
        };
    const buf = await compress(Buffer.from(r.b64, 'base64'), i.tris, Boolean(COL.doors));
    await fs.writeFile(path.join(OUT, `${casa.key}.glb`), buf);
    console.log(`  -> client/assets/models/structures/${casa.key}.glb (${(buf.length / 1024).toFixed(0)} KB)`);
  }
} finally {
  await browser.close().catch(() => {});
}

if (!DUMP) {
  for (const key of Object.keys(previous || {})) {
    if (data[key]) continue;
    await fs.rm(path.join(OUT, `${key}.glb`), { force: true });
    console.log(`  - ${key}: ya no está en la carpeta, se quitó su GLB`);
  }
  const lines = !COL.bridge && !COL.doors
    ? [
        `// ${COL.data}`,
        '// GENERADO por tools/bake_casas_3d.mjs (npm run eventos). No editar a mano.',
        `// Modelos de "${COL.dir}" horneados a client/assets/models/structures/<clave>.glb: dims = tamaño`,
        '// en metros (x, y, z; base en y = 0, centrado en XZ). Los coloca shared/map/buildings.js (decorado de evento).',
        '// @ts-check',
        '',
        '/** @type {Readonly<Record<string, { folder: string, dims: number[], ground?: number }>>} */',
        `export const ${COL.exportName} = Object.freeze(${JSON.stringify(data, null, 2)});`,
        ''
      ]
    : COL.bridge
    ? [
        '// shared/map/puentes3d.data.js',
        '// GENERADO por tools/bake_casas_3d.mjs (npm run puentes). No editar a mano.',
        '// Puentes de "Modelos 3D/Elementos 3D/Puentes" horneados a client/assets/models/structures/<clave>.glb, con el',
        '// largo a lo largo de X (base en y = 0, centrados en XZ). deck: tablero, de x = -half a +half; endY = altura de',
        '// sus extremos, width = ancho, profile = altura cada `step` m (por donde se camina).',
        '// @ts-check',
        '',
        '/** @type {Readonly<Record<string, { folder: string, dims: number[], deck: { half: number, endY: number, width: number, step: number, profile: number[] } }>>} */',
        `export const PUENTES_3D = Object.freeze(${JSON.stringify(data, null, 2)});`,
        ''
      ]
    : [
        '// shared/map/casas3d.data.js',
        '// GENERADO por tools/bake_casas_3d.mjs (npm run casas). No editar a mano.',
        '// Casas de "Modelos 3D/Elementos 3D/Casas 3D" horneadas a client/assets/models/structures/<clave>.glb:',
        '// dims = tamaño del modelo en metros (x, y, z; base en y = 0, centrado en XZ) y doors = hojas de puerta que se',
        '// quitaron del modelo (caja [x0, y0, z0, x1, y1, z1] en esas coordenadas): el juego pone ahí sus puertas;',
        '// windows = vanos de ventana [x0, y0, z0, x1, y1, z1, contraventanas] (vidrio que se rompe y hojas que se abren).',
        '// @ts-check',
        '',
        '/** @type {Readonly<Record<string, { folder: string, dims: number[], doors: number[][], windows: number[][] }>>} */',
        `export const CASAS_3D = Object.freeze(${JSON.stringify(data, null, 2)});`,
        ''
      ];
  await fs.writeFile(DATA, lines.join('\n'));
  console.log(`-> ${COL.data}`);
  if (!process.argv.includes('--sin-colision')) {
    console.log('\nCajas de colisión (tools/build_collision_proxy.mjs)…');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/build_collision_proxy.mjs')], { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  console.log(`\nListo: ${COL.article} ${COL.label} aparecen en el mapa la próxima vez que arranque el servidor.`);
  if (failed) {
    console.log(`⚠ ${failed} carpeta(s) no se pudieron integrar (ver arriba).`);
    process.exitCode = 1;
  }
}
