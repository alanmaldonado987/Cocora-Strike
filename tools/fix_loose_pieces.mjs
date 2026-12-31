// tools/fix_loose_pieces.mjs
// Borra las piezas sueltas que el rigging automático de Meshy pega al hueso equivocado. En los modelos de la comunidad
// (los zombis) las gotas de sangre, cadenas, jirones o trozos de mano que en la pose A cuelgan de las manos, junto a las
// caderas, quedan pesados a la cadera o a la pierna: al animar siguen a la cadera y flotan a un palmo del cuerpo. Cada
// pieza se detecta por el hueso que la domina: se parte la malla en trozos conexos de un mismo hueso dominante y se borra
// el trozo pequeño que (1) está rodeado de carne de la mano o del antebrazo y no de la suya (lo que cuelga de la mano),
// (2) es una tira rodeada de carne de un hueso que no es vecino suyo en el esqueleto, o (3) es una isla que no toca el
// cuerpo (una astilla, un eslabón, una uña a más de ISLAND_GAP de cualquier pieza grande). Nunca repesa: pasar una pieza
// unida al cuerpo a otro hueso la dejaba estirada entre los dos (la solapa del doctor, la correa del caminante). Con
// --islas, las islas que sí tocan el cuerpo pasan al hueso más cercano cuando el suyo está lejos (los espolones de las
// bestias, que al morir se iban con el hueso al que estaban pegados).
// Trabaja sobre el GLB que ya usa el juego (como fix_skin_weights.mjs) y lo vuelve a escribir comprimido.
//
// Uso: node tools/fix_loose_pieces.mjs [--seco] [--islas] [--salida <carpeta>] <ids de characterModels.js o rutas .glb...>
//   p. ej. node tools/fix_loose_pieces.mjs zombi_enfermera client/assets/models/zombies/acechador_rig.glb --islas
import path from 'node:path';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { characterFile } from '../client/js/player/characterModels.js';

/** Una pieza más grande que esto es parte del cuerpo (una hoja, un faldón), no un adorno: se deja como está. */
const MAX_PIECE_TRIS = 400;
/** Es tira si su lado mayor es STRAND_ASPECT veces el siguiente y mide al menos STRAND_MIN_LEN de la altura. */
const STRAND_ASPECT = 3;
const STRAND_MIN_LEN = 0.06;
/** Huesos de los que cuelgan los adornos mal pesados. Del brazo (no de la mano ni el antebrazo) solo cuenta lo pesado a la
 * mitad de abajo del cuerpo (una cadena pesada a la cadera y unida a la manga): una pieza del tronco rodeada de brazo es
 * parte de la manga o la solapa, y borrarla deja un hueco. */
const HANGS_FROM_HAND = /hand|forearm/i;
const HANGS_FROM_ARM = /arm$/i;
const LOWER_BODY = /hips|leg|foot|toe/i;
/** La carne ajena alrededor de la pieza debe doblar a la propia (y tener al menos estas aristas) para contar como lo que la sostiene. */
const FOREIGN_RATIO = 2;
const FOREIGN_MIN_EDGES = 3;
/** Hasta esta fracción de la altura (unos 5 cm en una persona) una isla «toca» el cuerpo: lo que toca y de qué hueso es
 * decide si se queda atrás al animar. Es relativa porque las posiciones de un GLB con piel no están en metros. */
const ISLAND_GAP = 0.03;
/** Con --islas, una isla pegada al cuerpo cambia de hueso si el suyo está a más de esta fracción de la altura y el más cercano a menos de la mitad. */
const ISLAND_FAR = 0.25;

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** Índice del padre de cada hueso del skin (−1 si no está en el skin). */
function jointParents(skin) {
  const joints = skin.listJoints();
  return joints.map((j) => joints.indexOf(j.listParents().find((p) => p.propertyType === 'Node')));
}

/** Posición de cada hueso en reposo (espacio de la malla), sacada de las matrices de enlace inversas. */
function jointRestPositions(skin) {
  const ibm = skin.getInverseBindMatrices().getArray();
  const m = new THREE.Matrix4();
  return skin.listJoints().map((_, i) => {
    m.fromArray(ibm, i * 16).invert();
    return new THREE.Vector3().setFromMatrixPosition(m);
  });
}

/** Vecinos en el esqueleto: el mismo hueso, padre o hijo, abuelo o nieto, o hermanos. */
function makeAdjacency(parent) {
  const up = (a, n) => { for (let k = 0; k < n && a >= 0; k++) a = parent[a]; return a; };
  return (a, b) => a === b || up(a, 1) === b || up(b, 1) === a || up(a, 2) === b || up(b, 2) === a || (parent[a] >= 0 && parent[a] === parent[b]);
}

