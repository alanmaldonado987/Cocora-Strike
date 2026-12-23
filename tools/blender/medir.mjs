// tools/blender/medir.mjs
// Mide un .glb exportado de Blender como lo hace el juego: láminas y cm máximos en cada postura, junto a un archivo de referencia.
// Uso: node tools/blender/medir.mjs <exportado.glb> <id> [--base <referencia.glb>]
//   (sin --base compara con el .glb que hoy usa el juego). El exportado se comprime y se prueba en una carpeta temporal.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fileOverrides, loadAvatars } from '../lib/avatarNode.mjs';
import { sweepBody, summarizeStretch } from '../lib/skinStretch.mjs';
import { characterFile } from '../../client/js/player/characterModels.js';

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const uno = flag('--uno');
const base = flag('--base');
const exportado = uno !== null ? null : args[0];
const id = uno !== null ? args[0] : args[1];
const aquí = path.dirname(fileURLToPath(import.meta.url));

if (uno !== null) {
  // Hijo: mide un solo archivo (el cargador guarda en caché por archivo: dos medidas en un proceso darían lo mismo)
  const archivo = path.basename(characterFile(id));
  if (uno) fileOverrides.set(archivo, uno);
  const create = await loadAvatars({ weapons: false });
  const a = create('T', 0, false, null, id);
  const r = sweepBody(a, { step: 0.125 });
  const s = summarizeStretch(r);
  console.log('JSON' + JSON.stringify({ sheets: s.sheets, max: s.max * 100, poses: r.worstOf }));
  process.exit(0);
}

if (!exportado || !id || !characterFile(id)) throw new Error('uso: medir.mjs <exportado.glb> <id> [--base referencia.glb]');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'medir-'));
const archivo = path.basename(characterFile(id));
const prep = (src, nombre) => {
  const dir = path.join(tmp, nombre);
  fs.mkdirSync(dir);
  execFileSync(process.execPath, [path.join(aquí, 'convertir.mjs'), 'cerrar', path.resolve(src), path.join(dir, archivo)], { stdio: 'ignore' });
  return path.join(dir, archivo);
};
const medir = (file) => {
  const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--uno', file || '', id], { encoding: 'utf8' });
  return JSON.parse(out.slice(out.indexOf('JSON') + 4));
};
const A = medir(base ? prep(base, 'base') : null);
const B = medir(prep(exportado, 'nuevo'));
console.log(`${id}: referencia ${A.sheets} láminas / ${A.max.toFixed(1)} cm  ->  nuevo ${B.sheets} láminas / ${B.max.toFixed(1)} cm`);
const rows = Object.keys(B.poses).map((k) => ({ k, a: A.poses[k] * 100, b: B.poses[k] * 100 }));
console.log('postura'.padEnd(16), 'ref cm'.padStart(7), 'nuevo cm'.padStart(9));
for (const r of rows.sort((x, y) => y.b - y.a - (x.b - x.a))) console.log(r.k.padEnd(16), r.a.toFixed(1).padStart(7), r.b.toFixed(1).padStart(9), r.b - r.a > 1 ? '  peor' : r.a - r.b > 1 ? '  mejor' : '');
fs.rmSync(tmp, { recursive: true, force: true });
