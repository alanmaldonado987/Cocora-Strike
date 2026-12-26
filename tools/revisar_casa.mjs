// tools/revisar_casa.mjs
// Revisa el modelo por código de una casa de "Modelos 3D/Elementos 3D/Casas 3D" sin abrir el visor ni hornearla: lo
// arma con materiales de mentira (las texturas necesitan un navegador) y dice qué mide, cuántas piezas y triángulos
// tiene, y qué puertas, vidrios y contraventanas reconocería el juego. Avisa lo que no cumple las reglas de
// docs/CREAR_CASAS_3D.md y docs/CASAS_3D.md («Que no se sienta pequeña por dentro»).
//
//   node tools/revisar_casa.mjs casa-pueblo-colombiano
//   node tools/revisar_casa.mjs casa-pueblo-colombiano --piezas     (lista todas las piezas con su caja)
//
// Solo carpetas con src/model/houseBuilder.ts (o .js) que exporte una función build…(paleta).
// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CASAS = path.join(ROOT, 'Modelos 3D', 'Elementos 3D', 'Casas 3D');

const DOOR = /^(door|puerta)[_-]/i;
const GLASS = /^(glass|vidrio|cristal)[_-]/i;
const SHUTTER = /^(shutter|postigo|contraventana)[_-]/i;

/** Arma el modelo de una carpeta y devuelve su raíz. */
export async function buildFromFolder(folder) {
  const dir = path.join(CASAS, folder);
  const file = ['src/model/houseBuilder.ts', 'src/model/houseBuilder.js'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
  if (!file) throw new Error(`"${folder}" no tiene src/model/houseBuilder.ts`);
  const src = fs.readFileSync(file, 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  // Se escribe dentro del proyecto para que `three` se resuelva; fuera de git (node_modules)
  const tmpDir = path.join(ROOT, 'node_modules', '.cache', 'revisar_casa');
  fs.mkdirSync(tmpDir, { recursive: true });
  const tmp = path.join(tmpDir, `${folder.replace(/[^\w-]/g, '_')}_${Date.now()}.mjs`);
  fs.writeFileSync(tmp, js);
  try {
    const mod = await import(pathToFileURL(tmp).href);
    const name = Object.keys(mod).find((k) => /^build/i.test(k) && typeof mod[k] === 'function');
    if (!name) throw new Error('no exporta ninguna función build…');
    // Paleta de mentira: cualquier material que pida existe (uno distinto por nombre)
    const made = new Map();
    const palette = new Proxy({}, {
      get: (_t, key) => {
        if (typeof key !== 'string') return undefined;
        if (!made.has(key)) made.set(key, Object.assign(new THREE.MeshStandardMaterial(), { name: key }));
        return made.get(key);
      }
    });
    const result = mod[name](palette);
    const root = result?.isObject3D ? result : result?.root;
    if (!root?.isObject3D) throw new Error(`${name}() no devolvió un modelo`);
    root.updateMatrixWorld(true);
    return { root, name, materials: [...made.keys()] };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** Medidas y piezas del modelo, y lo que no cumple. */
export function inspect(root) {
  const box = new THREE.Box3();
  const meshes = [];
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const b = new THREE.Box3().setFromObject(o);
    box.union(b);
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    meshes.push({ name: o.name, mat: o.material?.name || '', min: b.min.toArray(), max: b.max.toArray(), grupo: o.userData?.grupo || '' });
  });
  // Una hoja puede ser la malla o su grupo padre
  const tagged = (re) => {
    const out = [];
    root.traverse((o) => {
      if (!re.test(o.name || '')) return;
      let p = o.parent;
      while (p && !re.test(p.name || '')) p = p.parent;
      if (p) return; // ya contada por su padre
      const b = new THREE.Box3().setFromObject(o);
      if (!b.isEmpty()) out.push({ name: o.name, min: b.min.toArray(), max: b.max.toArray() });
    });
    return out;
  };
  const doors = tagged(DOOR);
  const glass = tagged(GLASS);
  const shutters = tagged(SHUTTER);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const issues = [];
  const dim = (b) => ({ w: Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]), h: b.max[1] - b.min[1] });
  if (Math.abs(box.min.y) > 0.05) issues.push(`la base no está en y = 0 (empieza en ${box.min.y.toFixed(2)})`);
  if (Math.abs(center.x) > 0.6 || Math.abs(center.z) > 0.6) issues.push(`no está centrada en XZ (centro ${center.x.toFixed(2)}, ${center.z.toFixed(2)})`);
  if (!doors.length) issues.push('sin hojas de puerta (door_… o puerta_…): la casa quedaría cerrada');
  // Piso: la base de las puertas (como en el juego)
  const floorY = doors.length ? Math.min(...doors.map((d) => d.min[1])) : 0;
  // Dos hojas juntas hacen una puerta doble: cuenta el ancho de las dos
  const pairWidth = (d) => {
    const other = doors.find((o) => o !== d && Math.abs(o.min[1] - d.min[1]) < 0.05 && Math.hypot((o.min[0] + o.max[0] - d.min[0] - d.max[0]) / 2, (o.min[2] + o.max[2] - d.min[2] - d.max[2]) / 2) < dim(d).w + 0.1);
    return dim(d).w + (other ? dim(other).w : 0);
  };
  for (const d of doors) {
    const { w, h } = dim(d);
    if (h < 2.4) issues.push(`${d.name}: ${h.toFixed(2)} m de alto (mínimo 2,5; el horneado agranda TODA la casa hasta que mida 2,5)`);
    if (pairWidth(d) < 1.4) issues.push(`${d.name}: ${w.toFixed(2)} m de ancho (mínimo 1,4)`);
    if (w > 2.0) issues.push(`${d.name}: ${w.toFixed(2)} m de ancho (una hoja de más de 2 m se descarta; una doble son dos hojas juntas)`);
  }
  // La entrada va en la fachada +z (el frente que mira a la calle)
  const front = doors.filter((d) => (d.min[2] + d.max[2]) / 2 > box.max.z - Math.max(3.5, size.z * 0.3));
  if (doors.length && !front.length) issues.push('ninguna puerta en la fachada +z (el frente de la casa)');
  for (const g of glass) {
    const sill = g.min[1] - floorY;
    if (sill > 1.15) issues.push(`${g.name}: el vano empieza a ${sill.toFixed(2)} m (para ver hacia afuera y saltarla, 0,9 a 1,1 m sobre el piso)`);
  }
  if (tris > 40000) issues.push(`${Math.round(tris)} triángulos (máximo 40 000)`);
  if (floorY > 0.6) issues.push(`el piso queda a ${floorY.toFixed(2)} m de la base (más de 0,6 m: desde el terreno no se alcanza ninguna ventana)`);
  return { floorY, size: size.toArray(), center: center.toArray(), meshes, tris: Math.round(tris), doors, glass, shutters, issues };
}

