// tools/bake_barco.mjs
// Barco del escenario «Carguero»: toma "Mapas/Barco carguero _v1/cargo_ship_hull.glb" (o la ruta que se pase) y escribe
//   client/assets/models/scenarios/carguero/barco.glb   casco, torre, interior, radar y una hoja de cada tipo de puerta
//   shared/map/scenarios/barco.data.js                  cajas y cilindros de colisión, puertas, vidrios y medidas
// Uso: npm run barco
//
// El original trae 234 mallas y 49 materiales con la popa hacia -Z y el mar en y = 0. Aquí se gira 180° (en el mapa la
// proa va hacia -Z) y se funde por zona y textura: los materiales lisos van juntos, con su color por vértice. Casi todo
// el modelo está hecho de cajas, así que los choques salen de esas mismas cajas: un vano de puerta, un hueco de
// escotilla o un peldaño chocan justo donde se ven.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'Mapas/Barco carguero _v1/cargo_ship_hull.glb');
const OUT_GLB = path.join(ROOT, 'client/assets/models/scenarios/carguero/barco.glb');
const OUT_DATA = path.join(ROOT, 'shared/map/scenarios/barco.data.js');

const DECK_Y = 8.6;
const MAX_TEX = 512;
const DOOR_NODE = /(ship|hull)_(door|puerta)_\d+/i;
const RADAR_NODE = 'ship_radar_dish';

/** Piezas que no chocan: pintura, luces, marcos y lo que va pegado a un mueble o a una pared que ya choca. */
const NO_COLLIDE = /(ceilingLight|deckYellow|markings|bay_numbers|hazard_pads|porthole|towerDark|doorFrame|nav(White|Red|Green)|locker|pillowWhite|provisions|stoveTop|mirror|pipe(Grey|Red|Yellow)|elecPanel|nauticalChart|propBronze|lifebuoyOrange|ropeTan|glass|ceiling|wetFloor|deck_main)$/;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const src = await io.read(SRC);

/** Textura a WebP de MAX_TEX como mucho, en un proceso aparte (el sharp de glTF-Transform choca con el del proyecto). */
function toWebp(bytes) {
  const code = `const sharp = require('sharp'); const c = []; process.stdin.on('data', (d) => c.push(d)).on('end', async () => {
    process.stdout.write(await sharp(Buffer.concat(c)).resize(${MAX_TEX}, ${MAX_TEX}, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toBuffer()); });`;
  return execFileSync(process.execPath, ['-e', code], { input: Buffer.from(bytes), maxBuffer: 1 << 26, cwd: ROOT });
}

const r3 = (v) => Math.round(v * 1000) / 1000;
const min3 = (pts) => [0, 1, 2].map((c) => Math.min(...pts.map((p) => p[c])));
const max3 = (pts) => [0, 1, 2].map((c) => Math.max(...pts.map((p) => p[c])));

/** Vértices de una primitiva en el marco del mapa (matriz del nodo y medio giro). */
function worldPoints(node, prim) {
  const m = node.getWorldMatrix();
  const P = prim.getAttribute('POSITION').getArray();
  const out = [];
  for (let i = 0; i < P.length; i += 3) {
    const [x, y, z] = [P[i], P[i + 1], P[i + 2]];
    out.push([-(m[0] * x + m[4] * y + m[8] * z + m[12]), m[1] * x + m[5] * y + m[9] * z + m[13], -(m[2] * x + m[6] * y + m[10] * z + m[14])]);
  }
  return out;
}

// ---------------------------------------------------------------- choques

