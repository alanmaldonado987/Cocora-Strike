// Dibujo del escenario «Castillo San Felipe» (npm run castillo): arma el modelo con las mismas medidas con que se choca
// (shared/map/scenarios/castillo.js) y lo escribe en client/assets/models/scenarios/castillo_san_felipe/.
// Las calles y los edificios de alrededor (solo decorado) salen de tools/colombia/castillo_osm.json.
// Modelo propio hecho por código; planta © colaboradores de OpenStreetMap (ODbL).
// Ejes: +X este, −Z norte, +Y arriba. El origen del modelo queda sobre el piso que hay en el centro del mapa, porque
// el juego apoya cada pieza en el terreno de su sitio (scenarioPieces.js).
import fs from 'node:fs';
import * as THREE from 'three';
import { bakeTextures, fbm, rng, writeGlb } from './colombia/glb.mjs';
import {
  BATTER, CASTILLO_GROUND_HALF, CASTILLO_HALF, CASTILLO_RAMPS, RAMP_LANDING, CASTILLO_TIERS, T1_BASE,
  castilloHeight, castilloHill, castilloProps, inRampZone, inRing, offsetRing, parapetPieces
} from '../shared/map/scenarios/castillo.js';
import { CASTILLO_RINGS } from '../shared/map/scenarios/castillo.data.js';

const out = process.argv[2] || 'client/assets/models/scenarios/castillo_san_felipe/castillo_san_felipe.glb';
const osm = JSON.parse(fs.readFileSync(new URL('./colombia/castillo_osm.json', import.meta.url), 'utf8'));
for (const w of osm) w.pts = w.pts.map(([x, n]) => [x + 22, n - 54]);        // al marco centrado de castillo.data.js
const R = rng(1657);
const Y0 = castilloHeight(0, 0, false);

// ---------- Malla ----------
class Mesh {
  constructor(colored = false) { this.p = []; this.uv = []; this.c = colored ? [] : null; }
  tri(a, b, c, ua, ub, uc, hint, col) {
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3().subVectors(b, a), new THREE.Vector3().subVectors(c, a));
    if (hint && n.dot(hint) < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; }
    this.p.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    if (this.c) for (let i = 0; i < 3; i++) this.c.push(col[0], col[1], col[2]);
  }
  quad(a, b, c, d, ua, ub, uc, ud, hint, col) { this.tri(a, b, c, ua, ub, uc, hint, col); this.tri(a, c, d, ua, uc, ud, hint, col); }
  /** Geometría de three ya colocada; con uvScale, las UV salen del mundo (metros). */
  add(geo, matrix, col, uvScale = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      this.p.push(p.getX(i), p.getY(i), p.getZ(i));
      if (uvScale) this.uv.push((p.getX(i) + p.getZ(i)) * uvScale, p.getY(i) * uvScale); else this.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      if (this.c) this.c.push(col[0], col[1], col[2]);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    if (this.c) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.c), 3, true));
    g.computeVertexNormals();
    return g;
  }
}
const stone = new Mesh(), floor = new Mesh(), grass = new Mesh(), paint = new Mesh(true);
const V = (x, h, n) => new THREE.Vector3(x, h - Y0, -n);         // (este, alto sobre la calle, norte)
const UP = new THREE.Vector3(0, 1, 0);
const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const TM = (x, h, n, ry = 0) => new THREE.Matrix4().compose(V(x, h, n), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
const SW = 1 / 3.2;                                               // metros de muralla por vuelta de textura
const tri2d = (ring, holes = []) => THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))));
const ccw = (r) => {
  const o = r.slice();
  if (Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) < 0.01) o.pop();
  let a = 0;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += (o[j][0] - o[i][0]) * (o[j][1] + o[i][1]);
  if (a < 0) o.reverse();
  return o;
};

