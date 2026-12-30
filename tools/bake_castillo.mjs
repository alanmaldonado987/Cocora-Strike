// Dibujo del escenario «Castillo San Felipe» (npm run castillo): arma el modelo con las mismas medidas con que se choca
// (shared/map/scenarios/castillo.js) y lo escribe en client/assets/models/scenarios/castillo_san_felipe/.
// Las calles y los edificios de alrededor (solo decorado) salen de tools/colombia/castillo_osm.json.
// Modelo propio hecho por código; planta © colaboradores de OpenStreetMap (ODbL).
// Ejes: +X este, −Z norte, +Y arriba, con y = 0 en la calle. Sale partido en trozos de CASTILLO_CHUNK m (un nodo por
// trozo), cada uno una pieza del escenario.
import fs from 'node:fs';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bakeTextures, fbm, rng, writeGlb } from './colombia/glb.mjs';
import {
  BATTER, CASTILLO_GROUND_HALF, CASTILLO_HALF, CASTILLO_RAMPS, RAMP_LANDING, CASTILLO_TIERS, T1_BASE,
  CASTILLO_CHUNK, castilloHeight, castilloHill, castilloProps, inRampZone, inRing, offsetRing, parapetMargins, parapetPieces
} from '../shared/map/scenarios/castillo.js';
import { CASTILLO_RINGS } from '../shared/map/scenarios/castillo.data.js';

const out = process.argv[2] || 'client/assets/models/scenarios/castillo_san_felipe/castillo_san_felipe.glb';
const osm = JSON.parse(fs.readFileSync(new URL('./colombia/castillo_osm.json', import.meta.url), 'utf8'));
for (const w of osm) w.pts = w.pts.map(([x, n]) => [x + 22, n - 54]);        // al marco centrado de castillo.data.js
const R = rng(1657);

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
    for (let i = 0; i < p.count; i += 3) {
      // Con uvScale la textura se proyecta según hacia dónde mira cada cara (en metros): una sola proyección dejaba
      // las tapas de las cajas estiradas
      let axis = 0;
      if (uvScale) {
        const a = new THREE.Vector3().fromBufferAttribute(p, i), n = new THREE.Vector3().fromBufferAttribute(p, i + 1).sub(a).cross(new THREE.Vector3().fromBufferAttribute(p, i + 2).sub(a));
        axis = Math.abs(n.y) >= Math.abs(n.x) && Math.abs(n.y) >= Math.abs(n.z) ? 1 : Math.abs(n.x) >= Math.abs(n.z) ? 0 : 2;
      }
      for (let k = i; k < i + 3; k++) {
        const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
        this.p.push(x, y, z);
        if (uvScale) this.uv.push((axis === 0 ? z : x) * uvScale, (axis === 1 ? z : y) * uvScale); else this.uv.push(uv ? uv.getX(k) : 0, uv ? uv.getY(k) : 0);
        if (this.c) this.c.push(col[0], col[1], col[2]);
      }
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
const stone = new Mesh(), floor = new Mesh(), grass = new Mesh(), paint = new Mesh(true), timber = new Mesh(), street = new Mesh();
const TW = 1 / 1.4;                                              // metros de madera por vuelta de textura
const V = (x, h, n) => new THREE.Vector3(x, h, -n);              // (este, alto sobre la calle, norte)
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
function wallBand(top, yTop, base, yBase, mesh = stone, up = 0.3) {
  let u = 0;
  const n = top.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const len = Math.hypot(top[j][0] - top[i][0], top[j][1] - top[i][1]);
    // up: hacia dónde mira la cara además de hacia afuera (una moldura que vuela mira hacia abajo)
    const edge = Math.hypot(top[j][1] - top[i][1], top[j][0] - top[i][0]) || 1;
    const outward = new THREE.Vector3((top[j][1] - top[i][1]) / edge, up, (top[j][0] - top[i][0]) / edge);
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
  wallBand(ring, yTop - 0.42, offsetRing(ring, (yTop - yBase) * BATTER), yBase);
  const cord = offsetRing(ring, 0.07);
  // Cordón: sale 7 cm con un chaflán empinado por debajo. Con 18 cm y la cara de abajo casi plana, esa cara solo
  // recibía la luz del suelo y se veía como una raya negra a lo largo de toda la muralla
  wallBand(cord, yTop - 0.3, ring, yTop - 0.42, stone, -0.6); wallBand(cord, yTop - 0.08, cord, yTop - 0.3, stone, 0); wallBand(ring, yTop, cord, yTop - 0.08, stone, 1);
  cap(ring, yTop);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dx = (b[0] - a[0]) / len, dn = (b[1] - a[1]) / len, ix = -dn, inn = dx;
    const pieces = Math.max(1, Math.round(len));
    let run = null;
    const [m0, m1] = parapetMargins(ring, i);
    const flush = () => {
      if (!run || run[1] - run[0] < 1.2) { run = null; return; }
      const mid = (run[0] + run[1]) / 2;
      stone.add(new THREE.BoxGeometry(run[1] - run[0], 0.55, 1.0), TM(a[0] + dx * mid + ix * 0.5, yTop + 0.275, a[1] + dn * mid + inn * 0.5, Math.atan2(dn, dx)), null, SW);
      run = null;
    };
    for (let k = 0; k < pieces; k++) {
      const s0 = (k / pieces) * len, s1 = ((k + 1) / pieces) * len, m = (s0 + s1) / 2;
      const x = a[0] + dx * m + ix * 0.5, n = a[1] + dn * m + inn * 0.5;
      const ok = m > m0 && m < len - m1 && !inRampZone(x, n, 0.3) && Math.abs(castilloHeight(x, n, false) - yTop) < 0.1;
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
      const h = [[x, n], [x + S, n], [x + S, n + S], [x, n + S]].map(([px, pn]) => [px, pn, castilloHill(px, pn)]);
      // la celda entra si alguna esquina queda fuera del pie de la muralla: con el centro quedaban huecos en escalera
      if (!inRing(cx, cn, site) || h.every(([px, pn]) => inRing(px, pn, inner))) continue;
      if (h.every((q) => q[2] < 0.002)) continue;
      const P = h.map(([px, pn, ph]) => V(px, ph + 0.03, pn)), U = h.map(([px, pn]) => [px / 6, pn / 6]);
      grass.quad(P[0], P[1], P[2], P[3], U[0], U[1], U[2], U[3], UP);
    }
  }
}