/** Parte una primitiva en cajas (rectas o giradas) y grupos de triángulos que se tocan. */
function splitParts(pts, idx) {
  const boxes = [];
  const loose = [];
  for (let i = 0; i < idx.length;) {
    const set = [...new Set(idx.slice(i, i + 36))];
    const corners = new Map(set.map((k) => [pts[k].map((v) => v.toFixed(3)).join(), pts[k]]));
    if (i + 36 <= idx.length && Math.max(...set) - Math.min(...set) < 36 && corners.size === 8) {
      const v = [...corners.values()];
      const straight = [0, 1, 2].every((c) => new Set(v.map((p) => p[c].toFixed(2))).size <= 2);
      boxes.push({ lo: min3(v), hi: max3(v), v: straight ? null : v });
      i += 36;
    } else {
      loose.push([pts[idx[i]], pts[idx[i + 1]], pts[idx[i + 2]]]);
      i += 3;
    }
  }
  // Triángulos sueltos: se juntan los que comparten un vértice (un cilindro, una balsa)
  const parent = loose.map((_, i) => i);
  const find = (a) => (parent[a] === a ? a : (parent[a] = find(parent[a])));
  const owner = new Map();
  loose.forEach((t, i) => t.forEach((p) => {
    const k = p.map((v) => v.toFixed(2)).join();
    if (owner.has(k)) parent[find(i)] = find(owner.get(k));
    else owner.set(k, i);
  }));
  const groups = new Map();
  loose.forEach((t, i) => {
    const g = find(i);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(...t);
  });
  return { boxes, groups: [...groups.values()].map((v) => ({ lo: min3(v), hi: max3(v), v })) };
}

/** Una caja girada, en trozos rectos a lo largo de su lado mayor (pasamanos de escalera, rompeolas, brazo de grúa). */
function chunksOf(v, step) {
  // Las 4 esquinas de una punta son las más cercanas a un vértice por las aristas cortas
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const near = [...v].sort((a, b) => d(v[0], a) - d(v[0], b));
  let ends = null;
  for (const p of near.slice(1)) {
    // Dirección mayor: el par de caras opuestas más alejadas
    const ax = [p[0] - v[0][0], p[1] - v[0][1], p[2] - v[0][2]];
    const len = Math.hypot(...ax);
    const t = v.map((q) => ((q[0] - v[0][0]) * ax[0] + (q[1] - v[0][1]) * ax[1] + (q[2] - v[0][2]) * ax[2]) / len);
    const a = v.filter((_, i) => Math.abs(t[i]) < 0.02);
    const b = v.filter((_, i) => Math.abs(t[i] - len) < 0.02);
    if (a.length === 4 && b.length === 4 && (!ends || len > ends.len)) ends = { len, a, b, ax };
  }
  if (!ends) return [{ lo: min3(v), hi: max3(v) }];
  const n = Math.max(1, Math.ceil(ends.len / step));
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = [];
    for (const p of ends.a) for (const k of [i / n, (i + 1) / n]) c.push([0, 1, 2].map((q) => p[q] + ends.ax[q] * k));
    out.push({ lo: min3(c), hi: max3(c) });
  }
  return out;
}

const boxes = []; // { lo, hi, kind }
const cylinders = []; // [x, z, r, y0, y1]
const windows = [];
const doors = [];

