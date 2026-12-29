// Arma una ciudad en 3D a partir de los datos de OpenStreetMap bajados con bajar_osm.mjs.
// Uso: node tools/colombia/ciudad_osm.mjs <carpeta osm> <carpeta de salida> [--n 8] [--nombre Barranquilla]
// Salida: un GLB por cuadro (edificios, techos, vías, árboles), terreno.glb (suelo, agua, zonas),
// manifest.json y lugares.json. Ejes: +X este, −Z norte, +Y arriba, en metros.
// Datos © colaboradores de OpenStreetMap (ODbL): el crédito debe acompañar al modelo.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import sharp from 'sharp';
import { rng, writeGlb } from './glb.mjs';
import { BBOX } from './bajar_osm.lib.mjs';

const [src, out] = process.argv.slice(2);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const N = Number(arg('--n', 8));
const NAME = arg('--nombre', 'Barranquilla');
if (!src || !out) { console.error('Faltan carpetas'); process.exit(1); }
fs.mkdirSync(out, { recursive: true });

// ---------- Proyección local ----------
const LAT0 = (BBOX.s + BBOX.n) / 2, LON0 = (BBOX.w + BBOX.e) / 2;
const MX = 111320 * Math.cos((LAT0 * Math.PI) / 180), MZ = 110574;
const px = (lon) => (lon - LON0) * MX;       // este
const py = (lat) => (lat - LAT0) * MZ;       // norte (z del mundo = −py)
const X0 = px(BBOX.w), X1 = px(BBOX.e), Y0 = py(BBOX.s), Y1 = py(BBOX.n);
const TW = (X1 - X0) / N, TH = (Y1 - Y0) / N;
const tileOf = (x, y) => {
  const ix = Math.max(0, Math.min(N - 1, Math.floor((x - X0) / TW)));
  const iy = Math.max(0, Math.min(N - 1, Math.floor((y - Y0) / TH)));
  return iy * N + ix;
};
const tileCenter = (t) => [X0 + ((t % N) + 0.5) * TW, Y0 + (Math.floor(t / N) + 0.5) * TH];

// ---------- Mallas que crecen ----------
class Mesh {
  constructor(uv = false) { this.p = []; this.n = []; this.c = []; this.i = []; this.uv = uv ? [] : null; this.count = 0; }
  v(x, y, z, nx, ny, nz, col, u = 0, w = 0) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]);
    if (this.uv) this.uv.push(u, w);
    return this.count++;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  geometry() {
    if (!this.count) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.c), 3, true));
    if (this.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.i), 1));
    return g;
  }
}
const newTile = () => ({ walls: new Mesh(true), roofs: new Mesh(), roads: new Mesh(), trees: new Mesh(), buildings: 0 });
const tiles = Array.from({ length: N * N }, newTile);
const ground = { water: new Mesh(), zones: new Mesh(), base: new Mesh() };

