// test/weaponParts.test.js
// Armas completas (tarea 7): cada GLB de client/assets/models/weapons trae sus piezas con nombre (las que mueven la
// recarga, las miras de hierro que se ocultan con óptica…) y ninguna pieza está del revés: las piezas cerradas con el
// orden de los vértices hacia fuera (volumen con signo positivo) y las normales del mismo lado (la tapa de alimentación de
// la M249 y la campana del RPG-7 venían del revés del pack fc-weapons: con material de una cara se veían por dentro).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { WEAPON_VARIANTS } from '../shared/weaponVariants.js';

const DIR = new URL('../client/assets/models/weapons/', import.meta.url);

/** Piezas con nombre que debe traer cada modelo (las que usa el juego o que se separaron al importar). */
const EXPECTED_PARTS = {
  makarov: ['slide', 'magazine', 'trigger', 'hammer'],
  revolver_357: ['geometry_0'],
  shotgun_870: ['fore_stock', 'ejection_port', 'trigger'],
  mp5: ['body', 'bolt', 'magazine'],
  m4a1: ['magazine', 'charging_handle', 'sight', 'sight_2', 'front_post'],
  ak47: ['magazine', 'rear_sight', 'front_post'],
  // M249: caja de cinta, tapa de alimentación y cinta sueltas (la recarga las mueve: viewmodel.js m249Parts)
  m249: ['box', 'cover', 'belt', 'belt_links', 'rear_base', 'rear_ring', 'front_post'],
  // RPG-7: el cohete aparte (se ve solo cargado) y su tobera trasera
  rpg7: ['rocketbullet_low.001', 'aw_part_rocket_launcher_alt_part_blued', 'aw_part_rocket_launcher_alt_part_steel'],
  grenade_frag: ['pin'],
  flashbang: ['pin'],
  smoke_m18: ['pin'],
  molotov: ['fabric']
};

let _io = null;
async function readGlb(name) {
  if (!_io) {
    await MeshoptDecoder.ready;
    _io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  }
  return _io.read(fileURLToPath(new URL(`${name}.glb`, DIR)));
}

/** Nombres de los nodos con malla o con hijos (los nodos con hijos y malla dejan la malla en un hijo sin nombre). */
const nodeNames = (doc) =>
  new Set(doc.getRoot().listNodes().filter((n) => n.getMesh() || n.listChildren().length).map((n) => n.getName().toLowerCase()));

/**
 * Orientación de una pieza (espacio del GLB): por componente conexa (vértices soldados por posición) si está cerrada
 * (cada arista en dos triángulos) y su volumen con signo respecto a su centroide (positivo = orden de los vértices hacia
 * fuera, que es la cara que dibuja un material de una cara), y la fracción del área con la normal contra el orden.
 * @returns {{ negative: { tris: number, cm3: number }[], closed: number, badNormalArea: number }}
 */
function orientation(node) {
  const W = node.getWorldMatrix();
  const det = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]);
  const P = [];
  const N = [];
  const v = [0, 0, 0];
  for (const p of node.getMesh().listPrimitives()) {
    const pos = p.getAttribute('POSITION');
    const nor = p.getAttribute('NORMAL');
    const idx = p.getIndices();
    const cnt = idx ? idx.getCount() : pos.getCount();
    for (let i = 0; i < cnt; i++) {
      const j = idx ? idx.getScalar(i) : i;
      pos.getElement(j, v);
      P.push([0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k]));
      if (nor) {
        nor.getElement(j, v);
        // Normal al espacio del GLB con la parte lineal (los nodos de estos GLB escalan igual en los tres ejes)
        N.push([0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2]));
      } else N.push(null);
    }
  }
  const ids = new Map();
  const id = P.map((p) => {
    const key = p.map((x) => Math.round(x * 1e4)).join(',');
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key);
  });
  const parent = Int32Array.from({ length: ids.size }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const T = P.length / 3;
  for (let t = 0; t < T; t++) {
    const r = find(id[t * 3]);
    parent[find(id[t * 3 + 1])] = r;
    parent[find(id[t * 3 + 2])] = r;
  }
  const comps = new Map();
  for (let t = 0; t < T; t++) {
    const r = find(id[t * 3]);
    if (!comps.has(r)) comps.set(r, []);
    comps.get(r).push(t);
  }
  const out = { negative: [], closed: 0, badNormalArea: 0 };
  let area = 0;
  let bad = 0;
  for (const tris of comps.values()) {
    const edges = new Map();
    const c = [0, 0, 0];
    for (const t of tris) for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) c[j] += P[t * 3 + k][j] / (tris.length * 3);
    let vol = 0;
    for (const t of tris) {
      const [a, b, d] = [0, 1, 2].map((k) => P[t * 3 + k].map((x, j) => x - c[j]));
      vol += (a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6;
      for (let k = 0; k < 3; k++) {
        const e = [id[t * 3 + k], id[t * 3 + ((k + 1) % 3)]].sort((x, y) => x - y).join('_');
        edges.set(e, (edges.get(e) || 0) + 1);
      }
      const u = P[t * 3 + 1].map((x, j) => x - P[t * 3][j]);
      const w = P[t * 3 + 2].map((x, j) => x - P[t * 3][j]);
      const g = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const s = Math.hypot(g[0], g[1], g[2]);
      area += s;
      if (N[t * 3]) {
        const n = [0, 1, 2].map((j) => N[t * 3][j] + N[t * 3 + 1][j] + N[t * 3 + 2][j]);
        // Con el nodo reflejado (determinante negativo) la normal transformada queda del otro lado
        if ((g[0] * n[0] + g[1] * n[1] + g[2] * n[2]) * Math.sign(det || 1) < 0) bad += s;
      }
    }
    if (![...edges.values()].every((x) => x === 2)) continue;
    out.closed++;
    // Con el nodo reflejado three.js dibuja la otra cara: cuenta el volumen con el signo del determinante
    if (vol * Math.sign(det || 1) < 0) out.negative.push({ tris: tris.length, cm3: +(vol * 1e6).toFixed(1) });
  }
  out.badNormalArea = area > 0 ? bad / area : 0;
  return out;
}