/** kind: 'piso' (se pisa), 'muro', 'baranda', 'mueble' (se pisa si no es angosto; no se atraviesa si pasa de un escalón) */
function collect(node, prim) {
  const name = node.getName();
  const pts = worldPoints(node, prim);
  const idx = Array.from(prim.getIndices().getArray());
  if (/glass$/.test(name) && !/crane/.test(name)) {
    for (let i = 0; i < idx.length; i += 6) {
      const q = idx.slice(i, i + 6).map((k) => pts[k]);
      windows.push([...min3(q), ...max3(q)].map(r3));
    }
    return;
  }
  if (NO_COLLIDE.test(name)) return;
  const rail = /railingGrey$/.test(name);
  const { boxes: bs, groups } = splitParts(pts, idx);
  for (const b of bs) {
    const size = [0, 1, 2].map((c) => b.hi[c] - b.lo[c]);
    const long = Math.max(size[0], size[2]);
    const thin = Math.min(size[0], size[2]);
    if (rail) {
      if (b.v) {
        // Pasamanos inclinado; el que no es largo es un adorno
        if (long > 1) for (const c of chunksOf(b.v, 0.4)) boxes.push({ ...c, kind: 'baranda' });
      } else if (size[1] < 0.1 && long > 0.3) boxes.push({ ...b, kind: 'baranda' }); // (los postes no hacen falta)
      continue;
    }
    if (b.v) {
      // Los costados de una escalera ya los cierran sus pasamanos
      if (/stairs_|tower_l\d_darkSteel|ship_hull_/.test(name) && size[1] > 1.5) continue;
      if (long < 0.3 || /props_darkSteel/.test(name)) continue;
      for (const c of chunksOf(b.v, 1)) boxes.push({ ...c, kind: 'mueble' });
      continue;
    }
    // (la escalera real de los costados baja al mar: queda fuera de las paredes invisibles)
    if (/^ship_hull_/.test(name) || (size[1] < 0.2 && long < 0.28) || size[0] * size[1] * size[2] < 0.002) continue;
    const floor = /[fF]loor$/.test(name) || /stairs_midSteel|hatches_darkSteel/.test(name) || (/tower_l\d_midSteel/.test(name) && size[1] < 0.2 && thin > 0.3);
    const wall = /(interiorWall|towerWhite|bathroomTile|engine_room_hullGrey)$/.test(name) && !/props/.test(name);
    boxes.push({ ...b, kind: floor ? 'piso' : wall ? 'muro' : 'mueble' });
  }
  if (/^ship_hull_/.test(name)) return;
  for (const g of groups) {
    const size = [0, 1, 2].map((c) => g.hi[c] - g.lo[c]);
    if (size[1] < 0.3 || Math.min(size[0], size[2]) < 0.2 || g.lo[1] > 28) continue;
    if (Math.abs(size[0] - size[2]) < 0.06) cylinders.push([(g.lo[0] + g.hi[0]) / 2, (g.lo[2] + g.hi[2]) / 2, size[0] / 2, g.lo[1], g.hi[1]].map(r3));
    else boxes.push({ lo: g.lo, hi: g.hi, kind: 'mueble' });
  }
}

/** Fuera las cajas repetidas o metidas dentro de otra. */
function prune(list) {
  const inside = (a, b) => [0, 1, 2].every((c) => a.lo[c] >= b.lo[c] - 0.012 && a.hi[c] <= b.hi[c] + 0.012);
  return list.filter((a, i) => !list.some((b, j) => i !== j && b.kind !== 'baranda' && inside(a, b) && (!inside(b, a) || j < i)));
}

// ---------------------------------------------------------------- dibujo

const out = new Document();
const outBuffer = out.createBuffer();
out.createExtension(EXTTextureWebP).setRequired(true);
const scene = out.createScene('barco');
/** zona|material -> { pos, nor, uv, col, mat } */
const merged = new Map();

const zoneOf = (name) => (/^hull_/.test(name) ? 'interior' : /^ship_(tower|bridge)/.test(name) ? 'torre' : 'casco');

/** Clave del material: los que tienen textura, aparte; los lisos, juntos (color por vértice). */
function materialKey(mat) {
  const name = mat.getName();
  if (mat.getBaseColorTexture()) return name;
  if (/ceiling_light|nav_light/.test(name)) return 'luces';
  if (mat.getAlphaMode() === 'BLEND') return 'vidrio';
  return 'liso';
}

const matCache = new Map();
async function outMaterial(key, mat) {
  if (matCache.has(key)) return matCache.get(key);
  const m = out.createMaterial(`barco_${key}`).setMetallicFactor(0.1).setRoughnessFactor(0.8).setDoubleSided(true);
  matCache.set(key, m);
  const tex = mat.getBaseColorTexture();
  if (tex) {
    const data = toWebp(tex.getImage());
    m.setBaseColorTexture(out.createTexture(key).setImage(new Uint8Array(data)).setMimeType('image/webp'));
    m.setBaseColorFactor(mat.getBaseColorFactor()).setAlphaMode(mat.getAlphaMode()).setAlphaCutoff(mat.getAlphaCutoff());
    const info = mat.getBaseColorTextureInfo();
    m.getBaseColorTextureInfo().setWrapS(info.getWrapS()).setWrapT(info.getWrapT());
  } else if (key === 'vidrio') m.setAlphaMode('BLEND').setBaseColorFactor(mat.getBaseColorFactor()).setRoughnessFactor(0.1);
  else if (key === 'luces') m.setEmissiveFactor([1, 0.9, 0.7]);
  return m;
}