// ---------- Geometría plana ----------
const area2 = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a; }; // >0 antihorario
function cleanRing(geom) {
  const r = [];
  for (const g of geom) {
    if (!g) continue;
    const x = px(g.lon), y = py(g.lat);
    const l = r[r.length - 1];
    if (!l || Math.hypot(l[0] - x, l[1] - y) > 0.05) r.push([x, y]);
  }
  if (r.length > 1 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 0.05) r.pop();
  if (r.length < 3) return null;
  if (area2(r) < 0) r.reverse();
  return r;
}
const centroid = (r) => { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; };
const triangulate = (ring, holes = []) => THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))));
// Recorte de un polígono contra el rectángulo de la zona (Sutherland–Hodgman).
function clipRing(ring) {
  const edges = [[0, X0, 1], [0, X1, -1], [1, Y0, 1], [1, Y1, -1]];
  let r = ring;
  for (const [ax, lim, sign] of edges) {
    const o = [];
    const inside = (p) => (p[ax] - lim) * sign >= 0;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const ia = inside(a), ib = inside(b);
      if (ia) o.push(a);
      if (ia !== ib) { const t = (lim - a[ax]) / (b[ax] - a[ax]); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    r = o;
    if (r.length < 3) return null;
  }
  return r;
}
// Une tramos sueltos (miembros de una relación) en anillos cerrados.
function stitch(segs) {
  const rings = [];
  const pool = segs.map((s) => s.filter(Boolean).map((g) => [g.lon, g.lat])).filter((s) => s.length > 1);
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  while (pool.length) {
    let cur = pool.pop();
    let grew = true;
    while (!same(cur[0], cur[cur.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const s = pool[i], end = cur[cur.length - 1];
        if (same(s[0], end)) { cur = cur.concat(s.slice(1)); pool.splice(i, 1); grew = true; break; }
        if (same(s[s.length - 1], end)) { cur = cur.concat(s.slice(0, -1).reverse()); pool.splice(i, 1); grew = true; break; }
      }
    }
    if (cur.length >= 4 && same(cur[0], cur[cur.length - 1])) rings.push(cur.map(([lon, lat]) => ({ lon, lat })));
  }
  return rings;
}
function polygonsOf(el) {         // -> [{ outer, holes }]
  if (el.type === 'way') {
    const g = el.geometry;
    if (!g || g.length < 4) return [];
    const a = g[0], b = g[g.length - 1];
    if (!a || !b || a.lat !== b.lat || a.lon !== b.lon) return [];
    const r = cleanRing(g);
    return r ? [{ outer: r, holes: [] }] : [];
  }
  if (el.type !== 'relation' || !el.members) return [];
  const outers = stitch(el.members.filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => m.geometry)).map(cleanRing).filter(Boolean);
  const inners = stitch(el.members.filter((m) => m.type === 'way' && m.role === 'inner' && m.geometry).map((m) => m.geometry)).map(cleanRing).filter(Boolean);
  const inside = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  return outers.map((outer) => ({ outer, holes: inners.filter((h) => inside(h[0], outer)).map((h) => h.slice().reverse()) }));
}

// ---------- Colores ----------
const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const shade = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
const HOUSE = [0xf4efe4, 0xf7e9c6, 0xf2d9a0, 0xf0c9a8, 0xe9b59a, 0xcfe3ea, 0xbfe0cf, 0xf5f1ea, 0xe8dcc8, 0xdfa27e, 0xf3e3b0, 0xd9c7b0, 0xc9d6e2, 0xf8f4ee, 0xe6c38f].map(hex);
const TOWER = [0xf2f0ec, 0xe4e2dc, 0xd6dde3, 0xcbd8e2, 0xe9e1d2, 0xbfc9d1, 0xf6f4f0, 0xd9cfc0].map(hex);
const INDUSTRY = [0xbfc3c6, 0xa9b0b5, 0xcfd2cf, 0x9da7ad, 0xd8d3c6].map(hex);
const ROOF_FLAT = [0xb9b5ad, 0xa7a39b, 0xc7c2b8, 0x98958f, 0xd0cbc0].map(hex);
const ROOF_TILE = [0xb5532f, 0xa84a2b, 0xc1653c, 0x9a4428].map(hex);
const ROOF_ZINC = [0xaab0b4, 0x9aa1a6, 0xb9bdbf, 0x8f8a84, 0xa5694f].map(hex);
const ZONES = {
  park: 0x7fb069, garden: 0x86b86f, grass: 0x8dbb6e, pitch: 0x5fa45a, wood: 0x4c8a4a, forest: 0x4c8a4a, scrub: 0x7c9a5c, wetland: 0x6f9a78,
  sand: 0xe3d3a4, beach: 0xe8d9ab, industrial: 0xc9c2b8, commercial: 0xd8cfc4, retail: 0xdccfc4, residential: 0xd6cdbd, parking: 0x9c9a96,
  cemetery: 0x9db38f, farmland: 0xb7bf82, meadow: 0x97bd77, construction: 0xbfae93, brownfield: 0xb0a48f, school: 0xd9cdb5, apron: 0xa8a7a3,
  recreation_ground: 0x86b86f, stadium: 0xbdb7ad, sports_centre: 0xc4bcae, playground: 0xc9b98f, mud: 0x8f8367, heath: 0x9aaa6e, grassland: 0x9cbb7a,
  railway: 0xb7b0a6, port: 0xc0b9ae, military: 0xc4b9a8, quarry: 0xb9ab95, bare_rock: 0xa9a297,
};
const WATER = hex(0x4f8fb5), RIVER = hex(0x7a8f73), LAND = hex(0xc9bf9f);

// ---------- Edificios ----------
const seen = new Set();
const places = [];
const stats = { buildings: 0, roads: 0, trees: 0, polys: 0 };
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

function buildingHeight(tags, areaM2, r) {
  const h = num(tags.height) ?? num(tags['building:height']);
  if (h && h > 1.5 && h < 400) return { h, levels: Math.max(1, Math.round(h / 3.1)) };
  const lv = num(tags['building:levels']);
  if (lv && lv >= 1 && lv < 90) return { h: lv * 3.1 + 0.6, levels: Math.round(lv) };
  const kind = tags.building;
  let levels;
  if (/industrial|warehouse|hangar|manufacture/.test(kind)) return { h: 7 + r() * 5, levels: 1 };
  if (/church|cathedral|chapel|mosque|temple/.test(kind)) return { h: 11 + r() * 8, levels: 1 };
  if (/stadium|grandstand/.test(kind)) return { h: 16 + r() * 8, levels: 2 };
  if (/shed|garage|carport|roof|hut|kiosk|service/.test(kind)) return { h: 2.8 + r() * 0.8, levels: 1 };
  if (/apartments|hotel|office|dormitory/.test(kind)) levels = 4 + Math.floor(r() * 9);
  else if (/hospital|university|school|college|government|public|commercial|retail|supermarket|mall/.test(kind)) levels = 2 + Math.floor(r() * 3);
  else if (areaM2 > 2500) levels = 2 + Math.floor(r() * 3);
  else if (areaM2 > 500) levels = 1 + Math.floor(r() * 3);
  else levels = r() < 0.68 ? 1 : r() < 0.85 ? 2 : 3;
  return { h: levels * 3.1 + 0.4 + r() * 0.5, levels };
}

function addBuilding(el, tags, poly) {
  const { outer, holes } = poly;
  const a = area2(outer) / 2;
  if (a < 4) return;
  const [cx, cy] = centroid(outer);
  if (cx < X0 || cx > X1 || cy < Y0 || cy > Y1) return;
  const r = rng(Number(el.id % 2147483647) + 7);
  const { h, levels } = buildingHeight(tags, a, r);
  const base = Math.max(0, num(tags.min_height) ?? (num(tags['building:min_level']) ?? 0) * 3.1);
  if (h <= base + 0.5) return;
  const t = tileOf(cx, cy), tile = tiles[t];
  const [ox, oy] = tileCenter(t);
  const kind = tags.building || 'yes';
  const industrial = /industrial|warehouse|hangar|manufacture|shed/.test(kind);
  const wallCol = shade((industrial ? INDUSTRY : levels >= 6 ? TOWER : HOUSE)[Math.floor(r() * (industrial ? INDUSTRY : levels >= 6 ? TOWER : HOUSE).length)], 0.93 + r() * 0.12);
  const W = tile.walls;
  const rings = [outer, ...holes];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
      if (len < 0.05) continue;
      const nx = dy / len, nz = dx / len;                 // normal hacia afuera en el mundo
      const us = industrial ? 0 : Math.max(1, Math.round(len / 3.3));
      const vs = industrial ? 0 : Math.max(1, Math.round((h - base) / 3.1));
      const x0 = p[0] - ox, z0 = -(p[1] - oy), x1 = q[0] - ox, z1 = -(q[1] - oy);
      const k = 0.9 + 0.1 * Math.abs(nx) + 0.06 * nz;       // un lado un poco más claro que otro
      const col = shade(wallCol, k);
      const a0 = W.v(x0, base, z0, nx, 0, nz, col, 0, vs), b0 = W.v(x1, base, z1, nx, 0, nz, col, us, vs);
      const b1 = W.v(x1, h, z1, nx, 0, nz, col, us, 0), a1 = W.v(x0, h, z0, nx, 0, nz, col, 0, 0);
      W.quad(a0, b0, b1, a1);
    }
  }
  // techo
  const R = tile.roofs;
  const gable = !holes.length && outer.length === 4 && a < 420 && levels <= 2 && !industrial && r() < 0.5;
  const zinc = industrial || (!gable && levels <= 2 && r() < 0.35);
  if (gable || (industrial && outer.length === 4 && !holes.length)) {
    const e = [0, 1, 2, 3].map((i) => Math.hypot(outer[(i + 1) % 4][0] - outer[i][0], outer[(i + 1) % 4][1] - outer[i][1]));
    const s = e[0] + e[2] < e[1] + e[3] ? 0 : 1;          // lados cortos: s y s+2
    const P = [0, 1, 2, 3].map((i) => outer[(i + s) % 4]);
    const rise = Math.min(industrial ? 2.2 : 2.6, Math.min(e[s], e[(s + 2) % 4]) * (industrial ? 0.16 : 0.3));
    const m1 = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2], m2 = [(P[2][0] + P[3][0]) / 2, (P[2][1] + P[3][1]) / 2];
    const col = shade((industrial ? ROOF_ZINC : r() < 0.6 ? ROOF_TILE : ROOF_ZINC)[Math.floor(r() * 4)], 0.92 + r() * 0.14);
    const V = (p, y) => new THREE.Vector3(p[0] - ox, y, -(p[1] - oy));
    const face = (pts, c) => {
      const n = new THREE.Vector3().crossVectors(pts[1].clone().sub(pts[0]), pts[2].clone().sub(pts[0])).normalize();
      if (n.y < 0) { pts.reverse(); n.negate(); }
      const ids = pts.map((v) => R.v(v.x, v.y, v.z, n.x, n.y, n.z, c));
      if (ids.length === 3) R.tri(ids[0], ids[1], ids[2]); else R.quad(ids[0], ids[1], ids[2], ids[3]);
    };
    face([V(P[1], h), V(P[2], h), V(m2, h + rise), V(m1, h + rise)], col);
    face([V(P[3], h), V(P[0], h), V(m1, h + rise), V(m2, h + rise)], shade(col, 0.88));
    for (const [pa, pb, m] of [[P[0], P[1], m1], [P[2], P[3], m2]]) {   // hastiales
      const dx = pb[0] - pa[0], dy = pb[1] - pa[1], len = Math.hypot(dx, dy) || 1;
      const ids = [V(pa, h), V(pb, h), V(m, h + rise)].map((v) => W.v(v.x, v.y, v.z, dy / len, 0, dx / len, wallCol, 0.02, 0.02));
      W.tri(ids[0], ids[1], ids[2]);
    }
  } else {
    const col = shade((zinc ? ROOF_ZINC : ROOF_FLAT)[Math.floor(r() * 5)], 0.9 + r() * 0.16);
    let faces;
    try { faces = triangulate(outer, holes); } catch { faces = []; }
    const all = [outer, ...holes].flat();
    const start = R.count;
    for (const p of all) R.v(p[0] - ox, h, -(p[1] - oy), 0, 1, 0, col);
    for (const f of faces) {
      const A = all[f[0]], B = all[f[1]], C = all[f[2]];
      const up = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) > 0;   // antihorario en planta = hacia arriba
      if (up) R.tri(start + f[0], start + f[1], start + f[2]); else R.tri(start + f[0], start + f[2], start + f[1]);
    }
    // antepecho y caseta de azotea en los edificios altos
    if (levels >= 5 && !holes.length && a > 120) {
      const k = 0.32 + r() * 0.15, hh = 2.6 + r() * 1.8;
      const box = outer.length === 4 ? outer.map((p) => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]) : [[cx - 3, cy - 3], [cx + 3, cy - 3], [cx + 3, cy + 3], [cx - 3, cy + 3]];
      const c2 = shade(wallCol, 0.9);
      for (let i = 0; i < 4; i++) {
        const p = box[i], q = box[(i + 1) % 4];
        const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
        const ids = [[p, h], [q, h], [q, h + hh], [p, h + hh]].map(([v, y]) => R.v(v[0] - ox, y, -(v[1] - oy), dy / len, 0, dx / len, c2));
        R.quad(ids[0], ids[1], ids[2], ids[3]);
      }
      const ids = box.map((v) => R.v(v[0] - ox, h + hh, -(v[1] - oy), 0, 1, 0, shade(col, 0.95)));
      R.quad(ids[0], ids[1], ids[2], ids[3]);
    }
  }
  tile.buildings++;
  stats.buildings++;
  if (tags.name) places.push({ nombre: tags.name, tipo: tags.amenity || tags.tourism || tags.shop || kind, x: +cx.toFixed(1), z: +(-cy).toFixed(1), alto: +h.toFixed(1) });
}

