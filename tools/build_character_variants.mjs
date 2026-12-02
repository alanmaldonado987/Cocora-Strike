// tools/build_character_variants.mjs
// Personajes de CocoraStrikeUnity (paisa, guerrillero) -> cuerpos con piel para el soldado de la web.
//
// Los GLB de Unity (Meshy) tienen textura pero no esqueleto. Están en pose T, con la misma convención que el soldado
// base (alto normalizado a 2 unidades, mirando a +Z), así que se les copia el esqueleto de soldier.glb, se transfieren
// sus pesos de piel por vecinos más cercanos y, al final, el esqueleto se ajusta a las proporciones del cuerpo nuevo
// con pesos recalculados (tools/lib/characterRigFit.mjs). El juego adapta los clips a cada cuerpo
// (client/js/player/clipRetarget.js), así que las longitudes propias de los huesos no estiran la malla.
//
// Uso: node tools/build_character_variants.mjs <carpeta Models/Characters de Unity> [salida]
//   salida por defecto: client/assets/models/characters
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { refitCharacterRig } from './lib/characterRigFit.mjs';
import { addFingerBones, removeFingerBones } from './lib/handRig.mjs';

export const CHARACTER_SOURCES = Object.freeze([
  { id: 'paisa', src: 'paisa_farmer.glb', out: 'character_paisa.glb' },
  { id: 'guerrillero', src: 'guerrilla.glb', out: 'character_guerrillero.glb' }
]);

const K_NEAREST = 8;
const SMOOTH_ITERS = 3;
const TEXTURE_SIZE = 1024;

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

function readVec(acc, n) {
  const out = new Float32Array(acc.getCount() * n);
  const tmp = new Array(n);
  for (let i = 0; i < acc.getCount(); i++) {
    acc.getElement(i, tmp);
    for (let k = 0; k < n; k++) out[i * n + k] = tmp[k];
  }
  return out;
}

/** Banda de alturas -> estadísticas de los vértices (para alinear el cuerpo nuevo con el soldado). */
function landmarks(pos) {
  let ymin = Infinity, ymax = -Infinity, xmax = 0;
  for (let i = 0; i < pos.length; i += 3) {
    ymin = Math.min(ymin, pos[i + 1]);
    ymax = Math.max(ymax, pos[i + 1]);
    xmax = Math.max(xmax, Math.abs(pos[i]));
  }
  // Línea de los brazos (pose T): altura media de los vértices del antebrazo y la mano
  let armY = 0, armN = 0;
  // Centro del torso a la altura de la cadera (sin brazos): x/z
  const hipLo = ymin + (ymax - ymin) * 0.5, hipHi = ymin + (ymax - ymin) * 0.56;
  let cx = 0, cz = 0, cn = 0;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (Math.abs(x) > xmax * 0.55) { armY += y; armN++; }
    if (y > hipLo && y < hipHi && Math.abs(x) < xmax * 0.25) { cx += x; cz += z; cn++; }
  }
  return { ymin, ymax, xmax, armY: armY / Math.max(1, armN), cx: cx / Math.max(1, cn), cz: cz / Math.max(1, cn) };
}

/** Rejilla uniforme para buscar vecinos del soldado. */
function buildGrid(pos, cell) {
  const map = new Map();
  for (let i = 0; i < pos.length / 3; i++) {
    const key = `${Math.floor(pos[i * 3] / cell)},${Math.floor(pos[i * 3 + 1] / cell)},${Math.floor(pos[i * 3 + 2] / cell)}`;
    let list = map.get(key);
    if (!list) map.set(key, (list = []));
    list.push(i);
  }
  return { map, cell };
}

function nearest(grid, pos, x, y, z, k) {
  const { map, cell } = grid;
  const gx = Math.floor(x / cell), gy = Math.floor(y / cell), gz = Math.floor(z / cell);
  for (let r = 1; r < 8; r++) {
    const best = [];
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
      const list = map.get(`${gx + dx},${gy + dy},${gz + dz}`);
      if (!list) continue;
      for (const i of list) {
        const ex = pos[i * 3] - x, ey = pos[i * 3 + 1] - y, ez = pos[i * 3 + 2] - z;
        best.push([ex * ex + ey * ey + ez * ez, i]);
      }
    }
    if (best.length >= k) return best.sort((a, b) => a[0] - b[0]).slice(0, k);
  }
  return [];
}