/** Caja (espacio del GLB) de un nodo con malla. */
function boundsOf(node) {
  const W = node.getWorldMatrix();
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const v = [0, 0, 0];
  for (const p of node.getMesh().listPrimitives()) {
    const pos = p.getAttribute('POSITION');
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      for (let k = 0; k < 3; k++) {
        const w = W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k];
        lo[k] = Math.min(lo[k], w);
        hi[k] = Math.max(hi[k], w);
      }
    }
  }
  return { lo, hi };
}

test('cada arma del catálogo tiene su GLB y trae sus piezas con nombre', async () => {
  const refs = new Set(Object.values(WEAPON_VARIANTS).flat().filter((v) => v.source === 'glb').map((v) => v.ref));
  for (const ref of refs) assert.ok(fs.existsSync(new URL(`${ref}.glb`, DIR)), `falta weapons/${ref}.glb`);
  for (const [name, parts] of Object.entries(EXPECTED_PARTS)) {
    const names = nodeNames(await readGlb(name));
    for (const p of parts) assert.ok(names.has(p), `${name}: el GLB no tiene la pieza "${p}"`);
  }
});

test('ninguna pieza de ningún arma está del revés: las cerradas hacia fuera y las normales del lado de su cara', async () => {
  let closed = 0;
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.glb'))) {
    const doc = await readGlb(f.replace(/\.glb$/, ''));
    for (const n of doc.getRoot().listNodes()) {
      if (!n.getMesh()) continue;
      const o = orientation(n);
      const name = `${f} / ${n.getName() || '(sin nombre)'}`;
      closed += o.closed;
      assert.deepEqual(o.negative, [], `${name}: piezas cerradas del revés (volumen negativo)`);
      // Los modelos de Meshy traen ~1-4 % de área con normales suaves cruzadas en aristas finas: tolerado
      assert.ok(o.badNormalArea <= 0.05, `${name}: ${(o.badNormalArea * 100).toFixed(0)} % del área con la normal contra su cara`);
    }
  }
  assert.ok(closed > 50, 'se comprobaron las piezas cerradas (miras, cinta, tapa, campana del RPG-7…)');
});

test('M249: la caja de cinta es una pieza entera bajo el cajón, la tapa va encima y el cuerpo ya no trae la caja', async () => {
  const doc = await readGlb('m249');
  const node = (name) => doc.getRoot().listNodes().find((n) => n.getName() === name && n.getMesh());
  const box = boundsOf(node('box'));
  const cover = boundsOf(node('cover'));
  const body = node('geometry_0');
  const belt = boundsOf(node('belt'));
  // Caja: bajo la cinta, ancha como la del modelo (34 cm con sus orejas) y alta (más de 20 cm)
  assert.ok(box.hi[1] <= belt.lo[1] + 0.02 && box.hi[1] - box.lo[1] > 0.2 && box.hi[0] - box.lo[0] > 0.3, 'caja bajo la cinta');
  // Tapa: placa fina sobre la cinta y sobre la caja, en el mismo tramo de z
  assert.ok(cover.lo[1] > belt.hi[1] + 0.1 && cover.hi[1] - cover.lo[1] < 0.02, 'tapa fina encima');
  assert.ok(cover.lo[2] < box.hi[2] && cover.hi[2] > box.lo[2], 'tapa sobre el tramo de la caja');
  // El cuerpo no conserva triángulos dentro de la caja (si no, al quitarla quedaría su copia)
  const W = body.getWorldMatrix();
  const v = [0, 0, 0];
  let inside = 0;
  for (const p of body.getMesh().listPrimitives()) {
    const pos = p.getAttribute('POSITION');
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      const w = [0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k]);
      if (w.every((x, k) => x > box.lo[k] + 0.01 && x < box.hi[k] - 0.01) && w[1] < box.hi[1] - 0.05) inside++;
    }
  }
  assert.equal(inside, 0, 'vértices del cuerpo dentro de la caja');
});