function addPrim(zone, node, prim, pts) {
  const mat = prim.getMaterial();
  const key = materialKey(mat);
  const id = `${zone}|${key}`;
  if (!merged.has(id)) merged.set(id, { zone, key, src: mat, pos: [], nor: [], uv: [], col: [], idx: [] });
  const g = merged.get(id);
  const m = node.getWorldMatrix();
  const N = prim.getAttribute('NORMAL').getArray();
  const uv = prim.getAttribute('TEXCOORD_0')?.getArray();
  const base = g.pos.length / 3;
  const c = mat.getBaseColorFactor();
  pts.forEach((p, i) => {
    g.pos.push(...p);
    const n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
    g.nor.push(-(m[0] * n[0] + m[4] * n[1] + m[8] * n[2]), m[1] * n[0] + m[5] * n[1] + m[9] * n[2], -(m[2] * n[0] + m[6] * n[1] + m[10] * n[2]));
    if (key === 'liso') g.col.push(c[0], c[1], c[2], 1);
    else g.uv.push(uv ? uv[i * 2] : 0, uv ? uv[i * 2 + 1] : 0);
  });
  for (const k of prim.getIndices().getArray()) g.idx.push(base + k);
}

const accessor = (type, arr) => out.createAccessor().setType(type).setArray(arr).setBuffer(outBuffer);
async function writeGroup(parent, g) {
  const prim = out.createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(g.pos)))
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array(g.nor)))
    .setIndices(accessor('SCALAR', g.pos.length / 3 > 65535 ? new Uint32Array(g.idx) : new Uint16Array(g.idx)))
    .setMaterial(await outMaterial(g.key, g.src));
  if (g.col.length) prim.setAttribute('COLOR_0', accessor('VEC4', new Float32Array(g.col)));
  else if (g.src.getBaseColorTexture()) prim.setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(g.uv)));
  parent.addChild(out.createNode(`${parent.getName()}_${g.key}`).setMesh(out.createMesh(`${parent.getName()}_${g.key}`).addPrimitive(prim)));
}

// ---------------------------------------------------------------- recorrido

const leafProto = new Map();
let radar = null;
for (const node of src.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const name = node.getName();
  for (const prim of mesh.listPrimitives()) {
    const pts = worldPoints(node, prim);
    const door = name.match(DOOR_NODE);
    if (door) {
      // La bisagra es el origen del nodo; la hoja sale de ahí a lo largo de X o de Z
      const t = node.getWorldTranslation();
      const pivot = [-t[0], t[1], -t[2]];
      const lo = min3(pts);
      const hi = max3(pts);
      const axis = hi[0] - lo[0] > hi[2] - lo[2] ? 'z' : 'x';
      const c = axis === 'z' ? 0 : 2;
      const dir = (lo[c] + hi[c]) / 2 > pivot[c] ? 1 : -1;
      const width = dir > 0 ? hi[c] - pivot[c] : pivot[c] - lo[c];
      const kind = door[1].toLowerCase() === 'ship' ? 'torre' : 'casco';
      doors.push([...pivot, axis, dir, width, hi[1] - pivot[1], kind].map((v) => (typeof v === 'number' ? r3(v) : v)));
      if (!leafProto.has(kind)) {
        // Hoja de muestra: x desde la bisagra, y desde el piso, en tamaño real
        const local = pts.map((p) => {
          const along = (p[c] - pivot[c]) * dir;
          const across = p[axis === 'z' ? 2 : 0] - pivot[axis === 'z' ? 2 : 0];
          return [along, p[1] - pivot[1], axis === 'z' ? across * dir : -across * dir];
        });
        leafProto.set(kind, { node, prim, local, axis, dir });
      }
      continue;
    }
    if (name === RADAR_NODE) {
      radar = { node, prim, pts };
      continue;
    }
    addPrim(zoneOf(name), node, prim, pts);
    collect(node, prim);
  }
}

for (const zone of ['casco', 'torre', 'interior']) {
  const parent = out.createNode(zone);
  scene.addChild(parent);
  for (const g of merged.values()) if (g.zone === zone) await writeGroup(parent, g);
}