async function main() {
  const args = process.argv.slice(2);
  const folder = args.find((a) => !a.startsWith('--'));
  if (!folder) {
    console.log('Uso: node tools/revisar_casa.mjs <carpeta de Casas 3D> [--piezas]');
    process.exit(1);
  }
  const { root, name, materials } = await buildFromFolder(folder);
  const r = inspect(root);
  const f = (v) => v.toFixed(2);
  console.log(`${folder}: ${name}() — ${r.meshes.length} piezas, ${r.tris} triángulos, ${materials.length} materiales`);
  console.log(`  mide ${f(r.size[0])} (x) × ${f(r.size[1])} (alto) × ${f(r.size[2])} (z) m`);
  const line = (list) => list.map((d) => `${d.name} ${f(Math.max(d.max[0] - d.min[0], d.max[2] - d.min[2]))}×${f(d.max[1] - d.min[1])} en (${f((d.min[0] + d.max[0]) / 2)}, ${f(d.min[1])}, ${f((d.min[2] + d.max[2]) / 2)})`).join('\n    ');
  console.log(`  puertas (${r.doors.length}):\n    ${line(r.doors) || '—'}`);
  console.log(`  vidrios (${r.glass.length}) y contraventanas (${r.shutters.length}):\n    ${line(r.glass) || '—'}`);
  const grupos = {};
  for (const m of r.meshes) grupos[m.grupo || '(sin grupo)'] = (grupos[m.grupo || '(sin grupo)'] || 0) + 1;
  console.log(`  grupos: ${Object.entries(grupos).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  if (args.includes('--piezas')) for (const m of r.meshes) console.log(`    ${m.name.padEnd(34)} ${m.mat.padEnd(18)} ${m.min.map(f).join(',')} .. ${m.max.map(f).join(',')}`);
  console.log(r.issues.length ? `  NO CUMPLE:\n    - ${r.issues.join('\n    - ')}` : '  Cumple las reglas que se pueden revisar sin hornear');
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() ?? '')) await main();