// ---------- Vías ----------
const ROAD = {
  motorway: [15, 0x4a4a4c, 2], trunk: [14, 0x4c4c4e, 2], primary: [12, 0x505052, 2], secondary: [10, 0x555557, 1.6], tertiary: [8.5, 0x5a5a5c, 1.6],
  motorway_link: [7, 0x4c4c4e, 0], trunk_link: [7, 0x4c4c4e, 0], primary_link: [6.5, 0x505052, 0], secondary_link: [6, 0x555557, 0], tertiary_link: [6, 0x5a5a5c, 0],
  residential: [6.5, 0x626264, 1.4], unclassified: [6, 0x666668, 1.2], living_street: [5.5, 0x6c6c6e, 1.2], service: [3.6, 0x747476, 0], busway: [7, 0x8a4f45, 0],
  pedestrian: [5, 0xcfc8ba, 0], footway: [1.8, 0xd5cfc2, 0], path: [1.4, 0xc4b392, 0], cycleway: [2.2, 0x4f8a5b, 0], steps: [1.8, 0xbdb7aa, 0], track: [3, 0xb7a684, 0],
  construction: [6, 0x9a8f7c, 0], raceway: [8, 0x55555a, 0],
};
const SIDEWALK = hex(0xbcb7ad);
function ribbon(M, pts, ys, width, col, ox, oy, y) {
  const n = pts.length;
  if (n < 2) return;
  const L = [], R = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const hw = width / 2, p = pts[i], yy = y + ys[i];
    L.push(M.v(p[0] - dy * hw - ox, yy, -(p[1] + dx * hw - oy), 0, 1, 0, col));
    R.push(M.v(p[0] + dy * hw - ox, yy, -(p[1] - dx * hw - oy), 0, 1, 0, col));
  }
  for (let i = 0; i < n - 1; i++) M.quad(R[i], R[i + 1], L[i + 1], L[i]);
}
function addRoad(el, tags) {
  const g = (el.geometry || []).filter(Boolean);
  if (g.length < 2) return;
  let spec, lift = 0.5;
  if (tags.highway) { spec = ROAD[tags.highway]; if (tags.area === 'yes') return; }
  else if (tags.railway && /rail|light_rail|tram|narrow_gauge/.test(tags.railway)) { spec = [2.4, 0x6b5a4a, 0]; lift = 0.6; }
  else if (tags.aeroway && /runway|taxiway/.test(tags.aeroway)) { spec = [tags.aeroway === 'runway' ? 45 : 20, 0x58585c, 0]; lift = 0.45; }
  if (!spec) return;
  const pts = g.map((p) => [px(p.lon), py(p.lat)]);
  const [mx, my] = pts[Math.floor(pts.length / 2)];
  if (mx < X0 || mx > X1 || my < Y0 || my > Y1) return;
  let width = spec[0];
  const lanes = num(tags.lanes), w = num(tags.width);
  if (w && w > 1 && w < 60) width = w; else if (lanes && tags.highway) width = Math.max(width * 0.6, Math.min(30, lanes * 3.4 + 1));
  const t = tileOf(mx, my), tile = tiles[t];
  const [ox, oy] = tileCenter(t);
  // los puentes suben y bajan dentro de su propio tramo
  const ys = pts.map(() => 0);
  if (tags.bridge && tags.bridge !== 'no') {
    const top = 6.5 * Math.max(1, num(tags.layer) || 1);
    const d = [0];
    for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = d[d.length - 1], ramp = Math.min(total * 0.3, 90);
    for (let i = 0; i < pts.length; i++) { const e = Math.min(d[i], total - d[i]); const k = Math.min(1, e / ramp); ys[i] = top * k * k * (3 - 2 * k); }
  }
  const col = shade(hex(spec[1]), 0.95 + ((el.id % 7) / 7) * 0.1);
  if (spec[2] && !tags.bridge) ribbon(tile.roads, pts, ys, width + spec[2] * 2 + 1.6, SIDEWALK, ox, oy, 0.38);
  ribbon(tile.roads, pts, ys, width, col, ox, oy, lift);
  if (/motorway|trunk|primary|secondary/.test(tags.highway || '') && !/link/.test(tags.highway)) ribbon(tile.roads, pts, ys, 0.22, hex(0xe8c94a), ox, oy, lift + 0.06);
  stats.roads++;
}