/**
 * Una pasada sobre una primitiva con piel: repesa las piezas sueltas. Devuelve lo que cambió.
 * @returns {{ pieces: { from: string, to: string, tris: number }[], islands: { from: string, to: string, tris: number }[] }}
 */
function fixPrimitive(prim, names, adjacent, rest, world, { islands }) {
  // Con meshopt los atributos vienen cuantizados (enteros normalizados): getElement devuelve el valor real
  const flat = (acc, k) => { const c = acc.getCount(), out = new Float32Array(c * k), e = []; for (let i = 0; i < c; i++) { acc.getElement(i, e); for (let q = 0; q < k; q++) out[i * k + q] = e[q]; } return out; };
  const pos = flat(prim.getAttribute('POSITION'), 3);
  const idx = prim.getIndices().getArray();
  const jointsAcc = prim.getAttribute('JOINTS_0'), weightsAcc = prim.getAttribute('WEIGHTS_0');
  const J = Array.from(flat(jointsAcc, 4)), W = Array.from(flat(weightsAcc, 4));
  const n = pos.length / 3, T = idx.length / 3;
  // Las posiciones pueden venir cuantizadas (meshopt): para medir contra los huesos se pasan al espacio de la escena
  const toWorld = (v, out) => out.set(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]).applyMatrix4(world);
  const tmp = new THREE.Vector3();
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) { const y = toWorld(i, tmp).y; minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const height = maxY - minY;

  // Vértices repetidos en el mismo punto (cortes de UV o de pesos) cuentan como uno para la conectividad
  const key = new Map();
  const rep = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
    if (!key.has(k)) key.set(k, i);
    rep[i] = key.get(k);
  }
  const dominant = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let b = 0;
    for (let k = 1; k < 4; k++) if (W[i * 4 + k] > W[i * 4 + b]) b = k;
    dominant[i] = J[i * 4 + b];
  }
  // Etiqueta de cada triángulo: su hueso dominante si los tres vértices coinciden; −1 en las costuras
  const label = new Int32Array(T);
  for (let t = 0; t < T; t++) {
    const a = dominant[idx[t * 3]], b = dominant[idx[t * 3 + 1]], c = dominant[idx[t * 3 + 2]];
    label[t] = a === b && b === c ? a : -1;
  }
  // Componentes conexas (por arista) de triángulos con la misma etiqueta, y los vecinos de otra etiqueta
  const parent = new Int32Array(T).map((_, i) => i);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const edges = new Map();
  const foreignNeighbours = new Map();
  const addNeighbour = (t, u) => { let s = foreignNeighbours.get(t); if (!s) foreignNeighbours.set(t, s = []); s.push(u); };
  for (let t = 0; t < T; t++) {
    for (let e = 0; e < 3; e++) {
      const a = rep[idx[t * 3 + e]], b = rep[idx[t * 3 + (e + 1) % 3]];
      const k = a < b ? a * n + b : b * n + a;
      const others = edges.get(k);
      if (!others) { edges.set(k, [t]); continue; }
      for (const u of others) {
        if (label[u] >= 0 && label[u] === label[t]) { const x = find(u), y = find(t); if (x !== y) parent[x] = y; } else { addNeighbour(t, u); addNeighbour(u, t); }
      }
      others.push(t);
    }
  }
  const pieces = new Map();
  for (let t = 0; t < T; t++) {
    if (label[t] < 0) continue;
    const r = find(t);
    let p = pieces.get(r);
    if (!p) pieces.set(r, p = { label: label[t], tris: [] });
    p.tris.push(t);
  }
  const mainOf = new Map();
  for (const p of pieces.values()) { const m = mainOf.get(p.label); if (!m || m.tris.length < p.tris.length) mainOf.set(p.label, p); }

  const changedPieces = [], changedIslands = [];
  const deleted = new Set();
  const centroid = new THREE.Vector3(), lo = new THREE.Vector3(), hi = new THREE.Vector3();
  /** El pelo y lo que cuelga de la cabeza se queda con la cabeza aunque toque un hombro. */
  const isHead = (j) => /head/i.test(names[j]);
  /** Lados de la caja de la pieza (espacio de la escena), de mayor a menor. */
  const extents = (p) => {
    lo.set(Infinity, Infinity, Infinity); hi.set(-Infinity, -Infinity, -Infinity);
    for (const t of p.tris) for (let e = 0; e < 3; e++) { toWorld(idx[t * 3 + e], tmp); lo.min(tmp); hi.max(tmp); }
    return [hi.x - lo.x, hi.y - lo.y, hi.z - lo.z].sort((a, b) => b - a);
  };
  const isStrand = (p) => { const [a, b] = extents(p); return a >= STRAND_MIN_LEN * height && a >= STRAND_ASPECT * Math.max(b, 1e-6); };
  // Rejilla con los vértices de las piezas grandes (el cuerpo), para saber si una isla lo toca
  const gap = ISLAND_GAP * height, cell = gap;
  const body = new Map();
  const cellKey = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (const p of pieces.values()) {
    if (p.tris.length <= MAX_PIECE_TRIS) continue;
    for (const t of p.tris) for (let e = 0; e < 3; e++) {
      toWorld(idx[t * 3 + e], tmp);
      const k = cellKey(tmp.x, tmp.y, tmp.z);
      let list = body.get(k); if (!list) body.set(k, list = []);
      list.push(tmp.x, tmp.y, tmp.z, dominant[idx[t * 3 + e]]);
    }
  }
  /** Huesos dominantes del cuerpo a menos de ISLAND_GAP de la pieza, con cuántos vértices de cada uno (vacío: no toca nada). */
  const bonesTouched = (p) => {
    const q = new THREE.Vector3();
    const touched = new Map();
    for (const t of p.tris) for (let e = 0; e < 3; e++) {
      toWorld(idx[t * 3 + e], q);
      const cx = Math.floor(q.x / cell), cy = Math.floor(q.y / cell), cz = Math.floor(q.z / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const list = body.get(`${cx + dx},${cy + dy},${cz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i += 4) if (tmp.set(list[i], list[i + 1], list[i + 2]).distanceTo(q) <= gap) touched.set(list[i + 3], (touched.get(list[i + 3]) || 0) + 1);
      }
    }
    return touched;
  };
  /** Una isla se queda atrás al animar si el hueso que la domina no es vecino de ninguno de los que la rodean (pesada a la
   * cadera junto a una mano que en la pose A cuelga ahí), o si no toca nada. */
  const floats = (p) => {
    const touched = bonesTouched(p);
    if (!touched.size) return true;
    for (const b of touched.keys()) if (adjacent(b, p.label)) return false;
    return true;
  };
  const erase = (p, why) => { for (const t of p.tris) deleted.add(t); changedPieces.push({ from: names[p.label], to: why, tris: p.tris.length }); };
  // Islas geométricas (sin mirar los pesos: una astilla mezclada entre dos huesos no sale en las piezas de arriba)
  const gparent = new Int32Array(T).map((_, i) => i);
  const gfind = (a) => { while (gparent[a] !== a) { gparent[a] = gparent[gparent[a]]; a = gparent[a]; } return a; };
  for (const others of edges.values()) for (let i = 1; i < others.length; i++) { const x = gfind(others[0]), y = gfind(others[i]); if (x !== y) gparent[x] = y; }
  const comps = new Map();
  for (let t = 0; t < T; t++) { const r = gfind(t); let c = comps.get(r); if (!c) comps.set(r, c = []); c.push(t); }
  const biggest = Math.max(...[...comps.values()].map((c) => c.length));
  for (const tris of comps.values()) {
    if (tris.length > MAX_PIECE_TRIS || tris.length === biggest) continue;
    const by = new Map();
    for (const t of tris) for (let e = 0; e < 3; e++) { const d = dominant[idx[t * 3 + e]]; by.set(d, (by.get(d) || 0) + 1); }
    const lead = [...by.entries()].sort((a, b) => b[1] - a[1])[0][0];
    if (isHead(lead)) continue;
    const p = { label: lead, tris };
    if (floats(p)) erase(p, 'borrada (flotaba)');
  }
  for (const p of pieces.values()) {
    if (p.tris.length > MAX_PIECE_TRIS || mainOf.get(p.label) === p || isHead(p.label) || deleted.has(p.tris[0])) continue;
    // Qué hay alrededor: aristas con triángulos de otra etiqueta, contadas por el hueso dominante del vecino
    const around = new Map();
    const inPiece = new Set(p.tris);
    let own = 0;
    for (const t of p.tris) {
      for (const u of foreignNeighbours.get(t) || []) {
        if (inPiece.has(u)) continue;
        const l = label[u] >= 0 ? label[u] : dominant[idx[u * 3]];
        if (l === p.label) own++; else around.set(l, (around.get(l) || 0) + 1);
      }
    }
    const foreign = [...around.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!foreign && !own) {
      // Isla de un solo hueso pegada al cuerpo: con --islas pasa al hueso más cercano cuando el suyo queda lejos
      if (!islands) continue;
      centroid.set(0, 0, 0);
      let count = 0;
      for (const t of p.tris) for (let e = 0; e < 3; e++) { centroid.add(toWorld(idx[t * 3 + e], tmp)); count++; }
      centroid.divideScalar(count);
      let nearest = -1, nearestD = Infinity;
      for (let j = 0; j < rest.length; j++) { const d = tmp.copy(rest[j]).distanceTo(centroid); if (d < nearestD) { nearestD = d; nearest = j; } }
      const ownD = tmp.copy(rest[p.label]).distanceTo(centroid);
      if (nearest === p.label || ownD < ISLAND_FAR * height || nearestD > ownD / 2) continue;
      for (const t of p.tris) for (let e = 0; e < 3; e++) { const i = idx[t * 3 + e]; J[i * 4] = nearest; J[i * 4 + 1] = J[i * 4 + 2] = J[i * 4 + 3] = 0; W[i * 4] = 1; W[i * 4 + 1] = W[i * 4 + 2] = W[i * 4 + 3] = 0; }
      changedIslands.push({ from: names[p.label], to: names[nearest], tris: p.tris.length });
      continue;
    }
    // Una pieza sin ninguna arista con carne de su propio hueso la sostiene solo la carne ajena, por pocas aristas que sean
    if (!foreign || (own && (foreign[1] < FOREIGN_MIN_EDGES || foreign[1] < FOREIGN_RATIO * own)) || adjacent(foreign[0], p.label)) continue;
    // Lo que cuelga de una mano o un antebrazo (gotas, hilos de sangre, cadenas, un trozo de carne), y las tiras pesadas
    // a un hueso lejano, se borran: nada más se puede hacer sin dejarlas estiradas
    if (HANGS_FROM_HAND.test(names[foreign[0]]) || (HANGS_FROM_ARM.test(names[foreign[0]]) && LOWER_BODY.test(names[p.label]))) erase(p, 'borrada (colgaba del brazo)');
    else if (isStrand(p)) erase(p, 'borrada (tira)');
  }
  if (deleted.size) {
    const kept = [];
    for (let t = 0; t < T; t++) if (!deleted.has(t)) kept.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]);
    prim.getIndices().setArray(new Uint32Array(kept));
  }
  if (changedIslands.length) {
    jointsAcc.setArray(new Uint16Array(J));
    jointsAcc.setNormalized(false);
    weightsAcc.setArray(new Float32Array(W));
    weightsAcc.setNormalized(false);
  }
  return { pieces: changedPieces, islands: changedIslands };
}

/**
 * Borra las piezas sueltas de un GLB con piel. Varias pasadas: una pieza borrada puede destapar otra isla.
 * @param {string} file
 * @param {string} out
 * @param {{ dry?: boolean, islands?: boolean }} o
 */
export async function fixLoosePieces(file, out, { dry = false, islands = false } = {}) {
  const doc = await io.read(file);
  const report = { pieces: [], islands: [] };
  for (const node of doc.getRoot().listNodes()) {
    const skin = node.getSkin(), mesh = node.getMesh();
    if (!skin || !mesh) continue;
    const names = skin.listJoints().map((j) => j.getName());
    const adjacent = makeAdjacency(jointParents(skin));
    const rest = jointRestPositions(skin);
    const world = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    for (const prim of mesh.listPrimitives()) {
      if (!prim.getAttribute('JOINTS_0')) continue;
      for (let pass = 0; pass < 3; pass++) {
        const r = fixPrimitive(prim, names, adjacent, rest, world, { islands });
        report.pieces.push(...r.pieces);
        report.islands.push(...r.islands);
        if (!r.pieces.length && !r.islands.length) break;
      }
    }
  }
  if (!dry && (report.pieces.length || report.islands.length)) {
    await doc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    await io.write(out, doc);
  }
  return report;
}

if (process.argv[1]?.endsWith('fix_loose_pieces.mjs')) {
  const args = process.argv.slice(2);
  const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
  const dry = flag('--seco'), islands = flag('--islas');
  const k = args.indexOf('--salida');
  const dir = k < 0 ? null : args.splice(k, 2)[1];
  if (!args.length) { console.error('Uso: node tools/fix_loose_pieces.mjs [--seco] [--islas] [--salida <carpeta>] <ids o rutas .glb...>'); process.exit(1); }
  for (const arg of args) {
    const file = arg.endsWith('.glb') ? path.resolve(arg) : path.resolve('client/assets/models', characterFile(arg) ?? '');
    const r = await fixLoosePieces(file, dir ? path.resolve(dir, path.basename(file)) : file, { dry, islands });
    const sum = (list) => { const by = new Map(); for (const c of list) { const key = `${c.from}→${c.to}`; const e = by.get(key) || { n: 0, tris: 0 }; e.n++; e.tris += c.tris; by.set(key, e); } return [...by.entries()].map(([key, e]) => `${key} ×${e.n} (${e.tris} tris)`).join(', '); };
    console.log(`${path.basename(file)}: ${r.pieces.length} piezas borradas${islands ? `, ${r.islands.length} islas movidas` : ''}${dry ? ' (en seco)' : ''}`);
    if (r.pieces.length) console.log(`  piezas: ${sum(r.pieces)}`);
    if (r.islands.length) console.log(`  islas: ${sum(r.islands)}`);
  }
}