/** Pieza suelta (hoja de puerta o radar) con sus vértices ya en su propio marco. */
async function writeLoose(name, prim, pts, node, at = null) {
  const parent = out.createNode(name);
  if (at) parent.setTranslation(at);
  scene.addChild(parent);
  // Normales planas: se recalculan por triángulo (son cajas)
  const I = prim.getIndices().getArray();
  const uv = prim.getAttribute('TEXCOORD_0').getArray();
  const g = { key: materialKey(prim.getMaterial()), src: prim.getMaterial(), pos: [], nor: [], uv: [], col: [], idx: [] };
  for (let i = 0; i < I.length; i += 3) {
    const t = [I[i], I[i + 1], I[i + 2]];
    const [a, b, c] = t.map((k) => pts[k]);
    const u = [0, 1, 2].map((q) => b[q] - a[q]);
    const v = [0, 1, 2].map((q) => c[q] - a[q]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    t.forEach((k) => {
      g.idx.push(g.pos.length / 3);
      g.pos.push(...pts[k]);
      g.nor.push(n[0] / l, n[1] / l, n[2] / l);
      g.uv.push(uv[k * 2], uv[k * 2 + 1]);
    });
  }
  await writeGroup(parent, g);
}
for (const [kind, p] of leafProto) await writeLoose(`hoja_${kind}`, p.prim, p.local, p.node);
let radarAt = null;
if (radar) {
  const t = radar.node.getWorldTranslation();
  radarAt = [-t[0], t[1], -t[2]].map(r3);
  await writeLoose('radar', radar.prim, radar.pts.map((p) => [p[0] - radarAt[0], p[1] - radarAt[1], p[2] - radarAt[2]]), radar.node, radarAt);
}

await out.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await fs.writeFile(OUT_GLB, await io.writeBinary(out));

// ---------------------------------------------------------------- datos

const solid = prune(boxes);
const KINDS = ['piso', 'muro', 'baranda', 'mueble'];
const rows = solid.map((b) => `[${[...b.lo, ...b.hi].map(r3).join(',')},${KINDS.indexOf(b.kind)}]`);
// Contorno de la cubierta (medio ancho en cada z, de proa a popa) y huecos de las escotillas
const deckNode = src.getRoot().listNodes().find((n) => n.getName() === 'ship_deck_main');
const deckPts = worldPoints(deckNode, deckNode.getMesh().listPrimitives()[0]);
const halfAt = new Map();
for (const p of deckPts) halfAt.set(r3(p[2]), Math.max(halfAt.get(r3(p[2])) || 0, Math.abs(r3(p[0]))));
const profile = [...halfAt].sort((a, b) => a[0] - b[0]);
const deckTop = Math.max(...deckPts.map((p) => p[1]));
if (Math.abs(deckTop - DECK_Y) > 0.01) throw new Error(`la cubierta del modelo está a ${deckTop} m, no a ${DECK_Y} m`);
const hatch = src.getRoot().listNodes().find((n) => n.getName() === 'hull_hatch_stairs_midSteel');
const steps = worldPoints(hatch, hatch.getMesh().listPrimitives()[0]);
const holes = [-1, 1].map((s) => {
  const l = steps.filter((p) => Math.sign(p[2]) === s);
  // El hueco de la cubierta: los vértices de la losa que rodean cada escalera
  const z = deckPts.filter((p) => Math.abs(Math.abs(p[0]) - 0.9) < 0.01 && Math.sign(p[2]) === s).map((p) => p[2]);
  if (!l.length || !z.length) throw new Error('no encuentro la escotilla');
  return [-0.9, Math.min(...z), 0.9, Math.max(...z)].map(r3);
});
// Tramos de escalera: peldaños seguidos, del más bajo al más alto. [x0, z0, y0, x1, z1, y1, medio ancho], por el centro
const stairs = [];
for (const b of solid.filter((k) => k.kind === 'piso' && k.hi[1] - k.lo[1] < 0.06 && Math.min(k.hi[0] - k.lo[0], k.hi[2] - k.lo[2]) < 0.45).sort((a, c) => a.hi[1] - c.hi[1])) {
  const along = b.hi[0] - b.lo[0] < b.hi[2] - b.lo[2] ? 0 : 2; // hacia dónde avanza
  const side = 2 - along;
  const mid = (k, c) => (k.lo[c] + k.hi[c]) / 2;
  const run = stairs.find((s) => s.along === along && Math.abs(mid(s.top, side) - mid(b, side)) < 0.05 && Math.abs(mid(s.top, along) - mid(b, along)) < 0.6 && b.hi[1] - s.top.hi[1] > 0.1 && b.hi[1] - s.top.hi[1] < 0.5);
  if (run) run.top = b;
  else stairs.push({ along, low: b, top: b });
}
const stairRows = stairs.filter((s) => s.low !== s.top).map(({ along, low, top }) => {
  const side = 2 - along;
  const c = (k) => [(k.lo[0] + k.hi[0]) / 2, (k.lo[2] + k.hi[2]) / 2, k.hi[1]];
  return [...c(low), ...c(top), (low.hi[side] - low.lo[side]) / 2].map(r3);
});
const funnel = src.getRoot().listNodes().find((n) => n.getName() === 'ship_tower_roof_darkSteel');
const fp = worldPoints(funnel, funnel.getMesh().listPrimitives()[0]);
const funnelAt = [0, 1, 2].map((c) => r3(c === 1 ? max3(fp)[1] : (min3(fp)[c] + max3(fp)[c]) / 2));

await fs.writeFile(OUT_DATA, `// shared/map/scenarios/barco.data.js
// GENERADO por tools/bake_barco.mjs (npm run barco). No editar a mano.
// Barco del escenario «carguero» (client/assets/models/scenarios/carguero/barco.glb), en metros: y = 0 es el mar, la proa va
// hacia -Z. SHIP_BOXES: [x0, y0, z0, x1, y1, z1, clase] con clase 0 piso, 1 muro, 2 baranda, 3 mueble; SHIP_CYLINDERS:
// [x, z, radio, y0, y1]; SHIP_DOORS: [x, y, z de la bisagra, eje, sentido de la hoja, ancho, alto, tipo]; SHIP_WINDOWS:
// [x0, y0, z0, x1, y1, z1]; SHIP_PROFILE: [z, medio ancho] de la cubierta.
// @ts-check

export const SHIP_DECK = ${DECK_Y};
/** @type {number[][]} */
export const SHIP_PROFILE = ${JSON.stringify(profile)};
/** @type {number[][]} huecos de las escotillas [x0, z0, x1, z1] */
export const SHIP_HATCHES = ${JSON.stringify(holes)};
/** @type {number[][]} escaleras [x, z, y del primer peldaño, x, z, y del último, medio ancho] */
export const SHIP_STAIRS = ${JSON.stringify(stairRows)};
export const SHIP_FUNNEL = ${JSON.stringify(funnelAt)};
/** @type {any[][]} */
export const SHIP_DOORS = [
${doors.map((d) => JSON.stringify(d)).join(',\n')}
];
/** @type {number[][]} */
export const SHIP_WINDOWS = [
${windows.map((d) => JSON.stringify(d)).join(',\n')}
];
/** @type {number[][]} */
export const SHIP_CYLINDERS = [
${cylinders.map((d) => JSON.stringify(d)).join(',\n')}
];
/** @type {number[][]} */
export const SHIP_BOXES = [
${rows.join(',\n')}
];
`);
const size = (await fs.stat(OUT_GLB)).size;
const count = Object.fromEntries(KINDS.map((k) => [k, solid.filter((b) => b.kind === k).length]));
console.log(`barco.glb ${(size / 1024).toFixed(0)} KB, ${merged.size} mallas; cajas ${solid.length} de ${boxes.length}`, count, `cilindros ${cylinders.length}, puertas ${doors.length}, vidrios ${windows.length}, radar ${radarAt}`);
console.log([...merged.keys()].join(' '));
console.log('contorno', JSON.stringify(profile), 'huecos', JSON.stringify(holes), 'chimenea', funnelAt);
