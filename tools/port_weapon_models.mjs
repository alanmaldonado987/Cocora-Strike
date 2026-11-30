// tools/port_weapon_models.mjs
// Porta a JavaScript (módulos ES servidos tal cual por Express, sin bundler ni CDN) los generadores procedurales de
// armas escritos en TypeScript dentro de "Modelos 3D":
//   - "Armas v2" (idéntico a "Armas v3"): 7 armas de fuego + granadas, bombas, lanzacohetes y armas caseras.
//   - "Armas V1_cuerpo_acuerpo": 14 armas blancas (machetes, peinillas, cuchillos).
// Solo se portan los módulos de modelos/materiales (nada de React, efectos ni audio).
//
// Uso: node tools/port_weapon_models.mjs
// Requiere el TypeScript del proyecto (devDependency). `--noCheck` emite sin comprobar tipos: el código fuente
// importa tipos de librerías que el juego no instala.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODELS = path.join(ROOT, 'Modelos 3D');
const TSC = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

const JOBS = [
  {
    name: 'armasV2',
    srcRoot: path.join(MODELS, 'Armas v2', 'generate-threejs-weapon-models', 'src', 'weapons'),
    files: ['index.ts', 'types.ts', 'materials.ts', 'textures.ts', 'geometryHelpers.ts', 'models/*.ts'],
    out: path.join(MODELS, 'armasV2')
  },
  {
    name: 'armasMelee',
    srcRoot: path.join(MODELS, 'Armas V1_cuerpo_acuerpo', 'threejs-modular-weapon-system', 'src'),
    files: ['data/catalog.ts', 'three/MeleeWeaponFactory.ts', 'three/bladeProfile.ts', 'three/textures.ts'],
    out: path.join(MODELS, 'armasMelee'),
    // La única dependencia externa (delaunator) se sustituye por una triangulación Delaunay propia
    rewrite: { delaunator: './delaunay.js' },
    extraFiles: { 'delaunay.js': path.join(ROOT, 'tools', 'delaunay.js') }
  }
];

function expand(srcRoot, pattern) {
  if (!pattern.includes('*')) return [path.join(srcRoot, pattern)];
  const dir = path.join(srcRoot, path.dirname(pattern));
  return fs.readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => path.join(dir, f));
}

// Añade la extensión .js a los imports relativos y sustituye paquetes externos por módulos locales
function fixImports(file, rewrite = {}) {
  let src = fs.readFileSync(file, 'utf8');
  src = src.replace(/(from\s+['"])(\.{1,2}\/[^'"]+?)(['"])/g, (m, a, spec, b) => (spec.endsWith('.js') ? m : `${a}${spec}.js${b}`));
  src = src.replace(/(import\s+['"])(\.{1,2}\/[^'"]+?)(['"])/g, (m, a, spec, b) => (spec.endsWith('.js') ? m : `${a}${spec}.js${b}`));
  for (const [pkg, local] of Object.entries(rewrite)) {
    src = src.replaceAll(`from '${pkg}'`, `from '${local}'`).replaceAll(`from "${pkg}"`, `from "${local}"`);
  }
  const header = `// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.\n`;
  fs.writeFileSync(file, header + src);
}

for (const job of JOBS) {
  const files = job.files.flatMap((p) => expand(job.srcRoot, p));
  fs.rmSync(job.out, { recursive: true, force: true });
  execFileSync(process.execPath, [
    TSC,
    '--outDir', job.out,
    '--rootDir', job.srcRoot,
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--noCheck',
    '--skipLibCheck',
    '--isolatedModules',
    '--removeComments', 'false',
    ...files
  ], { stdio: 'inherit' });
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const outFiles = walk(job.out).filter((f) => f.endsWith('.js'));
  for (const f of outFiles) {
    // Los módulos en subcarpetas (three/, data/) resuelven el sustituto local desde la raíz del paquete portado
    const rel = path.relative(path.dirname(f), job.out).split(path.sep).join('/') || '.';
    const rewrite = Object.fromEntries(Object.entries(job.rewrite || {}).map(([k, v]) => [k, `${rel}/${v.replace('./', '')}`]));
    fixImports(f, rewrite);
  }
  for (const [name, src] of Object.entries(job.extraFiles || {})) fs.copyFileSync(src, path.join(job.out, name));
  console.log(`${job.name}: ${outFiles.length} módulos -> ${path.relative(ROOT, job.out)}`);
}