/** Pesos densos por vértice (n x numJoints) -> 4 mayores normalizados. */
function topFour(dense, numJoints, count) {
  const joints = new Uint16Array(count * 4);
  const weights = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) {
    const row = [];
    for (let j = 0; j < numJoints; j++) if (dense[v * numJoints + j] > 1e-4) row.push([dense[v * numJoints + j], j]);
    row.sort((a, b) => b[0] - a[0]);
    const top = row.slice(0, 4);
    const sum = top.reduce((s, t) => s + t[0], 0) || 1;
    top.forEach(([w, j], k) => { joints[v * 4 + k] = j; weights[v * 4 + k] = w / sum; });
  }
  return { joints, weights };
}

async function buildOne(templatePath, srcPath, outPath) {
  const tpl = await io.read(templatePath);
  const src = await io.read(srcPath);
  const tRoot = tpl.getRoot();
  const tPrim = tRoot.listMeshes()[0].listPrimitives()[0];
  const sPrim = src.getRoot().listMeshes()[0].listPrimitives()[0];
  const numJoints = tRoot.listSkins()[0].listJoints().length;

  const tPos = readVec(tPrim.getAttribute('POSITION'), 3);
  const tJ = readVec(tPrim.getAttribute('JOINTS_0'), 4);
  const tW = readVec(tPrim.getAttribute('WEIGHTS_0'), 4);
  const sPos = readVec(sPrim.getAttribute('POSITION'), 3);
  const sNrm = readVec(sPrim.getAttribute('NORMAL'), 3);
  const sUv = readVec(sPrim.getAttribute('TEXCOORD_0'), 2);

  // Alineación: escala horizontal por envergadura (manos con manos), vertical por la línea de los brazos (hombros
  // con hombros) y pies en el mismo piso; el torso centrado sobre el del soldado.
  const a = landmarks(tPos), b = landmarks(sPos);
  const sh = a.xmax / b.xmax;
  const sv = (a.armY - a.ymin) / (b.armY - b.ymin);
  const count = sPos.length / 3;
  const pos = new Float32Array(sPos.length);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (sPos[i * 3] - b.cx) * sh + a.cx;
    pos[i * 3 + 1] = (sPos[i * 3 + 1] - b.ymin) * sv + a.ymin;
    pos[i * 3 + 2] = (sPos[i * 3 + 2] - b.cz) * sh + a.cz;
  }
  const nrm = new Float32Array(sNrm.length);
  for (let i = 0; i < count; i++) {
    const nx = sNrm[i * 3] / sh, ny = sNrm[i * 3 + 1] / sv, nz = sNrm[i * 3 + 2] / sh;
    const l = Math.hypot(nx, ny, nz) || 1;
    nrm[i * 3] = nx / l; nrm[i * 3 + 1] = ny / l; nrm[i * 3 + 2] = nz / l;
  }

  // Huesos en el espacio de la malla (sin piel: mundo = B * v, B igual para todas las articulaciones del soldado)
  const skin = tRoot.listSkins()[0];
  const jointsList = skin.listJoints();
  const ibm = skin.getInverseBindMatrices();
  // B = mundo(articulación) * IBM: igual para todas (escala uniforme + traslación) -> v = (mundo - t) / s
  const mul4 = (a, b) => {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let acc = 0;
      for (let k = 0; k < 4; k++) acc += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = acc;
    }
    return o;
  };
  const bind = mul4(jointsList[0].getWorldMatrix(), ibm.getElement(0, new Array(16)));
  const bs = bind[0], bt = [bind[12], bind[13], bind[14]];
  const jointPos = jointsList.map((j) => j.getWorldTranslation().map((w, k) => (w - bt[k]) / bs));
  const parentOf = jointsList.map((j) => jointsList.indexOf(j.getParentNode?.() ?? null));
  // getParentNode no existe en todas las versiones: se busca el padre entre las articulaciones
  jointsList.forEach((j, i) => {
    if (parentOf[i] >= 0) return;
    parentOf[i] = jointsList.findIndex((p) => p.listChildren().includes(j));
  });
  const childrenOf = jointsList.map((_, i) => parentOf.map((p, c) => (p === i ? c : -1)).filter((c) => c >= 0));
  // Segmentos: de cada articulación a cada hija (las hojas, un tramo corto en la dirección del padre)
  const segments = [];
  jointsList.forEach((j, i) => {
    if (/head_end|headfront/.test(j.getName())) return;
    const kids = childrenOf[i].filter((c) => !/head_end|headfront/.test(jointsList[c].getName()));
    if (kids.length) for (const c of kids) segments.push({ bone: i, a: jointPos[i], b: jointPos[c] });
    else if (parentOf[i] >= 0) {
      const pa = jointPos[parentOf[i]], a = jointPos[i];
      segments.push({ bone: i, a, b: a.map((v, k) => v + (v - pa[k]) * 0.6) });
    }
  });
  const segDist2 = (x, y, z, sg) => {
    const [ax, ay, az] = sg.a, [bx, by, bz] = sg.b;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / (ux * ux + uy * uy + uz * uz || 1)));
    const dx = x - (ax + ux * t), dy = y - (ay + uy * t), dz = z - (az + uz * t);
    return dx * dx + dy * dy + dz * dz;
  };
  const nearestBone = (x, y, z) => {
    let best = Infinity, bone = 0;
    for (const sg of segments) { const d = segDist2(x, y, z, sg); if (d < best) { best = d; bone = sg.bone; } }
    return bone;
  };

  // Vértices del soldado agrupados por su hueso dominante
  const domGrids = jointsList.map(() => []);
  for (let i = 0; i < tPos.length / 3; i++) {
    let bj = 0, bw = -1;
    for (let k = 0; k < 4; k++) if (tW[i * 4 + k] > bw) { bw = tW[i * 4 + k]; bj = tJ[i * 4 + k]; }
    domGrids[bj].push(i);
  }
  const subGrid = (ids) => {
    const sub = new Float32Array(ids.length * 3);
    ids.forEach((id, n) => { sub[n * 3] = tPos[id * 3]; sub[n * 3 + 1] = tPos[id * 3 + 1]; sub[n * 3 + 2] = tPos[id * 3 + 2]; });
    return { ids, pos: sub, grid: buildGrid(sub, 0.04) };
  };
  const byBone = domGrids.map((ids) => (ids.length ? subGrid(ids) : null));

  // Transferencia guiada: cada vértice nuevo solo copia pesos de vértices del soldado cuyo hueso dominante es su
  // hueso más cercano o uno vecino (padre/hijos). Así el brazo no hereda pesos del chaleco del soldado.
  const dense = new Float32Array(count * numJoints);
  for (let v = 0; v < count; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const bone = nearestBone(x, y, z);
    const allowed = [bone, parentOf[bone], ...childrenOf[bone]].filter((j) => j >= 0 && byBone[j]);
    const cand = [];
    for (const j of allowed) {
      const g = byBone[j];
      for (const [d2, n] of nearest(g.grid, g.pos, x, y, z, K_NEAREST)) cand.push([d2, g.ids[n]]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    const nn = cand.slice(0, K_NEAREST);
    if (!nn.length) { dense[v * numJoints + bone] = 1; continue; }
    for (const [d2, i] of nn) {
      const w = 1 / (d2 + 1e-5);
      for (let k = 0; k < 4; k++) dense[v * numJoints + tJ[i * 4 + k]] += w * tW[i * 4 + k];
    }
    let sum = 0;
    for (let j = 0; j < numJoints; j++) sum += dense[v * numJoints + j];
    for (let j = 0; j < numJoints; j++) dense[v * numJoints + j] /= sum || 1;
  }

  // Suavizado sobre la malla (vértices soldados por posición, para cruzar las costuras de UV)
  const idx = sPrim.getIndices().getArray();
  const weld = new Map();
  const welded = new Uint32Array(count);
  for (let v = 0; v < count; v++) {
    const key = `${sPos[v * 3].toFixed(5)},${sPos[v * 3 + 1].toFixed(5)},${sPos[v * 3 + 2].toFixed(5)}`;
    if (!weld.has(key)) weld.set(key, v);
    welded[v] = weld.get(key);
  }
  const nbrs = Array.from({ length: count }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) {
    const [p, q, r] = [welded[idx[t]], welded[idx[t + 1]], welded[idx[t + 2]]];
    nbrs[p].add(q).add(r); nbrs[q].add(p).add(r); nbrs[r].add(p).add(q);
  }
  for (let it = 0; it < SMOOTH_ITERS; it++) {
    const next = new Float32Array(dense.length);
    for (let v = 0; v < count; v++) {
      const w0 = welded[v];
      if (w0 !== v) continue;
      const list = [...nbrs[v]];
      for (let j = 0; j < numJoints; j++) {
        let s = 0;
        for (const n of list) s += dense[n * numJoints + j];
        next[v * numJoints + j] = 0.5 * dense[v * numJoints + j] + 0.5 * (list.length ? s / list.length : dense[v * numJoints + j]);
      }
    }
    for (let v = 0; v < count; v++) {
      const w0 = welded[v];
      for (let j = 0; j < numJoints; j++) dense[v * numJoints + j] = next[w0 * numJoints + j];
    }
  }
  const { joints, weights } = topFour(dense, numJoints, count);

  // Malla nueva sobre el documento del soldado (mismo esqueleto, mismos nodos)
  const f32 = (arr, type) => tpl.createAccessor().setType(type).setArray(arr);
  tPrim.setAttribute('POSITION', f32(pos, 'VEC3'));
  tPrim.setAttribute('NORMAL', f32(nrm, 'VEC3'));
  tPrim.setAttribute('TEXCOORD_0', f32(sUv, 'VEC2'));
  tPrim.setAttribute('JOINTS_0', tpl.createAccessor().setType('VEC4').setArray(joints));
  tPrim.setAttribute('WEIGHTS_0', f32(weights, 'VEC4'));
  for (const sem of tPrim.listSemantics()) {
    if (!['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'].includes(sem)) tPrim.setAttribute(sem, null);
  }
  tPrim.setIndices(tpl.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)));

  // Textura de color a 1024 JPEG (como las variantes del Ejército); sin mapas de normales ni metal
  const srcTex = src.getRoot().listMaterials()[0].getBaseColorTexture();
  const jpeg = await sharp(Buffer.from(srcTex.getImage())).resize(TEXTURE_SIZE, TEXTURE_SIZE).jpeg({ quality: 82 }).toBuffer();
  const mat = tPrim.getMaterial();
  const tex = mat.getBaseColorTexture() || tpl.createTexture();
  tex.setImage(new Uint8Array(jpeg)).setMimeType('image/jpeg');
  mat.setBaseColorTexture(tex).setNormalTexture(null).setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(1);

  // Esqueleto ajustado a ESTE cuerpo (muñecas, codos, rodillas, tobillos, cuello) y pesos nuevos
  // (la plantilla trae los dedos del soldado: se quitan y se rehacen para la mano de este cuerpo)
  removeFingerBones(tpl);
  refitCharacterRig(tpl, await io.read(templatePath));
  addFingerBones(tpl);
  for (const anim of tRoot.listAnimations()) anim.dispose();
  await tpl.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(outPath, tpl);
  return { count, tris: idx.length / 3, sh: +sh.toFixed(3), sv: +sv.toFixed(3) };
}

const [srcDir, outArg] = process.argv.slice(2);
if (!srcDir) {
  console.error('Uso: node tools/build_character_variants.mjs <carpeta Models/Characters de Unity> [salida]');
  process.exit(1);
}
const outDir = outArg || path.resolve('client/assets/models/characters');
const template = path.join(outDir, 'soldier.glb');
for (const c of CHARACTER_SOURCES) {
  const info = await buildOne(template, path.join(srcDir, c.src), path.join(outDir, c.out));
  console.log(c.id, '->', c.out, info);
}