// ---------- Árboles ----------
const LEAF = [0x3f7f3c, 0x4b8c41, 0x5a9a48, 0x356e36, 0x6aa551, 0x2f6a3a].map(hex);
const TRUNK = hex(0x6a4e37);
function addTree(x, y, r) {
  if (x < X0 || x > X1 || y < Y0 || y > Y1) return;
  const t = tileOf(x, y), M = tiles[t].trees;
  const [ox, oy] = tileCenter(t);
  const h = 5 + r() * 7, rad = 1.8 + r() * 2.6, trunk = h * (0.3 + r() * 0.15);
  const col = shade(LEAF[Math.floor(r() * LEAF.length)], 0.9 + r() * 0.2);
  const lx = x - ox, lz = -(y - oy), rot = r() * Math.PI;
  const ring = (yy, rr, n) => Array.from({ length: n }, (_, i) => { const a = rot + (i / n) * Math.PI * 2; return [lx + Math.cos(a) * rr, yy, lz + Math.sin(a) * rr, Math.cos(a), Math.sin(a)]; });
  const tb = ring(0, 0.22, 4), tt = ring(trunk, 0.16, 4);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const ids = [tb[i], tb[j], tt[j], tt[i]].map((p) => M.v(p[0], p[1], p[2], p[3], 0, p[4], TRUNK));
    M.quad(ids[3], ids[2], ids[1], ids[0]);
  }
  // copa: dos anillos y dos puntas
  const levels = [[trunk * 0.85, rad * 0.62], [trunk + (h - trunk) * 0.42, rad], [trunk + (h - trunk) * 0.8, rad * 0.62]];
  const n = 6, rings = levels.map(([yy, rr], k) => ring(yy, rr, n).map((p) => M.v(p[0], p[1], p[2], p[3] * 0.8, (k - 1) * 0.6, p[4] * 0.8, shade(col, 0.82 + k * 0.12))));
  const bottom = M.v(lx, trunk * 0.7, lz, 0, -1, 0, shade(col, 0.7)), topv = M.v(lx, h, lz, 0, 1, 0, shade(col, 1.12));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    M.tri(bottom, rings[0][i], rings[0][j]);
    M.quad(rings[0][j], rings[0][i], rings[1][i], rings[1][j]);
    M.quad(rings[1][j], rings[1][i], rings[2][i], rings[2][j]);
    M.tri(rings[2][j], rings[2][i], topv);
  }
  stats.trees++;
}
function scatterTrees(ring, density, cap, r) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const want = Math.min(cap, Math.floor((area2(ring) / 2) * density));
  const inside = (p) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > p[1]) !== (ring[j][1] > p[1]) && p[0] < ((ring[j][0] - ring[i][0]) * (p[1] - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c; return c; };
  for (let k = 0, tries = 0; k < want && tries < want * 6; tries++) {
    const p = [x0 + r() * (x1 - x0), y0 + r() * (y1 - y0)];
    if (inside(p)) { addTree(p[0], p[1], r); k++; }
  }
}