// ---------- Rampas ----------
/** Lo que sobresale el piso de una rampa del piso que tapa (m): con menos de 4 cm parpadea visto de lejos. */
const LIFT = 0.045;
for (const r of CASTILLO_RAMPS) {
  const dx = r.b[0] - r.a[0], dn = r.b[1] - r.a[1], len = Math.hypot(dx, dn), sx = (-dn / len) * (r.w / 2), sn = (dx / len) * (r.w / 2);
  const low = r.access ? -0.6 : r.a[2] - 0.4;
  const A = [[r.a[0] - sx, r.a[1] - sn], [r.a[0] + sx, r.a[1] + sn]], B = [[r.b[0] - sx, r.b[1] - sn], [r.b[0] + sx, r.b[1] + sn]];
  // la pendiente acaba en M y de ahí a B va el descanso llano (las de acceso suben parejas hasta B)
  const f = r.access ? 1 : (len - RAMP_LANDING) / len;
  const M = A.map((p, k) => [p[0] + (B[k][0] - p[0]) * f, p[1] + (B[k][1] - p[1]) * f]);
  const top = r.b[2] + LIFT;
  floor.quad(V(A[0][0], r.a[2] + LIFT, A[0][1]), V(M[0][0], top, M[0][1]), V(M[1][0], top, M[1][1]), V(A[1][0], r.a[2] + LIFT, A[1][1]), [0, 0], [(len * f) / 4, 0], [(len * f) / 4, r.w / 4], [0, r.w / 4], UP);
  if (f < 1) floor.quad(V(M[0][0], top, M[0][1]), V(B[0][0], top, B[0][1]), V(B[1][0], top, B[1][1]), V(M[1][0], top, M[1][1]), [(len * f) / 4, 0], [len / 4, 0], [len / 4, r.w / 4], [(len * f) / 4, r.w / 4], UP);
  for (const [k, sgn] of [[0, -1], [1, 1]]) {              // muros de los costados
    const side = new THREE.Vector3(sgn * sx, 0, -sgn * sn);
    stone.quad(V(A[k][0], low, A[k][1]), V(M[k][0], low, M[k][1]), V(M[k][0], top, M[k][1]), V(A[k][0], r.a[2] + LIFT, A[k][1]),
      [0, low * SW], [len * f * SW, low * SW], [len * f * SW, r.b[2] * SW], [0, r.a[2] * SW], side);
    if (f < 1) stone.quad(V(M[k][0], low, M[k][1]), V(B[k][0], low, B[k][1]), V(B[k][0], top, B[k][1]), V(M[k][0], top, M[k][1]),
      [len * f * SW, low * SW], [len * SW, low * SW], [len * SW, r.b[2] * SW], [len * f * SW, r.b[2] * SW], side);
  }
  stone.quad(V(B[0][0], low, B[0][1]), V(B[1][0], low, B[1][1]), V(B[1][0], r.b[2] + LIFT, B[1][1]), V(B[0][0], r.b[2] + LIFT, B[0][1]),   // testero
    [0, low * SW], [r.w * SW, low * SW], [r.w * SW, r.b[2] * SW], [0, r.b[2] * SW], new THREE.Vector3(dx, 0, -dn));
  if (r.access) {                                           // descansos redondos de los giros
    for (const [px, pn, ph] of [r.a, r.b]) {
      const c = new THREE.CylinderGeometry(r.w / 2, r.w / 2, ph + 0.6, 20, 1, true);
      stone.add(c, TM(px, (ph - 0.6) / 2 + LIFT, pn), null, SW);
      const top = new THREE.CircleGeometry(r.w / 2, 20); top.rotateX(-Math.PI / 2);
      floor.add(top, TM(px, ph + LIFT + 0.01, pn));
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
  const iron = hex(0x24211f);
  const base = TM(x, h, n, ang - Math.PI / 2);            // el tubo (a lo largo de −Z local) apunta hacia `ang`
  const at = (m) => base.clone().multiply(m);
  const pts = [[0.0, -0.3], [0.07, -0.26], [0.06, -0.16], [0.2, -0.04], [0.23, 0], [0.21, 0.08], [0.2, 0.9], [0.185, 1.5], [0.15, 2.5], [0.14, 2.62], [0.17, 2.8], [0.16, 2.86], [0.08, 2.86], [0.08, 2.5]].map(([r, z]) => new THREE.Vector2(r, z));
  const tube = new THREE.LatheGeometry(pts, 12); tube.rotateX(-Math.PI / 2);
  paint.add(tube, at(new THREE.Matrix4().makeTranslation(0, 0.8, 1.2).multiply(new THREE.Matrix4().makeRotationX(0.05))), iron);
  for (const s of [-1, 1]) {
    timber.add(new THREE.BoxGeometry(0.13, 0.42, 1.9), at(new THREE.Matrix4().makeTranslation(s * 0.3, 0.5, 0.5)), null, TW);
    timber.add(new THREE.BoxGeometry(0.13, 0.2, 0.6), at(new THREE.Matrix4().makeTranslation(s * 0.3, 0.76, -0.05)), null, TW);
    for (const z of [-0.15, 1.15]) {
      const w = new THREE.CylinderGeometry(0.2, 0.2, 0.13, 12); w.rotateZ(Math.PI / 2);
      timber.add(w, at(new THREE.Matrix4().makeTranslation(s * 0.52, 0.2, z)), null, TW);
    }
  }
  for (const z of [-0.15, 1.15]) timber.add(new THREE.BoxGeometry(1.1, 0.14, 0.16), at(new THREE.Matrix4().makeTranslation(0, 0.22, z)), null, TW);
}
const WOOD = [0x8a6a44, 0x7a5a38, 0x94744c];
for (const p of castilloProps()) {
  if (p.kind === 'garita') garita(p.x, p.n, p.h);
  else if (p.kind === 'canon') cannon(p.x, p.n, p.h, p.ang);
  else if (p.kind === 'muro') {
    stone.add(new THREE.BoxGeometry(p.alongN ? 0.9 : 3.4, 1.15, p.alongN ? 3.4 : 0.9), TM(p.x, p.h + 0.575, p.n), null, SW);
  } else if (p.kind === 'cajas') {
    const box = (cx, cy, cn, w, h, d, col) => {
      timber.add(new THREE.BoxGeometry(w, h, d), TM(p.x + cx, p.h + cy, p.n + cn), null, TW * (0.9 + (col % 3) * 0.08));
      for (const sx of [-1, 1]) for (const sn of [-1, 1]) paint.add(new THREE.BoxGeometry(0.09, h + 0.02, 0.09), TM(p.x + cx + sx * (w / 2), p.h + cy, p.n + cn + sn * (d / 2)), hex(0x4f3a22));   // esquineros
    };
    box(-0.55, 0.6, 0, 1.2, 1.2, 1.2, WOOD[0]);
    box(0.6, 0.5, 0, 1.0, 1.0, 1.0, WOOD[1]);
    box(0.6, 1.45, 0, 0.9, 0.9, 0.9, WOOD[2]);
  } else if (p.kind === 'barriles') {
    for (const [bx, bn] of [[-0.48, -0.28], [0.48, -0.28], [0, 0.52]]) {
      const pts = [[0.36, 0], [0.44, 0.3], [0.46, 0.52], [0.44, 0.75], [0.36, 1.05], [0.0, 1.05]].map(([r, y]) => new THREE.Vector2(r, y));
      timber.add(new THREE.LatheGeometry(pts, 12), TM(p.x + bx, p.h, p.n + bn), null);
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
    street.tri(V(a[0], 0, a[1]), V(b[0], 0, b[1]), V(c[0], 0, c[1]), [a[0] / 7, a[1] / 7], [b[0] / 7, b[1] / 7], [c[0] / 7, c[1] / 7], UP);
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
      for (const f of tri2d(ring)) { const [a, b, c] = f.map((i) => ring[i]); grass.tri(V(a[0], 0.07, a[1]), V(b[0], 0.07, b[1]), V(c[0], 0.07, c[1]), [a[0] / 6, a[1] / 6], [b[0] / 6, b[1] / 6], [c[0] / 6, c[1] / 6], UP); }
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
    let c = mix([0.74, 0.69, 0.58], [0.96, 0.91, 0.78], big(u, v) * 0.55 + tint[row * cols + col] * 0.45);
    const drip = sat((streak(u, v * 0.08) - 0.5) * 3.2) * (0.35 + 0.65 * moss(u, v));      // chorreras oscuras de humedad
    c = mix(c, [0.3, 0.3, 0.26], drip * 0.55);
    c = mix(c, [0.42, 0.44, 0.32], sat((moss(u + 0.3, v + 0.1) - 0.64) * 4) * 0.3);
    c = mix(c, [0.3, 0.27, 0.22], holes * 0.6);
    c = mix(c, [0.36, 0.33, 0.28], joint * 0.7);
    return { color: c, height: 0.88 + (p - 0.5) * 0.22 - holes * 0.3 - joint * 0.7, rough: 0.95, metal: 0 };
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
    return { color: c, height: 0.88 + (f - 0.5) * 0.2 - joint * 0.65, rough: 0.96, metal: 0 };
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
async function woodTex() {
  const grain = fbm(151, 5, 4), fine = fbm(167, 4, 64), worn = fbm(181, 4, 4);
  return bakeTextures(512, (u, v) => {
    // tablas de 5 por vuelta, con veta a lo largo y juntas oscuras
    const plank = Math.floor(v * 5), fv = v * 5 - plank;
    const joint = sat(1 - Math.min(fv, 1 - fv) / 0.035);
    const rings = 0.5 + 0.5 * Math.sin((u * 3 + grain(u * 0.3 + plank * 0.37, v) * 5 + fine(u, v * 0.12) * 2) * Math.PI * 2);
    const f = fine(u * 0.15, v * 2);
    let c = mix([0.3, 0.19, 0.11], [0.52, 0.36, 0.21], rings * 0.5 + f * 0.5);
    c = mix(c, [0.5, 0.45, 0.38], sat((worn(u, v) - 0.56) * 3) * 0.45);            // gris de intemperie
    c = mix(c, [0.1, 0.07, 0.05], joint * 0.8);
    return { color: c, height: 0.4 + rings * 0.25 + f * 0.2 - joint * 0.45, rough: 0.86, metal: 0 };
  }, 2.6);
}
async function streetTex() {
  const big = fbm(203, 6, 4), fine = fbm(211, 5, 64), stain = fbm(223, 4, 4);
  return bakeTextures(512, (u, v) => {
    // losas de concreto de 3,5 m con junta, manchas y grano
    const gx = Math.abs(((u * 2) % 1) - 0.5), gy = Math.abs(((v * 2) % 1) - 0.5);
    const joint = sat((Math.max(gx, gy) - 0.485) / 0.015);
    const f = fine(u, v), b = big(u, v);
    let c = mix([0.47, 0.45, 0.41], [0.6, 0.58, 0.53], b * 0.55 + f * 0.45);
    c = mix(c, [0.33, 0.32, 0.3], sat((stain(u, v) - 0.58) * 4) * 0.5);
    c = mix(c, [0.25, 0.24, 0.22], joint * 0.7);
    return { color: c, height: 0.9 + (f - 0.5) * 0.18 - joint * 0.7, rough: 0.97, metal: 0 };
  }, 2);
}
const [tw, tf, tg, tm, ts] = await Promise.all([wallTex(), floorTex(), grassTex(), woodTex(), streetTex()]);
// Los materiales «sinsombra» no dan sombra (scenarioPieces.js): el suelo solo la recibe
const layers = [
  ['murallas', stone, { name: 'castillo_piedra', textures: tw }],
  ['pisos', floor, { name: 'castillo_piso_sinsombra', textures: tf }],
  ['cesped', grass, { name: 'castillo_cesped_sinsombra', textures: tg }],
  ['calle', street, { name: 'castillo_calle_sinsombra', textures: ts }],
  ['madera', timber, { name: 'castillo_madera', textures: tm }],
  ['detalles', paint, { name: 'castillo_color', roughness: 0.85 }]
];
// Por trozos de CASTILLO_CHUNK m: cada uno es una pieza del escenario (castillo.js), con su geometría alrededor de su
// centro. Así el juego no dibuja los trozos que quedan fuera de la vista (ni fuera de cada pasada de sombra).
const parts = [];
let tris = 0;
for (const [name, mesh, material] of layers) {
  const g = mesh.geometry();
  const P = g.attributes.position, cells = new Map();
  for (let t = 0; t < P.count; t += 3) {
    const cx = (P.getX(t) + P.getX(t + 1) + P.getX(t + 2)) / 3, cz = (P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2)) / 3;
    const key = `${Math.floor(cx / CASTILLO_CHUNK)}_${Math.floor(cz / CASTILLO_CHUNK)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(t);
  }
  for (const [key, list] of cells) {
    const [i, j] = key.split('_').map(Number), ox = (i + 0.5) * CASTILLO_CHUNK, oz = (j + 0.5) * CASTILLO_CHUNK;
    let geo = new THREE.BufferGeometry();
    for (const attr of Object.keys(g.attributes)) {
      const src = g.attributes[attr], size = src.itemSize, arr = new src.array.constructor(list.length * 3 * size);
      list.forEach((t, k) => { for (let v = 0; v < 3; v++) for (let c = 0; c < size; c++) arr[(k * 3 + v) * size + c] = src.array[(t + v) * size + c] - (attr === 'position' ? [ox, 0, oz][c] : 0); });
      geo.setAttribute(attr, new THREE.BufferAttribute(arr, size, src.normalized));
    }
    geo = mergeVertices(geo, 1e-4);
    tris += list.length;
    parts.push({ name: `${name}_${key}`, group: `castillo_${key}`, geometry: geo, material });
  }
}
fs.mkdirSync(new URL('.', new URL(`file:///${process.cwd().replace(/\\/g, '/')}/${out}`)), { recursive: true });
await writeGlb(out, parts, { compress: true, extras: 'Modelo propio hecho por código. Planta: © colaboradores de OpenStreetMap (ODbL).' });
console.log(`${out}: ${Math.round(tris)} triángulos en ${new Set(parts.map((p) => p.group)).size} trozos y ${parts.length} mallas, ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