// ---------- Piezas ----------
function wallBand(top, yTop, base, yBase, mesh = stone) {
  let u = 0;
  const n = top.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const len = Math.hypot(top[j][0] - top[i][0], top[j][1] - top[i][1]);
    const outward = new THREE.Vector3(top[j][1] - top[i][1], 0.3, top[j][0] - top[i][0]);
    mesh.quad(V(base[i][0], yBase, base[i][1]), V(base[j][0], yBase, base[j][1]), V(top[j][0], yTop, top[j][1]), V(top[i][0], yTop, top[i][1]),
      [u * SW, yBase * SW], [(u + len) * SW, yBase * SW], [(u + len) * SW, yTop * SW], [u * SW, yTop * SW], outward);
    u += len;
  }
}
function cap(ring, y, mesh = floor, s = 1 / 4, holes = []) {
  const all = [ring, ...holes].flat();
  for (const f of tri2d(ring, holes)) {
    const [a, b, c] = f.map((i) => all[i]);
    mesh.tri(V(a[0], y, a[1]), V(b[0], y, b[1]), V(c[0], y, c[1]), [a[0] * s, a[1] * s], [b[0] * s, b[1] * s], [c[0] * s, c[1] * s], UP);
  }
}
/** Una plataforma: muralla en talud, cordón, piso, banqueta por tramos (se corta en las rampas) y merlones. */
function tier(t) {
  const { ring, base: yBase, top: yTop } = t;
  wallBand(ring, yTop - 0.35, offsetRing(ring, (yTop - yBase) * BATTER), yBase);
  const cord = offsetRing(ring, 0.18);
  wallBand(cord, yTop - 0.3, ring, yTop - 0.35); wallBand(cord, yTop - 0.05, cord, yTop - 0.3); wallBand(ring, yTop, cord, yTop - 0.05);
  cap(ring, yTop);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dx = (b[0] - a[0]) / len, dn = (b[1] - a[1]) / len, ix = -dn, inn = dx;
    const pieces = Math.max(1, Math.round(len));
    let run = null;
    const flush = () => {
      if (!run) return;
      const mid = (run[0] + run[1]) / 2;
      stone.add(new THREE.BoxGeometry(run[1] - run[0], 0.55, 1.0), TM(a[0] + dx * mid + ix * 0.5, yTop + 0.275, a[1] + dn * mid + inn * 0.5, Math.atan2(dn, dx)), null, SW);
      run = null;
    };
    for (let k = 0; k < pieces; k++) {
      const s0 = (k / pieces) * len, s1 = ((k + 1) / pieces) * len, m = (s0 + s1) / 2;
      const x = a[0] + dx * m + ix * 0.5, n = a[1] + dn * m + inn * 0.5;
      const ok = !inRampZone(x, n, 0.3) && Math.abs(castilloHeight(x, n, false) - yTop) < 0.1;
      if (ok) run = run ? [run[0], s1] : [s0, s1]; else flush();
    }
    flush();
  }
  for (const m of parapetPieces(t).merlons) stone.add(new THREE.BoxGeometry(m.len, 1.0, 0.95), TM(m.x, yTop + 1.05, m.n, m.ang), null, SW);
}
for (const t of CASTILLO_TIERS) tier(t);

// ---------- Ladera ----------
{
  const { site } = CASTILLO_RINGS;
  cap(site, 0.03, grass, 1 / 6);
  const inner = offsetRing(T1_BASE, -2.5), S = 2;
  for (let n = -164; n < 164; n += S) {
    for (let x = -108; x < 108; x += S) {
      const cx = x + S / 2, cn = n + S / 2;
      if (!inRing(cx, cn, site) || inRing(cx, cn, inner)) continue;
      const h = [[x, n], [x + S, n], [x + S, n + S], [x, n + S]].map(([px, pn]) => [px, pn, castilloHill(px, pn)]);
      if (h.every((q) => q[2] < 0.002)) continue;
      const P = h.map(([px, pn, ph]) => V(px, ph + 0.03, pn)), U = h.map(([px, pn]) => [px / 6, pn / 6]);
      grass.quad(P[0], P[1], P[2], P[3], U[0], U[1], U[2], U[3], UP);
    }
  }
}