/** Triángulos de todas las mallas en el espacio del GLB (x, y, z seguidos de 9 en 9). */
function worldTriangles(doc) {
  const out = [];
  const v = [0, 0, 0];
  for (const n of doc.getRoot().listNodes()) {
    if (!n.getMesh()) continue;
    const W = n.getWorldMatrix();
    for (const p of n.getMesh().listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      const idx = p.getIndices();
      const cnt = idx ? idx.getCount() : pos.getCount();
      for (let i = 0; i < cnt; i++) {
        pos.getElement(idx ? idx.getScalar(i) : i, v);
        for (let k = 0; k < 3; k++) out.push(W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k]);
      }
    }
  }
  return out;
}

/**
 * ¿Corta el rayo (o + t·d, t > 0) algún triángulo por su cara visible? (Möller-Trumbore con las caras de atrás
 * descartadas, como el material de una cara: desde dentro del cajón sus paredes no se ven)
 */
function rayHits(tris, o, d) {
  for (let i = 0; i < tris.length; i += 9) {
    const e1 = [tris[i + 3] - tris[i], tris[i + 4] - tris[i + 1], tris[i + 5] - tris[i + 2]];
    const e2 = [tris[i + 6] - tris[i], tris[i + 7] - tris[i + 1], tris[i + 8] - tris[i + 2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (det < 1e-12) continue;
    const s = [o[0] - tris[i], o[1] - tris[i + 1], o[2] - tris[i + 2]];
    const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
    if (w < 0 || u + w > 1) continue;
    if ((e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det > 0) return true;
  }
  return false;
}

test('M249: el cajón sobre la caja no se ve de lado a lado (antes se veía el suelo a través del arma)', async () => {
  const tris = worldTriangles(await readGlb('m249'));
  // Rayos de izquierda a derecha (y en diagonal hacia abajo, como desde la cámara en primera persona) por la ventana del
  // cajón (espacio del GLB de fc-weapons: boca en -Z, +X a la derecha del tirador)
  let through = 0;
  let total = 0;
  const seen = [];
  // [x, y0, y1, z0, z1, rayos]: la ventana sobre la caja; bajo su pared, sobre la caja; y delante de la caja, mirando
  // hacia la boca por la ventana (el hueco del cajón delante de la cinta, visto en primera persona al recargar)
  // (de lado, y de arriba hacia abajo desde atrás como la cámara en primera persona; de 45° desde delante, justo en el
  // borde de atrás de la caja, queda un rayo de 520 que pasa por detrás de la caja: despreciable)
  const ACROSS = [[1, 0, 0], [1, -0.35, 0], [1, -0.6, 0.2], [1, -1, -0.3], [0.6, -1, 0]];
  const FORWARD = [[1, -0.5, -0.8], [0.6, -0.8, -1], [1, -0.2, -1]];
  for (const [cx, y0, y1, z0, z1, dirs] of [[0, 0.105, 0.165, -0.27, -0.165, ACROSS], [0.07, 0.085, 0.097, -0.27, -0.165, ACROSS], [0, 0.13, 0.165, -0.355, -0.3, FORWARD]]) {
    for (let y = y0; y <= y1 + 1e-9; y += (y1 - y0) / 4) {
      for (let z = z0; z <= z1 + 1e-9; z += (z1 - z0) / 7) {
        // Cada rayo pasa por (cx, y, z), dentro del cajón (y bajo su pared, sobre la caja), y sale 40 cm antes por la
        // izquierda (y arriba)
        for (const d of dirs) {
          total++;
          const k = 0.4 / Math.hypot(d[0], d[1], d[2]);
          if (!rayHits(tris, [cx - d[0] * k, y - d[1] * k, z - d[2] * k], d)) {
            through++;
            if (seen.length < 3) seen.push(`(${cx}, ${y.toFixed(3)}, ${z.toFixed(3)}) → [${d}]`);
          }
        }
      }
    }
  }
  assert.ok(total > 100);
  assert.equal(through, 0, `${through} de ${total} rayos atraviesan el cajón: ${seen.join('; ')}`);
});