// ---------- Suelo, agua y zonas ----------
function fill(M, poly, col, y) {
  const outer = clipRing(poly.outer);
  if (!outer || outer.length < 3) return null;
  const clipped = outer.length !== poly.outer.length || outer.some((p, i) => p !== poly.outer[i]);
  const holes = clipped ? [] : poly.holes;
  let faces;
  try { faces = triangulate(outer, holes); } catch { return null; }
  const all = [outer, ...holes].flat();
  const start = M.count;
  for (const p of all) M.v(p[0], y, -p[1], 0, 1, 0, col);
  for (const f of faces) {
    const A = all[f[0]], B = all[f[1]], C = all[f[2]];
    if ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) > 0) M.tri(start + f[0], start + f[1], start + f[2]); else M.tri(start + f[0], start + f[2], start + f[1]);
  }
  stats.polys++;
  return outer;
}
const coast = [];
function addArea(el, tags) {
  const r = rng(Number(el.id % 2147483647) + 31);
  if (tags.natural === 'coastline' && el.type === 'way') { coast.push((el.geometry || []).filter(Boolean).map((p) => [px(p.lon), py(p.lat)])); return; }
  const water = tags.natural === 'water' || tags.waterway === 'riverbank' || tags.landuse === 'reservoir' || tags.landuse === 'basin' || tags.natural === 'bay' || tags.waterway === 'dock';
  let key = null;
  if (!water) {
    for (const k of [tags.leisure, tags.natural, tags.landuse, tags.amenity, tags.aeroway]) if (k && ZONES[k] !== undefined) { key = k; break; }
    if (!key) {
      // ríos, caños y arroyos dibujados como línea
      if (el.type === 'way' && tags.waterway && /river|canal|stream|drain|ditch/.test(tags.waterway) && tags.tunnel !== 'yes' && tags.tunnel !== 'culvert') {
        const pts = (el.geometry || []).filter(Boolean).map((p) => [px(p.lon), py(p.lat)]);
        if (pts.length > 1 && pts[0][0] > X0 - 500 && pts[0][0] < X1 + 500) ribbon(ground.water, pts, pts.map(() => 0), tags.waterway === 'river' ? 14 : tags.waterway === 'canal' ? 9 : 3.5, shade(RIVER, 0.95), 0, 0, 0.3);
      }
      return;
    }
  }
  for (const poly of polygonsOf(el)) {
    if (water) {
      const big = area2(poly.outer) / 2 > 2e6;
      fill(ground.water, poly, tags.water === 'river' || tags.waterway === 'riverbank' || big ? RIVER : WATER, 0.28);
    } else {
      const green = /park|garden|grass|pitch|wood|forest|scrub|wetland|meadow|recreation_ground|cemetery|heath|grassland/.test(key);
      const outer = fill(ground.zones, poly, shade(hex(ZONES[key]), 0.96 + r() * 0.08), green ? 0.2 : 0.1);
      if (!outer) continue;
      if (/wood|forest/.test(key)) scatterTrees(outer, 1 / 420, 1400, r);
      else if (/park|garden|cemetery|recreation_ground/.test(key)) scatterTrees(outer, 1 / 160, 700, r);
      else if (/wetland|scrub/.test(key)) scatterTrees(outer, 1 / 2600, 500, r);
    }
  }
}