// ---------- Rampas ----------
for (const r of CASTILLO_RAMPS) {
  const dx = r.b[0] - r.a[0], dn = r.b[1] - r.a[1], len = Math.hypot(dx, dn), sx = (-dn / len) * (r.w / 2), sn = (dx / len) * (r.w / 2);
  const low = r.access ? -0.6 : r.a[2] - 0.4;
  const A = [[r.a[0] - sx, r.a[1] - sn], [r.a[0] + sx, r.a[1] + sn]], B = [[r.b[0] - sx, r.b[1] - sn], [r.b[0] + sx, r.b[1] + sn]];
  // la pendiente acaba en M y de ahí a B va el descanso llano (las de acceso suben parejas hasta B)
  const f = r.access ? 1 : (len - RAMP_LANDING) / len;
  const M = A.map((p, k) => [p[0] + (B[k][0] - p[0]) * f, p[1] + (B[k][1] - p[1]) * f]);
  const top = r.b[2] + 0.02;
  floor.quad(V(A[0][0], r.a[2] + 0.02, A[0][1]), V(M[0][0], top, M[0][1]), V(M[1][0], top, M[1][1]), V(A[1][0], r.a[2] + 0.02, A[1][1]), [0, 0], [(len * f) / 4, 0], [(len * f) / 4, r.w / 4], [0, r.w / 4], UP);
  if (f < 1) floor.quad(V(M[0][0], top, M[0][1]), V(B[0][0], top, B[0][1]), V(B[1][0], top, B[1][1]), V(M[1][0], top, M[1][1]), [(len * f) / 4, 0], [len / 4, 0], [len / 4, r.w / 4], [(len * f) / 4, r.w / 4], UP);
  for (const [k, sgn] of [[0, -1], [1, 1]]) {              // muros de los costados
    const side = new THREE.Vector3(sgn * sx, 0, -sgn * sn);
    stone.quad(V(A[k][0], low, A[k][1]), V(M[k][0], low, M[k][1]), V(M[k][0], top, M[k][1]), V(A[k][0], r.a[2] + 0.02, A[k][1]),
      [0, low * SW], [len * f * SW, low * SW], [len * f * SW, r.b[2] * SW], [0, r.a[2] * SW], side);
    if (f < 1) stone.quad(V(M[k][0], low, M[k][1]), V(B[k][0], low, B[k][1]), V(B[k][0], top, B[k][1]), V(M[k][0], top, M[k][1]),
      [len * f * SW, low * SW], [len * SW, low * SW], [len * SW, r.b[2] * SW], [len * f * SW, r.b[2] * SW], side);
  }
  stone.quad(V(B[0][0], low, B[0][1]), V(B[1][0], low, B[1][1]), V(B[1][0], r.b[2] + 0.02, B[1][1]), V(B[0][0], r.b[2] + 0.02, B[0][1]),   // testero
    [0, low * SW], [r.w * SW, low * SW], [r.w * SW, r.b[2] * SW], [0, r.b[2] * SW], new THREE.Vector3(dx, 0, -dn));
  if (r.access) {                                           // descansos redondos de los giros
    for (const [px, pn, ph] of [r.a, r.b]) {
      const c = new THREE.CylinderGeometry(r.w / 2, r.w / 2, ph + 0.6, 20, 1, true);
      stone.add(c, TM(px, (ph - 0.6) / 2 + 0.02, pn), null, SW);
      const top = new THREE.CircleGeometry(r.w / 2, 20); top.rotateX(-Math.PI / 2);
      floor.add(top, TM(px, ph + 0.025, pn));
    }
  }
}

