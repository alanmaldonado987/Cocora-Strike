// tools/ajustes_skins_p2.mjs
// Limpieza segura de los .glb de personajes (docs/personajes/AUDITORIA_INDIVIDUAL_SKINS.md, P2). Sobrescribe cada archivo en su sitio:
//  - quita los clips residuales (Armature|clip0|baselayer) de los uniformes del Ejército (soldier.glb conserva los suyos);
//  - baja neblina a ≤ 25 000 triángulos (simplificación de malla; los pesos de piel van en los vértices que se quedan);
//  - material de una cara (doubleSided: false) en los cuerpos cerrados, salvo los de prendas abiertas (OPEN_GARMENTS) y
//    los que tengan alguna cara con la normal al revés (con una cara se verían huecos);
//  - material de dos caras en los de costuras abiertas (OPEN_SEAMS): por la raja se ve tela, no el fondo.
// Uso: node tools/ajustes_skins_p2.mjs [--seco] [ids...]   (sin ids: todos los personajes). --seco: solo informa.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt, simplify } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { auditBody } from './lib/bodyAudit.mjs';
import { CHARACTER_VARIANTS, characterFile } from '../client/js/player/characterModels.js';

/** Faldas, velos, sombreros de ala y capas: sus interiores se ven y necesitan las dos caras. */
export const OPEN_GARMENTS = Object.freeze(['novia', 'maga', 'paisa']);
/**
 * Costuras de la axila o la entrepierna que se abren al animar (test/skinSeams.test.js) y no se pueden cerrar sin estirar
 * la piel (close_skin_seams.mjs), o faldones sueltos que se ven por debajo (guerrillero): con las dos caras, por la raja
 * se ve la tela de dentro y no el fondo. Se les pone.
 */
export const OPEN_SEAMS = Object.freeze(['drifter', 'Petro', 'Uribe', 'bollo', 'guerrillero']);
/** Uniformes con un clip suelto que nadie reproduce. */
export const STRIP_CLIPS = Object.freeze(['selva', 'oficial', 'montana']);
export const MAX_TRIS = 25000;

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const args = process.argv.slice(2);
const dry = args.includes('--seco');
const ids = args.filter((a) => !a.startsWith('--'));
const all = CHARACTER_VARIANTS.map((v) => v.id);

const skinnedPrim = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).find((p) => p.getAttribute('JOINTS_0'));
const triCount = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? 0) / 3, 0);

/** Caras con la normal al revés (en metros: el cuerpo mide 1,78 m). */
function flippedFaces(doc) {
  const prim = skinnedPrim(doc);
  const read = (sem, k) => {
    const acc = prim.getAttribute(sem), n = acc.getCount(), out = new Float32Array(n * k), e = [];
    for (let i = 0; i < n; i++) { acc.getElement(i, e); for (let c = 0; c < k; c++) out[i * k + c] = e[c]; }
    return out;
  };
  const pos = read('POSITION', 3);
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i < pos.length; i += 3) { lo = Math.min(lo, pos[i]); hi = Math.max(hi, pos[i]); }
  const s = 1.78 / Math.max(1e-6, hi - lo);
  for (let i = 0; i < pos.length; i++) pos[i] *= s;
  const r = auditBody({ pos, normal: read('NORMAL', 3), uv: read('TEXCOORD_0', 2), index: prim.getIndices().getArray() });
  return r.flipped.length;
}

for (const id of ids.length ? ids : all) {
  const file = path.resolve('client/assets/models', characterFile(id));
  const doc = await io.read(file);
  const notes = [];
  let changed = false;
  if (STRIP_CLIPS.includes(id) && doc.getRoot().listAnimations().length) {
    for (const a of doc.getRoot().listAnimations()) a.dispose();
    notes.push('clips fuera');
    changed = true;
  }
  if (triCount(doc) > MAX_TRIS) {
    const before = triCount(doc);
    // Una sola pasada con la proporción justa para quedar un 1 % por debajo del tope (lockBorder conserva costuras de UV)
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: (MAX_TRIS * 0.99) / before, error: 0.01, lockBorder: true }));
    notes.push(`triángulos ${Math.round(before)} -> ${Math.round(triCount(doc))}`);
    changed = true;
  }
  if (OPEN_SEAMS.includes(id)) {
    const mats = doc.getRoot().listMaterials().filter((m) => !m.getDoubleSided());
    for (const m of mats) m.setDoubleSided(true);
    notes.push(mats.length ? 'costuras abiertas: doubleSided: true' : 'costuras abiertas: doubleSided se queda');
    changed ||= mats.length > 0;
  } else if (!OPEN_GARMENTS.includes(id)) {
    const flipped = flippedFaces(doc);
    const mats = doc.getRoot().listMaterials().filter((m) => m.getDoubleSided());
    if (flipped === 0 && mats.length) {
      for (const m of mats) m.setDoubleSided(false);
      notes.push('doubleSided: false');
      changed = true;
    } else if (flipped) notes.push(`doubleSided se queda: ${flipped} caras al revés`);
  } else notes.push('prenda abierta: doubleSided se queda');
  console.log(id.padEnd(12), notes.join(' · ') || 'sin cambios');
  if (changed && !dry) {
    await doc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    await io.write(file, doc);
  }
}
const base = path.resolve('client/assets/models', 'characters/soldier.glb');
if (fs.existsSync(base)) console.log('(soldier.glb no se toca: lleva los clips base)');
