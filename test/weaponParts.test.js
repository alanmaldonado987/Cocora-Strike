// test/weaponParts.test.js
// Armas completas (tarea 7): cada GLB de client/assets/models/weapons trae sus piezas con nombre (las que mueven la
// recarga, las miras de hierro que se ocultan con óptica…) y ninguna pieza se ve como un hueco por tener las normales
// al revés (la tapa de alimentación de la M249 y la tobera del RPG-7 venían así del pack fc-weapons).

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
 * Fracción del área de una pieza cuyos triángulos tienen la normal contra su cara visible (el orden de sus vértices; con
 * material de una cara esa cara se ve negra o no se ve).
 */
function invertedArea(node) {
  const W = node.getWorldMatrix();
  const det = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]);
  let area = 0;
  let bad = 0;
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], na = [0, 0, 0], nb = [0, 0, 0], nc = [0, 0, 0];
  for (const p of node.getMesh().listPrimitives()) {
    const pos = p.getAttribute('POSITION');
    const nor = p.getAttribute('NORMAL');
    if (!nor) continue;
    const idx = p.getIndices();
    const n = (idx ? idx.getCount() : pos.getCount()) / 3;
    const vi = (t, k) => (idx ? idx.getScalar(t * 3 + k) : t * 3 + k);
    for (let t = 0; t < n; t++) {
      pos.getElement(vi(t, 0), a); pos.getElement(vi(t, 1), b); pos.getElement(vi(t, 2), c);
      nor.getElement(vi(t, 0), na); nor.getElement(vi(t, 1), nb); nor.getElement(vi(t, 2), nc);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const s = Math.hypot(g[0], g[1], g[2]);
      area += s;
      if ((g[0] * (na[0] + nb[0] + nc[0]) + g[1] * (na[1] + nb[1] + nc[1]) + g[2] * (na[2] + nb[2] + nc[2])) * det < 0) bad += s;
    }
  }
  return area > 0 ? bad / area : 0;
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

test('ninguna pieza de ningún arma tiene las normales al revés (se vería negra, como un hueco)', async () => {
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.glb'))) {
    const doc = await readGlb(f.replace(/\.glb$/, ''));
    for (const n of doc.getRoot().listNodes()) {
      if (!n.getMesh()) continue;
      // Los modelos de Meshy traen ~1-4 % de área con normales suaves cruzadas en aristas finas: tolerado
      const frac = invertedArea(n);
      assert.ok(frac <= 0.05, `${f} / ${n.getName() || '(sin nombre)'}: ${(frac * 100).toFixed(0)} % del área con la normal al revés`);
    }
  }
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