// ---------- Objetos (los mismos con que se choca) ----------
function garita(x, n, h) {
  const m = (dy) => TM(x, h + dy, n);
  stone.add(new THREE.CylinderGeometry(1.15, 0.25, 2.0, 12), m(-0.6), null, SW);       // ménsula
  stone.add(new THREE.CylinderGeometry(1.25, 1.15, 0.25, 12), m(0.5), null, SW);
  stone.add(new THREE.CylinderGeometry(1.05, 1.05, 2.3, 12, 1, true), m(1.75), null, SW);
  stone.add(new THREE.CylinderGeometry(1.2, 1.2, 0.18, 12), m(2.95), null, SW);
  stone.add(new THREE.SphereGeometry(1.08, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m(3.0), null, SW);
  stone.add(new THREE.SphereGeometry(0.2, 8, 6), m(4.2), null, SW);
  for (let k = 0; k < 4; k++) {                           // saeteras
    const a = (k / 4) * Math.PI * 2 + 0.4;
    paint.add(new THREE.BoxGeometry(0.22, 0.75, 0.1), TM(x + Math.cos(a) * 1.04, h + 1.95, n + Math.sin(a) * 1.04, a + Math.PI / 2), hex(0x1c1a17));
  }
}
function cannon(x, n, h, ang) {
  const iron = hex(0x24211f), wood = hex(0x5b3421);
  const base = TM(x, h, n, ang - Math.PI / 2);            // el tubo (a lo largo de −Z local) apunta hacia `ang`
  const at = (m) => base.clone().multiply(m);
  const pts = [[0.0, -0.3], [0.07, -0.26], [0.06, -0.16], [0.2, -0.04], [0.23, 0], [0.21, 0.08], [0.2, 0.9], [0.185, 1.5], [0.15, 2.5], [0.14, 2.62], [0.17, 2.8], [0.16, 2.86], [0.08, 2.86], [0.08, 2.5]].map(([r, z]) => new THREE.Vector2(r, z));
  const tube = new THREE.LatheGeometry(pts, 12); tube.rotateX(-Math.PI / 2);
  paint.add(tube, at(new THREE.Matrix4().makeTranslation(0, 0.8, 1.2).multiply(new THREE.Matrix4().makeRotationX(0.05))), iron);
  for (const s of [-1, 1]) {
    paint.add(new THREE.BoxGeometry(0.13, 0.42, 1.9), at(new THREE.Matrix4().makeTranslation(s * 0.3, 0.5, 0.5)), wood);
    paint.add(new THREE.BoxGeometry(0.13, 0.2, 0.6), at(new THREE.Matrix4().makeTranslation(s * 0.3, 0.76, -0.05)), wood);
    for (const z of [-0.15, 1.15]) {
      const w = new THREE.CylinderGeometry(0.2, 0.2, 0.13, 12); w.rotateZ(Math.PI / 2);
      paint.add(w, at(new THREE.Matrix4().makeTranslation(s * 0.52, 0.2, z)), hex(0x3d2416));
    }
  }
  for (const z of [-0.15, 1.15]) paint.add(new THREE.BoxGeometry(1.1, 0.14, 0.16), at(new THREE.Matrix4().makeTranslation(0, 0.22, z)), wood);
}
function palm(p) {
  const trunk = new THREE.CylinderGeometry(0.16, 0.26, p.alto, 7); trunk.translate(0, p.alto / 2, 0); trunk.rotateZ(p.lean);
  paint.add(trunk, TM(p.x, p.h, p.n), hex(0x8b775d));
  const top = new THREE.Vector3(-Math.sin(p.lean) * p.alto, p.alto, 0);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + p.giro, L = 3 + ((k * 37) % 10) * 0.12, col = hex([0x3f7d34, 0x4b8b3b, 0x356b30][k % 3]);
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.55);
    const o = V(p.x, p.h, p.n).add(top), m = o.clone().addScaledVector(dir, L * 0.55).setY(o.y + 0.7), e = o.clone().addScaledVector(dir, L).setY(o.y - 1.1);
    for (const hint of [UP, UP.clone().negate()]) {
      paint.quad(o.clone().sub(side.clone().multiplyScalar(0.3)), o.clone().add(side.clone().multiplyScalar(0.3)), m.clone().add(side), m.clone().sub(side), [0, 0], [0, 0], [0, 0], [0, 0], hint, col);
      paint.tri(m.clone().sub(side), m.clone().add(side), e, [0, 0], [0, 0], [0, 0], hint, col);
    }
  }
}
const WOOD = [0x8a6a44, 0x7a5a38, 0x94744c];
for (const p of castilloProps()) {
  if (p.kind === 'garita') garita(p.x, p.n, p.h);
  else if (p.kind === 'canon') cannon(p.x, p.n, p.h, p.ang);
  else if (p.kind === 'palma') palm(p);
  else if (p.kind === 'muro') {
    stone.add(new THREE.BoxGeometry(p.alongN ? 0.9 : 3.4, 1.15, p.alongN ? 3.4 : 0.9), TM(p.x, p.h + 0.575, p.n), null, SW);
  } else if (p.kind === 'cajas') {
    const box = (cx, cy, cn, w, h, d, col) => {
      paint.add(new THREE.BoxGeometry(w, h, d), TM(p.x + cx, p.h + cy, p.n + cn), hex(col));
      for (const sx of [-1, 1]) for (const sn of [-1, 1]) paint.add(new THREE.BoxGeometry(0.09, h + 0.02, 0.09), TM(p.x + cx + sx * (w / 2), p.h + cy, p.n + cn + sn * (d / 2)), hex(0x4f3a22));   // esquineros
    };
    box(-0.55, 0.6, 0, 1.2, 1.2, 1.2, WOOD[0]);
    box(0.6, 0.5, 0, 1.0, 1.0, 1.0, WOOD[1]);
    box(0.6, 1.45, 0, 0.9, 0.9, 0.9, WOOD[2]);
  } else if (p.kind === 'barriles') {
    for (const [bx, bn] of [[-0.48, -0.28], [0.48, -0.28], [0, 0.52]]) {
      const pts = [[0.36, 0], [0.44, 0.3], [0.46, 0.52], [0.44, 0.75], [0.36, 1.05], [0.0, 1.05]].map(([r, y]) => new THREE.Vector2(r, y));
      paint.add(new THREE.LatheGeometry(pts, 12), TM(p.x + bx, p.h, p.n + bn), hex(0x6b4a2c));
      for (const y of [0.22, 0.83]) paint.add(new THREE.CylinderGeometry(0.455, 0.455, 0.06, 12, 1, true), TM(p.x + bx, p.h + y, p.n + bn), hex(0x2c2a28));
    }
  } else if (p.kind === 'casa') {
    stone.add(new THREE.BoxGeometry(p.w, p.alto, p.d), TM(p.x, p.h + p.alto / 2, p.n), null, SW);
    const roof = new THREE.CylinderGeometry(0.01, 4.4, 1.9, 4, 1); roof.rotateY(Math.PI / 4); roof.scale(p.w / 6.1, 1, p.d / 6.1);
    paint.add(roof, TM(p.x, p.h + p.alto + 0.95, p.n), hex(0xa2512f));
    for (const dx of [-3, 0, 3]) for (const s of [-1, 1]) paint.add(new THREE.BoxGeometry(1.1, 2.1, 0.1), TM(p.x + dx, p.h + 1.1, p.n + s * (p.d / 2 + 0.02)), hex(0x2a2018));
  } else if (p.kind === 'asta') {
    paint.add(new THREE.CylinderGeometry(0.09, 0.14, 15, 10), TM(p.x, p.h + 7.5, p.n), hex(0xe9e6df));
    paint.add(new THREE.SphereGeometry(0.2, 10, 8), TM(p.x, p.h + 15.1, p.n), hex(0xd8b23a));
    // bandera de Colombia: mitad amarilla, cuarto azul, cuarto rojo
    const W = 6.4, Hh = 4.2, N = 10;
    for (const [y0, y1, col] of [[0.5, 1, 0xfcd116], [0.25, 0.5, 0x003893], [0, 0.25, 0xce1126]]) {
      for (let i = 0; i < N; i++) {
        const q = (k, yy) => { const t = k / N; return V(p.x + 0.1 + t * W, p.h + 10.6 + yy * Hh - t * 0.35, p.n + Math.sin(t * 7) * 0.45 * t); };
        const a = q(i, y0), b = q(i + 1, y0), c = q(i + 1, y1), d = q(i, y1);
        for (const hint of [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)]) paint.quad(a, b, c, d, [0, 0], [0, 0], [0, 0], [0, 0], hint, hex(col));
      }
    }
  } else if (p.kind === 'monumento') {
    const bronze = hex(0x3d4a3c), B = 7.6 - 3.1, x = p.x, n = p.n;
    stone.add(new THREE.BoxGeometry(5.2, 0.65, 5.2), TM(x, 0.325, n), null, SW);
    stone.add(new THREE.BoxGeometry(3.2, 3.7, 3.2), TM(x, 2.5, n), null, SW);
    stone.add(new THREE.BoxGeometry(3.7, 0.3, 3.7), TM(x, 4.35, n), null, SW);
    paint.add(new THREE.CylinderGeometry(0.16, 0.19, 1.25, 10), TM(x - 0.22, B + 0.62, n), bronze);
    paint.add(new THREE.CylinderGeometry(0.07, 0.09, 1.2, 8), TM(x + 0.22, B + 0.6, n), bronze);          // pata de palo
    paint.add(new THREE.CylinderGeometry(0.36, 0.48, 1.25, 12), TM(x, B + 1.8, n), bronze);
    paint.add(new THREE.CylinderGeometry(0.2, 0.36, 0.3, 12), TM(x, B + 2.55, n), bronze);
    paint.add(new THREE.SphereGeometry(0.21, 12, 10), TM(x, B + 2.9, n), bronze);
    paint.add(new THREE.CylinderGeometry(0.34, 0.36, 0.06, 3), TM(x, B + 3.08, n, 0.5), bronze);         // tricornio
    const arm = new THREE.CylinderGeometry(0.09, 0.11, 0.95, 8); arm.translate(0, 0.47, 0); arm.rotateZ(-0.7);
    paint.add(arm, TM(x - 0.38, B + 2.3, n), bronze);
    const sword = new THREE.BoxGeometry(0.035, 1.25, 0.07); sword.translate(0, 0.62, 0); sword.rotateZ(-0.35);
    paint.add(sword, TM(x - 1.0, B + 3.0, n), hex(0x59695a));
  }
}