// El mar: se arma con la línea de costa (el agua queda a la derecha del sentido del trazo).
function buildSea() {
  if (!coast.length) return;
  const key = (p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
  const byStart = new Map(coast.map((c) => [key(c[0]), c]));
  const used = new Set();
  const chains = [];
  for (const c of coast) {
    if (used.has(c) || [...coast].some((o) => o !== c && key(o[o.length - 1]) === key(c[0]) && !used.has(o))) continue;
    let cur = c.slice(); used.add(c);
    for (let nx = byStart.get(key(cur[cur.length - 1])); nx && !used.has(nx); nx = byStart.get(key(cur[cur.length - 1]))) { used.add(nx); cur = cur.concat(nx.slice(1)); }
    chains.push(cur);
  }
  for (const c of coast) if (!used.has(c)) chains.push(c);
  // tramos dentro del rectángulo, cortados en el borde
  const inside = (p) => p[0] >= X0 && p[0] <= X1 && p[1] >= Y0 && p[1] <= Y1;
  const cut = (a, b) => {          // a dentro, b fuera
    let t = 1;
    if (b[0] < X0) t = Math.min(t, (X0 - a[0]) / (b[0] - a[0])); if (b[0] > X1) t = Math.min(t, (X1 - a[0]) / (b[0] - a[0]));
    if (b[1] < Y0) t = Math.min(t, (Y0 - a[1]) / (b[1] - a[1])); if (b[1] > Y1) t = Math.min(t, (Y1 - a[1]) / (b[1] - a[1]));
    return [Math.max(X0, Math.min(X1, a[0] + (b[0] - a[0]) * t)), Math.max(Y0, Math.min(Y1, a[1] + (b[1] - a[1]) * t))];
  };
  const pieces = [];
  for (const ch of chains) {
    let cur = null;
    for (let i = 0; i < ch.length; i++) {
      const p = ch[i], inP = inside(p);
      if (inP) { if (!cur) cur = i > 0 ? [cut(p, ch[i - 1])] : []; cur.push(p); }
      else if (cur) { cur.push(cut(ch[i - 1], p)); pieces.push(cur); cur = null; }
    }
    if (cur && cur.length > 1) pieces.push(cur);
  }
  // posición a lo largo del borde, en el sentido de las agujas del reloj visto desde arriba (norte arriba)
  const P = 2 * (X1 - X0) + 2 * (Y1 - Y0);
  const along = (p) => {
    const e = 0.5;
    if (Math.abs(p[1] - Y1) < e) return p[0] - X0;                               // borde norte, hacia el este
    if (Math.abs(p[0] - X1) < e) return (X1 - X0) + (Y1 - p[1]);                 // borde este, hacia el sur
    if (Math.abs(p[1] - Y0) < e) return (X1 - X0) + (Y1 - Y0) + (X1 - p[0]);     // borde sur, hacia el oeste
    if (Math.abs(p[0] - X0) < e) return 2 * (X1 - X0) + (Y1 - Y0) + (p[1] - Y0); // borde oeste, hacia el norte
    return null;
  };
  const corners = [[X1 - X0, [X1, Y1]], [(X1 - X0) + (Y1 - Y0), [X1, Y0]], [2 * (X1 - X0) + (Y1 - Y0), [X0, Y0]], [P, [X0, Y1]]];
  const open = pieces.filter((s) => along(s[0]) !== null && along(s[s.length - 1]) !== null);
  const done = new Set();
  for (const first of open) {
    if (done.has(first)) continue;
    const ring = [];
    let seg = first;
    for (let guard = 0; guard < 200 && seg && !done.has(seg); guard++) {
      done.add(seg);
      ring.push(...seg);
      // con el agua a la derecha, el anillo del mar gira como el reloj: se sigue el borde en ese sentido
      const from = along(seg[seg.length - 1]);
      let best = null, bestD = Infinity;
      for (const s of open) { const d = (along(s[0]) - from + P) % P; if (d < bestD) { bestD = d; best = s; } }
      for (const [pos, pt] of corners) { const d = (pos - from + P) % P; if (d > 1e-6 && d < bestD) ring.push({ d, pt }); }
      const cs = ring.filter((v) => v.d !== undefined).sort((a, b) => a.d - b.d).map((v) => v.pt);
      for (let i = ring.length - 1; i >= 0; i--) if (ring[i].d !== undefined) ring.splice(i, 1);
      ring.push(...cs);
      seg = best === first ? null : best;
    }
    const r = ring.slice();
    if (area2(r) < 0) r.reverse();
    if (r.length >= 3) fill(ground.water, { outer: r, holes: [] }, WATER, 0.24);
  }
}

// ---------- Lectura ----------
const files = fs.readdirSync(src).filter((f) => f.endsWith('.json')).sort();
console.log(`${files.length} archivos`);
for (const f of files) {
  const layer = f.split('_')[0];
  const json = JSON.parse(fs.readFileSync(path.join(src, f), 'utf8'));
  for (const el of json.elements) {
    // las relaciones de los cuadros vienen sin miembros (out tags): las completas están en suelo_rel.json
    if (el.type === 'relation' && !el.members) continue;
    const id = `${layer}${el.type[0]}${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const tags = el.tags || {};
    if (layer === 'ed') {
      if (tags['building:part'] && !tags.building) tags.building = 'yes';
      if (tags.building && tags.building !== 'no') for (const poly of polygonsOf(el)) addBuilding(el, tags, poly);
    } else if (layer === 'via') {
      if (el.type === 'node') { if (tags.natural === 'tree') addTree(px(el.lon), py(el.lat), rng(Number(el.id % 2147483647))); }
      else addRoad(el, tags);
    } else if (!tags.building) addArea(el, tags);
  }
}
buildSea();
{ const ids = [[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]].map((p) => ground.base.v(p[0], 0, -p[1], 0, 1, 0, LAND)); ground.base.quad(ids[0], ids[1], ids[2], ids[3]); }
console.log(stats);

// ---------- Textura de fachada: una celda con ventana, se repite por piso y por tramo ----------
async function facadeTexture() {
  const S = 128, buf = Buffer.alloc(S * S * 3);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    let c = [236, 234, 230];
    if (v > 0.94) c = [214, 211, 205];                                   // cornisa de piso
    const inX = u > 0.26 && u < 0.74, inY = v > 0.2 && v < 0.7;
    if (u > 0.23 && u < 0.77 && v > 0.17 && v < 0.74) c = [205, 202, 196];  // marco
    if (inX && inY) {
      const g = 0.75 + 0.25 * (1 - v);
      c = [62 * g, 84 * g, 104 * g];                                     // vidrio
      if (Math.abs(u - 0.5) < 0.012 || Math.abs(v - 0.45) < 0.012) c = [190, 188, 182];
    }
    if (u > 0.22 && u < 0.78 && v >= 0.74 && v < 0.77) c = [188, 185, 178];   // alféizar
    buf.set(c, (y * S + x) * 3);
  }
  return sharp(buf, { raw: { width: S, height: S, channels: 3 } }).png().toBuffer();
}

// ---------- Escritura ----------
const CREDIT = '© colaboradores de OpenStreetMap (ODbL)';
const facade = await facadeTexture();
const mWalls = { name: 'fachadas', roughness: 0.9, textures: null, colorMap: facade };
const mk = (name, roughness = 0.95, extra = {}) => ({ name, roughness, ...extra });
const MAT = { walls: mWalls, roofs: mk('techos', 0.85), roads: mk('vias', 0.95), trees: mk('arboles', 0.9), water: mk('agua', 0.25), zones: mk('zonas', 1), base: mk('suelo', 1) };
const manifest = { name: NAME, credit: CREDIT, bbox: BBOX, origin: { lat: LAT0, lon: LON0 }, size: [X1 - X0, Y1 - Y0], stats, tiles: [] };
let tris = 0;
for (let t = 0; t < tiles.length; t++) {
  const tile = tiles[t];
  const [ox, oy] = tileCenter(t);
  const parts = [];
  for (const k of ['walls', 'roofs', 'roads', 'trees']) {
    const g = tile[k].geometry();
    if (g) { parts.push({ name: k, geometry: g, material: MAT[k], translation: [ox, 0, -oy] }); tris += g.index.count / 3; }
  }
  if (!parts.length) continue;
  const id = `${t % N}_${Math.floor(t / N)}`, file = `cuadro_${id}.glb`;
  await writeGlb(path.join(out, file), parts, { compress: true, extras: CREDIT });
  manifest.tiles.push({ id, file, center: [ox, -oy], buildings: tile.buildings });
}
{
  const parts = [];
  for (const k of ['base', 'zones', 'water']) { const g = ground[k].geometry(); if (g) { parts.push({ name: k, geometry: g, material: MAT[k] }); tris += g.index.count / 3; } }
  await writeGlb(path.join(out, 'terreno.glb'), parts, { extras: CREDIT });
  manifest.tiles.unshift({ id: 'terreno', file: 'terreno.glb', center: [0, 0], buildings: 0 });
}
manifest.triangles = Math.round(tris);
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
places.sort((a, b) => a.nombre.localeCompare(b.nombre));
fs.writeFileSync(path.join(out, 'lugares.json'), JSON.stringify(places));
console.log(`${manifest.tiles.length} archivos, ${Math.round(tris).toLocaleString('es')} triángulos, ${places.length} lugares con nombre`);