// ---------- Entorno: calles, muelle y edificios de fuera del área de juego ----------
{
  const G = CASTILLO_GROUND_HALF, { site } = CASTILLO_RINGS;
  const outer = [[-G, -G], [G, -G], [G, G], [-G, G]];
  const hole = site.slice().reverse();
  const all = [outer, hole].flat();
  for (const f of tri2d(outer, [hole])) {
    const [a, b, c] = f.map((i) => all[i]);
    paint.tri(V(a[0], 0, a[1]), V(b[0], 0, b[1]), V(c[0], 0, c[1]), [0, 0], [0, 0], [0, 0], UP, hex(0x8f897b));
  }
  wallBand(outer, 0, outer, -6);                           // muelle: el suelo cae al mar
  const inPlay = (p, pad = 0) => Math.abs(p[0]) < CASTILLO_HALF.x + pad && Math.abs(p[1]) < CASTILLO_HALF.z + pad;
  const WIDTH = { trunk: 11, primary: 10, secondary: 9, tertiary: 8, residential: 6.5, service: 4, footway: 2, steps: 2, pedestrian: 4, unclassified: 6 };
  for (const w of osm) {
    const t = w.tags;
    const cen = w.pts.reduce((s, p) => [s[0] + p[0] / w.pts.length, s[1] + p[1] / w.pts.length], [0, 0]);
    if (t.highway && !inRing(cen[0], cen[1], site) && t.tunnel !== 'yes') {
      const wd = (WIDTH[t.highway] || 5) / 2, col = hex(/footway|steps|pedestrian/.test(t.highway) ? 0xcfc9bb : 0x55565a);
      for (let i = 0; i < w.pts.length - 1; i++) {
        const a = w.pts[i], b = w.pts[i + 1];
        if (Math.max(Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1])) > G - 1 || inRing(a[0], a[1], site) || inRing(b[0], b[1], site)) continue;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / len) * wd, nn = ((b[0] - a[0]) / len) * wd;
        const ex = ((b[0] - a[0]) / len) * wd * 0.5, en = ((b[1] - a[1]) / len) * wd * 0.5;
        paint.quad(V(a[0] - nx - ex, 0.06, a[1] - nn - en), V(b[0] - nx + ex, 0.06, b[1] - nn + en), V(b[0] + nx + ex, 0.06, b[1] + nn + en), V(a[0] + nx - ex, 0.06, a[1] + nn - en), [0, 0], [0, 0], [0, 0], [0, 0], UP, col);
      }
    } else if (t.building && !t.historic && w.pts.length > 3) {
      // solo fuera del área de juego: dentro no chocarían
      if (w.pts.some((p) => inPlay(p, 3) || Math.max(Math.abs(p[0]), Math.abs(p[1])) > G - 1)) continue;
      const ring = ccw(w.pts);
      const h = (Number(t['building:levels']) || 1 + Math.floor(R() * 3)) * 3.2 + 0.5;
      const col = [0xeee6d6, 0xe7d3b1, 0xd9dfe2, 0xf1ece4, 0xe2c7a8][Math.floor(R() * 5)];
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        paint.quad(V(a[0], 0, a[1]), V(b[0], 0, b[1]), V(b[0], h, b[1]), V(a[0], h, a[1]), [0, 0], [0, 0], [0, 0], [0, 0], new THREE.Vector3(b[1] - a[1], 0, b[0] - a[0]), hex(col));
      }
      for (const f of tri2d(ring)) { const [a, b, c] = f.map((i) => ring[i]); paint.tri(V(a[0], h, a[1]), V(b[0], h, b[1]), V(c[0], h, c[1]), [0, 0], [0, 0], [0, 0], UP, hex(0xb4aea3)); }
    } else if ((t.leisure === 'garden' || t.landuse === 'grass' || t.leisure === 'park' || t.leisure === 'pitch') && w.pts.length > 3 && w.pts.every((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])) < G - 1)) {
      const ring = ccw(w.pts);
      for (const f of tri2d(ring)) { const [a, b, c] = f.map((i) => ring[i]); grass.tri(V(a[0], 0.05, a[1]), V(b[0], 0.05, b[1]), V(c[0], 0.05, c[1]), [a[0] / 6, a[1] / 6], [b[0] / 6, b[1] / 6], [c[0] / 6, c[1] / 6], UP); }
    }
  }
}

// ---------- Texturas ----------
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const sat = (v) => Math.max(0, Math.min(1, v));
async function wallTex() {
  const big = fbm(7, 6, 4), pore = fbm(19, 5, 32), streak = fbm(29, 5, 16), moss = fbm(43, 4, 4);
  const r = rng(77), cols = 5, rows = 8, tint = Array.from({ length: cols * rows }, () => r());
  return bakeTextures(1024, (u, v) => {
    const row = Math.floor(v * rows), uu = (u + (row % 2) * 0.5 / cols) % 1, col = Math.floor(uu * cols);
    const fu = uu * cols - col, fv = v * rows - row;
    const joint = sat(1 - Math.min(fu, 1 - fu, Math.min(fv, 1 - fv) * (cols / rows) * 1.6) / 0.03);
    const p = pore(u, v), holes = sat((p - 0.66) * 5);
    let c = mix([0.66, 0.62, 0.52], [0.9, 0.85, 0.72], big(u, v) * 0.55 + tint[row * cols + col] * 0.45);
    const drip = sat((streak(u, v * 0.08) - 0.5) * 3.2) * (0.35 + 0.65 * moss(u, v));      // chorreras oscuras de humedad
    c = mix(c, [0.3, 0.3, 0.26], drip * 0.55);
    c = mix(c, [0.36, 0.4, 0.27], sat((moss(u + 0.3, v + 0.1) - 0.6) * 4) * 0.4);
    c = mix(c, [0.3, 0.27, 0.22], holes * 0.6);
    c = mix(c, [0.36, 0.33, 0.28], joint * 0.7);
    return { color: c, height: 0.55 + (p - 0.5) * 0.4 - holes * 0.3 - joint * 0.4, rough: 0.95, metal: 0 };
  }, 3);
}
async function floorTex() {
  const big = fbm(57, 5, 4), fine = fbm(61, 5, 32);
  return bakeTextures(512, (u, v) => {
    const f = fine(u, v), b = big(u, v);
    const gx = Math.abs(((u * 6) % 1) - 0.5), gy = Math.abs(((v * 6 + Math.floor(u * 6) * 0.37) % 1) - 0.5);
    const joint = sat((Math.max(gx, gy) - 0.47) / 0.03);
    let c = mix([0.72, 0.67, 0.55], [0.9, 0.85, 0.72], b * 0.6 + f * 0.4);
    c = mix(c, [0.4, 0.42, 0.3], sat((b - 0.62) * 5) * 0.35);
    c = mix(c, [0.36, 0.33, 0.27], joint * 0.6);
    return { color: c, height: 0.5 + (f - 0.5) * 0.35 - joint * 0.35, rough: 0.96, metal: 0 };
  }, 2.5);
}
async function grassTex() {
  const big = fbm(87, 5, 4), fine = fbm(91, 5, 64);
  return bakeTextures(512, (u, v) => {
    const f = fine(u, v), b = big(u, v);
    let c = mix([0.25, 0.4, 0.16], [0.45, 0.56, 0.24], f * 0.6 + b * 0.4);
    c = mix(c, [0.58, 0.52, 0.34], sat((b - 0.62) * 4) * 0.55);                      // parches secos
    return { color: c, height: f, rough: 1, metal: 0 };
  }, 2);
}
const [tw, tf, tg] = await Promise.all([wallTex(), floorTex(), grassTex()]);
const parts = [
  { name: 'murallas', geometry: stone.geometry(), material: { name: 'castillo_piedra', textures: tw } },
  { name: 'pisos', geometry: floor.geometry(), material: { name: 'castillo_piso', textures: tf } },
  { name: 'cesped', geometry: grass.geometry(), material: { name: 'castillo_cesped', textures: tg } },
  { name: 'detalles', geometry: paint.geometry(), material: { name: 'castillo_color', roughness: 0.85 } }
];
const tris = parts.reduce((s, p) => s + p.geometry.attributes.position.count / 3, 0);
fs.mkdirSync(new URL('.', new URL(`file:///${process.cwd().replace(/\\/g, '/')}/${out}`)), { recursive: true });
await writeGlb(out, parts, { compress: true, group: 'castillo', extras: 'Modelo propio hecho por código. Planta: © colaboradores de OpenStreetMap (ODbL).' });
console.log(`${out}: ${Math.round(tris)} triángulos, ${(fs.statSync(out).size / 1e6).toFixed(1)} MB (origen a ${Y0} m sobre la calle)`);
