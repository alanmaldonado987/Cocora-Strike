// client/js/world/puebloModels.js
// Objetos del Pueblo atómico hechos en código (shared/map/scenarios/puebloProps.js dice dónde van y con qué chocan) y la «sopa» de
// triángulos en la que se funden con las casas: una malla por textura y cuarto del mapa, con el tono en los vértices.

import * as THREE from 'three';
import { TILE } from './puebloTextures.js';

const _m = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _t = new THREE.Vector3();
const _s = new THREE.Vector3();
const _colors = new Map();

/** Color (lineal) de un tono '#rrggbb', guardado. */
export function tint(hex) {
  let c = _colors.get(hex);
  if (!c) _colors.set(hex, (c = new THREE.Color(hex)));
  return c;
}

/** Triángulos sueltos de una textura: posición, normal, uv en metros y color. */
export class Soup {
  constructor(tile) {
    this.tile = tile;
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
  }

  /**
   * Un triángulo en coordenadas del mundo. La textura se apoya en la cara: horizontal a lo largo y hacia arriba por la pendiente.
   * @param {THREE.Vector3} a @param {THREE.Vector3} b @param {THREE.Vector3} c @param {THREE.Color} color @param {number} [k] brillo
   * @param {THREE.Vector3 | null} [along] dirección que sigue la vertical de la textura (la veta de una viga)
   */
  tri(a, b, c, color, k = 1, along = null) {
    _n.subVectors(b, a).cross(_t.subVectors(c, a));
    const len = _n.length();
    if (len < 1e-9) return;
    _n.divideScalar(len);
    // _t: lo horizontal de la cara; _s: lo que sube
    if (along) {
      _s.copy(along).addScaledVector(_n, -along.dot(_n));
      if (_s.lengthSq() < 1e-6) _s.set(_n.y, _n.z, _n.x);
      _s.normalize();
      _t.crossVectors(_s, _n);
    } else if (Math.abs(_n.y) > 0.97) {
      _t.set(1, 0, 0);
      _s.set(0, 0, -1);
    } else {
      _t.crossVectors(_up, _n).normalize();
      _s.crossVectors(_n, _t);
    }
    for (const p of [a, b, c]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(_n.x, _n.y, _n.z);
      this.uv.push(p.dot(_t) / this.tile, p.dot(_s) / this.tile);
      this.col.push(color.r * k, color.g * k, color.b * k);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const CORNERS = [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]];
const FACES = [[4, 7, 6, 5], [3, 2, 6, 7], [1, 0, 4, 5], [2, 1, 5, 6], [0, 3, 7, 4], [0, 1, 2, 3]];

/** Dibuja piezas sencillas en las sopas, en el marco de un objeto (sitio y giro). */
export class Builder {
  /** @param {Record<string, Soup>} soups */
  constructor(soups) {
    this.soups = soups;
    this.frame = new THREE.Matrix4();
  }

  at(x, y, z, yaw = 0) {
    this.frame.makeRotationY(yaw).setPosition(x, y, z);
    return this;
  }

  quad(soup, p, color, k = 1, along = null) {
    const v = p.map(([x, y, z]) => new THREE.Vector3(x, y, z).applyMatrix4(this.frame));
    const d = along ? new THREE.Vector3(...along).transformDirection(this.frame) : null;
    const S = this.soups[soup];
    S.tri(v[0], v[1], v[2], color, k, d);
    if (v[3]) S.tri(v[0], v[2], v[3], color, k, d);
  }

  /**
   * Caja de base (x, y, z) centrada en XZ. top: [ancho, fondo] de arriba si es más angosta; shift: cuánto se corre lo de arriba en X.
   */
  box(soup, x, y, z, sx, sy, sz, hex, { top = null, shift = 0, along = null, bottom = false } = {}) {
    const color = tint(hex);
    const [tx, tz] = top ?? [sx, sz];
    const p = CORNERS.map(([cx, cy, cz]) => (cy < 0 ? [x + (cx * sx) / 2, y, z + (cz * sz) / 2] : [x + shift + (cx * tx) / 2, y + sy, z + (cz * tz) / 2]));
    FACES.forEach((f, i) => {
      if (i === 5 && !bottom) return; // la base casi nunca se ve
      this.quad(soup, f.map((j) => p[j]), color, 1, along);
    });
  }

  /** Viga de sección cuadrada entre dos puntos. */
  beam(soup, p0, p1, w, hex, h = w) {
    const a = new THREE.Vector3(...p0);
    const d = new THREE.Vector3(...p1).sub(a);
    const len = d.length();
    d.divideScalar(len);
    const side = new THREE.Vector3().crossVectors(Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : _up, d).normalize();
    const other = new THREE.Vector3().crossVectors(d, side);
    const at = (s, o, l) => a.clone().addScaledVector(side, (s * w) / 2).addScaledVector(other, (o * h) / 2).addScaledVector(d, l).toArray();
    const color = tint(hex);
    const dir = d.toArray();
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) {
      const [s0, o0] = ring[i];
      const [s1, o1] = ring[(i + 1) % 4];
      this.quad(soup, [at(s0, o0, 0), at(s1, o1, 0), at(s1, o1, len), at(s0, o0, len)], color, 1, dir);
    }
    this.quad(soup, ring.map(([s, o]) => at(s, o, len)), color, 1, [1, 0, 0]);
    this.quad(soup, [...ring].reverse().map(([s, o]) => at(s, o, 0)), color, 1, [1, 0, 0]);
  }

  /** Cilindro o cono truncado; axis 'y' (de pie), 'x' o 'z'. (x, y, z) es el centro de la base. */
  cyl(soup, x, y, z, r0, r1, h, hex, { axis = 'y', sides = 8, capHex = hex, turn = 0 } = {}) {
    const p = (r, k, l) => {
      const a = (k / sides) * Math.PI * 2 + turn;
      const u = Math.cos(a) * r;
      const v = Math.sin(a) * r;
      return axis === 'y' ? [x + u, y + l, z - v] : axis === 'z' ? [x + u, y + v, z + l] : [x + l, y + u, z + v];
    };
    const color = tint(hex);
    const cap = tint(capHex);
    for (let k = 0; k < sides; k++) {
      this.quad(soup, [p(r0, k, 0), p(r0, k + 1, 0), p(r1, k + 1, h), p(r1, k, h)], color);
      if (r1 > 0) this.quad(soup, [p(r1, k, h), p(r1, k + 1, h), p(0, 0, h)], cap);
      if (axis !== 'y') this.quad(soup, [p(r0, k + 1, 0), p(r0, k, 0), p(0, 0, 0)], cap);
    }
  }
}

const DARK = '#23262a';
const CHROME = '#aab0b3';
const WOODS = ['#a67c4e', '#97704a', '#b08a5a'];

function wheel(b, x, z, r, rim) {
  const s = Math.sign(z);
  b.cyl('paint', x, r, s > 0 ? z - 0.26 : z, r, r, 0.26, '#1d1d1f', { axis: 'z', sides: 12 });
  b.cyl('paint', x, r, z - 0.02, r * 0.55, r * 0.5, 0.04, rim, { axis: 'z', sides: 10 });
}

/** Un dibujo por objeto, con la base en y = 0. */
const MODELS = {
  picnic(b, v) {
    const w = WOODS[v % 3];
    for (let i = 0; i < 4; i++) b.box('wood', 0, 0.7, -0.33 + i * 0.22, 1.9, 0.06, 0.2, w, { along: [1, 0, 0], bottom: true });
    for (const s of [-1, 1]) {
      b.box('wood', 0, 0.42, s * 0.68, 1.9, 0.06, 0.26, w, { along: [1, 0, 0], bottom: true });
      b.beam('wood', [s * 0.65, 0, -0.62], [s * 0.65, 0.7, 0.2], 0.08, '#7c5a3a');
      b.beam('wood', [s * 0.65, 0, 0.62], [s * 0.65, 0.7, -0.2], 0.08, '#7c5a3a');
      b.beam('wood', [s * 0.65, 0.39, -0.75], [s * 0.65, 0.39, 0.75], 0.07, '#7c5a3a');
    }
    // Mantel y canasta
    b.box('paint', -0.25, 0.765, 0, 0.7, 0.012, 0.8, v % 2 ? '#b8433a' : '#4d7f8f');
    b.box('wood', 0.45, 0.765, 0.05, 0.42, 0.24, 0.28, '#b78d56', { top: [0.46, 0.32], along: [1, 0, 0] });
  },
  crates(b, v) {
    const crate = (x, y, s, hex) => {
      b.box('wood', x, y, 0, s - 0.06, s, s - 0.06, hex);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('wood', x + (sx * (s - 0.1)) / 2, y, (sz * (s - 0.1)) / 2, 0.1, s, 0.1, '#7f5f3c');
      for (const yy of [0, s - 0.1]) {
        for (const k of [-1, 1]) {
          b.box('wood', x, y + yy, (k * (s - 0.08)) / 2, s, 0.1, 0.08, '#8a6842', { along: [1, 0, 0] });
          b.box('wood', x + (k * (s - 0.08)) / 2, y + yy, 0, 0.08, 0.1, s, '#8a6842', { along: [0, 0, 1] });
        }
      }
    };
    crate(-0.55, 0, 1, WOODS[v % 3]);
    crate(0.45, 0, 0.8, '#7d8a5c');
    crate(0.45, 0.8, 0.8, WOODS[(v + 1) % 3]);
  },
  clothesline(b, v) {
    for (const s of [-1, 1]) {
      b.box('wood', s * 2.01, 0, 0, 0.12, 2.1, 0.12, '#8d6b47');
      b.beam('wood', [s * 2.01, 2, -0.5], [s * 2.01, 2, 0.5], 0.09, '#8d6b47');
    }
    for (const z of [-0.42, 0.42]) b.beam('paint', [-2, 2.03, z], [2, 2.03, z], 0.018, '#d9d4c6');
    const CLOTH = ['#e8e2d2', '#7fa9bd', '#d9b04f', '#c8604f', '#8fb58a', '#e6ddc8', '#6f86ad'];
    let x = -1.75;
    for (let i = 0; x < 1.6; i++) {
      const w = [0.8, 0.5, 0.65, 0.42][(i + v) % 4];
      const h = [1.05, 0.7, 0.85, 0.6][(i + v) % 4];
      const z = i % 2 ? 0.42 : -0.42;
      b.box('paint', x + w / 2, 2.02 - h, z, w, h, 0.02, CLOTH[(i + v * 2) % CLOTH.length], { bottom: true });
      x += w * (i % 2 ? 0.75 : 0.55);
    }
  },
  lamp(b) {
    const steel = '#5d6668';
    b.cyl('concrete', 0, 0, 0, 0.2, 0.18, 0.18, '#b7b0a2');
    b.cyl('paint', 0, 0.18, 0, 0.1, 0.06, 4.7, steel, { sides: 6 });
    b.beam('paint', [0, 4.8, 0], [0, 5.3, 0.45], 0.07, steel);
    b.beam('paint', [0, 5.3, 0.45], [0, 5.34, 1.25], 0.07, steel);
    // Pantalla de los 50: cono ancho con el bombillo debajo
    b.cyl('paint', 0, 5.12, 1.45, 0.42, 0.12, 0.26, '#3f6258', { sides: 10 });
    b.cyl('paint', 0, 5.03, 1.45, 0.16, 0.16, 0.1, '#fff1c4', { sides: 8 });
  },
  hydrant(b) {
    const red = '#b3261e';
    const brass = '#c9a13a';
    b.cyl('paint', 0, 0, 0, 0.19, 0.19, 0.07, red, { sides: 10 });
    b.cyl('paint', 0, 0.07, 0, 0.13, 0.12, 0.5, red, { sides: 10 });
    b.cyl('paint', 0, 0.57, 0, 0.17, 0.15, 0.06, brass, { sides: 10 });
    b.cyl('paint', 0, 0.63, 0, 0.13, 0.05, 0.15, red, { sides: 10 });
    b.cyl('paint', 0, 0.78, 0, 0.035, 0.035, 0.06, brass, { sides: 6 });
    b.cyl('paint', -0.2, 0.42, 0, 0.065, 0.065, 0.4, brass, { axis: 'x', sides: 8 });
    b.cyl('paint', 0, 0.36, 0.08, 0.08, 0.08, 0.13, brass, { axis: 'z', sides: 8 });
  },
  mailbox(b, v) {
    b.box('wood', 0, 0, 0, 0.1, 0.92, 0.1, '#8d6b47');
    const c = ['#c9ced0', '#4d6f8f', '#b9463a'][v % 3];
    b.box('paint', 0, 0.9, 0, 0.24, 0.14, 0.5, c, { bottom: true });
    b.cyl('paint', 0, 1.04, -0.25, 0.12, 0.12, 0.5, c, { axis: 'z', sides: 12 });
    b.box('paint', 0.135, 1, -0.08, 0.02, 0.24, 0.04, '#c8372d');
  },
  bus(b) {
    const y0 = 0.5;
    const yellow = '#e2a41c';
    const glass = '#2d3c46';
    b.box('paint', -0.8, y0, 0, 8.6, 1.3, 2.46, yellow, { bottom: true });
    b.box('paint', -0.8, y0 + 1.3, 0, 8.6, 0.85, 2.46, yellow, { top: [8.5, 2.3] });
    b.box('paint', -0.8, y0 + 2.15, 0, 8.5, 0.35, 2.3, '#e8b23a', { top: [8.1, 1.5] });
    // Trompa, parrilla y parachoques
    b.box('paint', 4.25, y0 + 0.05, 0, 1.5, 0.95, 1.9, yellow, { top: [1.35, 1.5], shift: -0.07, bottom: true });
    b.box('paint', 5, y0 + 0.2, 0, 0.06, 0.6, 1.1, DARK);
    b.box('paint', 5.06, y0 - 0.12, 0, 0.14, 0.26, 2.2, DARK, { bottom: true });
    b.box('paint', -5.14, y0 - 0.1, 0, 0.12, 0.26, 2.3, DARK, { bottom: true });
    for (const s of [-1, 1]) {
      // Guardabarros, farolas, franjas, ventanas y ruedas
      b.box('paint', 4.1, y0 + 0.02, s * 1.02, 1.5, 0.45, 0.34, yellow, { top: [0.9, 0.28] });
      b.cyl('paint', 4.95, y0 + 0.62, s * 0.78, 0.15, 0.15, 0.12, '#f4edd2', { axis: 'x', sides: 10 });
      for (const [yy, h] of [[0.3, 0.07], [0.78, 0.07], [1.2, 0.05]]) b.box('paint', -0.8, y0 + yy, s * 1.235, 8.6, h, 0.02, DARK);
      for (let i = 0; i < 9; i++) {
        if (s > 0 && i === 8) continue; // la puerta
        b.box('paint', -4.5 + i * 0.93, y0 + 1.33, s * 1.215, 0.72, 0.66, 0.05, glass);
        b.box('paint', -4.5 + i * 0.93, y0 + 1.66, s * 1.23, 0.72, 0.035, 0.05, '#b98a1d');
      }
      for (const x of [-3.2, 4.1]) {
        b.box('paint', x, y0 - 0.02, s * 1.2, 1.25, 0.6, 0.08, DARK, { top: [0.85, 0.08] });
        wheel(b, x, s * 1.22, 0.5, '#c8c2ae');
      }
      b.cyl('paint', -5.14, y0 + 0.75, s * 0.95, 0.12, 0.12, 0.05, '#9c2a20', { axis: 'x', sides: 8 });
      b.box('paint', 3.55, y0 + 1.15, s * 1.45, 0.05, 0.35, 0.25, DARK, { bottom: true });
    }
    b.box('paint', 2.95, y0 - 0.05, 1.22, 0.85, 2.05, 0.06, glass);
    b.box('paint', 2.95, y0 - 0.05, 1.25, 0.05, 2.05, 0.05, yellow);
    b.box('paint', 3.5, y0 + 1.15, 0, 0.06, 0.82, 1.95, glass, { top: [0.06, 1.8], shift: -0.04 });
    b.box('paint', 3.54, y0 + 1.15, 0, 0.06, 0.82, 0.07, yellow);
    b.box('paint', -5.1, y0 + 1.25, 0, 0.06, 0.7, 1.5, glass);
    b.box('paint', 2.9, y0 + 2.36, 0, 0.5, 0.2, 1.7, yellow); // letrero
    for (const s of [-1, 1]) b.cyl('paint', 3.14, y0 + 2.46, s * 0.62, 0.08, 0.08, 0.05, '#b3261e', { axis: 'x', sides: 8 });
  },
  sedan(b) {
    const rust = '#8b5540';
    const pale = '#a58a72';
    b.box('paint', 0, 0.28, 0, 5.1, 0.4, 1.8, rust, { bottom: true, top: [5.25, 1.88] });
    b.box('paint', 0, 0.68, 0, 5.25, 0.26, 1.88, pale, { top: [4.9, 1.62] });
    b.box('paint', 1.55, 0.92, 0, 1.75, 0.07, 1.25, rust, { top: [1.5, 0.9] }); // capó abombado
    // Cabina: vidrios y techo
    b.box('paint', -0.2, 0.92, 0, 2.5, 0.46, 1.58, '#26333a', { top: [1.75, 1.3], shift: -0.05 });
    b.box('paint', -0.25, 1.38, 0, 1.8, 0.13, 1.34, rust, { top: [1.45, 1.05] });
    for (const s of [-1, 1]) {
      for (const [x0, x1] of [[1.02, 0.63], [-0.2, -0.22], [-1.42, -1.13]]) b.beam('paint', [x0, 0.92, s * 0.79], [x1, 1.4, s * 0.66], 0.08, rust);
      // Aletas, molduras, luces y ruedas
      b.box('paint', -1.95, 0.88, s * 0.82, 1.3, 0.2, 0.1, pale, { top: [0.95, 0.04], shift: -0.17 });
      b.box('paint', 0, 0.66, s * 0.945, 4.6, 0.05, 0.02, CHROME);
      b.cyl('paint', 2.56, 0.66, s * 0.66, 0.14, 0.14, 0.08, '#efe8cf', { axis: 'x', sides: 10 });
      b.cyl('paint', -2.66, 0.74, s * 0.76, 0.06, 0.08, 0.06, '#8e2018', { axis: 'x', sides: 8 });
      for (const x of [-1.6, 1.6]) {
        b.box('paint', x, 0.3, s * 0.925, 0.95, 0.42, 0.04, DARK, { top: [0.6, 0.04] });
        wheel(b, x, s * 0.95, 0.35, '#d8d2c2');
      }
    }
    b.box('paint', 2.64, 0.5, 0, 0.05, 0.22, 1, DARK);
    b.box('paint', 2.66, 0.3, 0, 0.14, 0.16, 1.9, CHROME, { bottom: true });
    b.box('paint', -2.66, 0.3, 0, 0.14, 0.16, 1.9, CHROME, { bottom: true });
  },
  tower(b) {
    const wood = '#8f6d48';
    const dark = '#6f5336';
    const H = 6.3;
    const foot = [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]];
    const k = 0.86; // las patas se cierran hacia arriba
    for (const [x, z] of foot) b.beam('wood', [x, 0, z], [x * k, H, z * k], 0.26, wood);
    const at = ([x, z], y) => {
      const s = 1 - (1 - k) * (y / H);
      return [x * s, y, z * s];
    };
    for (let i = 0; i < 4; i++) {
      const p = foot[i];
      const q = foot[(i + 1) % 4];
      for (const [y0, y1] of [[0.3, 3], [3.1, 6]]) {
        b.beam('wood', at(p, y0), at(q, y1), 0.12, dark);
        b.beam('wood', at(q, y0), at(p, y1), 0.12, dark);
        b.beam('wood', at(p, y1), at(q, y1), 0.15, dark);
      }
    }
    b.box('wood', 0, H, 0, 3.7, 0.16, 3.7, wood, { along: [1, 0, 0], bottom: true });
    // Antepecho, postes y techo a cuatro aguas
    for (const s of [-1, 1]) {
      b.box('wood', 0, H + 0.16, s * 1.7, 3.5, 1.05, 0.08, wood);
      b.box('wood', s * 1.7, H + 0.16, 0, 0.08, 1.05, 3.5, wood);
      b.box('wood', 0, H + 1.2, s * 1.7, 3.6, 0.1, 0.16, dark, { along: [1, 0, 0] });
      b.box('wood', s * 1.7, H + 1.2, 0, 0.16, 0.1, 3.6, dark, { along: [0, 0, 1] });
      for (const t of [-1, 1]) b.box('wood', s * 1.62, H + 0.16, t * 1.62, 0.16, 2.35, 0.16, dark);
    }
    b.box('wood', 0, H + 2.45, 0, 4.5, 0.1, 4.5, dark, { along: [1, 0, 0], bottom: true });
    b.cyl('shingle', 0, H + 2.55, 0, 3.15, 0.12, 1.35, '#7a604a', { sides: 4, turn: Math.PI / 4 });
    // Escalera y reflector
    for (const x of [-0.28, 0.28]) b.beam('wood', [x, 0, 1.95], [x, H + 0.2, 1.75], 0.08, dark);
    for (let y = 0.35; y < H; y += 0.42) b.beam('wood', [-0.28, y, 1.95 - 0.2 * (y / H)], [0.28, y, 1.95 - 0.2 * (y / H)], 0.06, wood);
    b.cyl('paint', 0.9, H + 1.3, 1.6, 0.2, 0.24, 0.32, '#4a5552', { axis: 'z', sides: 10, capHex: '#f5ecc8' });
  }
};

/** Dibuja un objeto de map.scenarioProps. */
export function drawProp(b, p, groundY) {
  b.at(p.x, groundY, p.z, p.yaw);
  MODELS[p.kind]?.(b, p.v);
}

/** Sopas vacías, una por textura. */
export const newSoups = () => Object.fromEntries(['siding', 'shingle', 'wood', 'paint', 'concrete'].map((k) => [k, new Soup(TILE[k])]));

/** Tonos de las casas: pared, moldura, techo, puerta. Pastel de los 50. */
const HOUSE_TONES = [
  ['#f1ead8', '#4f5b57', '#3f6b50', '#8c3b2e'], // crema
  ['#a9d3c0', '#f3f0e6', '#39604a', '#e7dcc0'], // verde menta
  ['#ece8dd', '#56616a', '#474c50', '#39697a'], // blanco
  ['#a9c6d8', '#f1efe8', '#3d6650', '#8c3b2e'], // azul claro
  ['#f0e3c4', '#f6f1e4', '#466f55', '#3d6b62'], // crema cálido
  ['#c3ddd0', '#4d5a56', '#4a4f53', '#b0843c'] // menta pálido
];
const SLATE = '#5a656d';
/** Triángulos de cada bola verde del kit. */
const LEAF_TRIS = 28;

/**
 * Pasa una pieza del kit a las sopas: cada color de su paleta (textura de 16 × 4 casillas) es un material (pared, techo, moldura,
 * puerta, vidrio, tierra…) y recibe su textura. Las bolas verdes de las materas no se dibujan: se devuelven para poner matas.
 * @param {Record<string, Soup>} soups
 * @param {string} model
 * @param {{ geometry: THREE.BufferGeometry, matrix: THREE.Matrix4 }[]} parts mallas del modelo
 * @param {THREE.Matrix4} place sitio de la pieza
 * @param {number} groundY
 * @param {number} [tone] cuál de HOUSE_TONES
 * @returns {{ x: number, y: number, z: number, w: number, h: number }[]} bolas de follaje
 */
export function repaintKitPiece(soups, model, parts, place, groundY, tone = 0) {
  const house = model.startsWith('building-type-');
  const [wall, trim, roof, door] = HOUSE_TONES[tone % HOUSE_TONES.length];
  const leaves = [];
  const box = new THREE.Box3();
  let inBall = 0;
  for (const { geometry: g, matrix } of parts) {
    _m.multiplyMatrices(place, matrix);
    const P = g.attributes.position;
    const U = g.attributes.uv;
    const I = g.index;
    const count = I ? I.count : P.count;
    for (let i = 0; i < count; i += 3) {
      const ia = I ? I.getX(i) : i;
      const ib = I ? I.getX(i + 1) : i + 1;
      const ic = I ? I.getX(i + 2) : i + 2;
      _a.fromBufferAttribute(P, ia).applyMatrix4(_m);
      _b.fromBufferAttribute(P, ib).applyMatrix4(_m);
      _c.fromBufferAttribute(P, ic).applyMatrix4(_m);
      const u = (U.getX(ia) + U.getX(ib) + U.getX(ic)) / 3;
      const v = (U.getY(ia) + U.getY(ib) + U.getY(ic)) / 3;
      const cell = `${Math.floor(u * 16)},${Math.floor(v * 4)}`;
      const yTop = Math.max(_a.y, _b.y, _c.y) - groundY;
      const yLow = Math.min(_a.y, _b.y, _c.y) - groundY;
      const shade = 1 - ((v * 4) % 1) * 0.3; // el degradado de la paleta: más oscuro hacia abajo
      if (cell === '3,3') {
        if (inBall === 0) box.makeEmpty();
        box.expandByPoint(_a).expandByPoint(_b).expandByPoint(_c);
        if (++inBall === LEAF_TRIS) {
          inBall = 0;
          leaves.push({
            x: (box.min.x + box.max.x) / 2,
            y: box.min.y,
            z: (box.min.z + box.max.z) / 2,
            w: Math.max(box.max.x - box.min.x, box.max.z - box.min.z),
            h: box.max.y - box.min.y
          });
        }
        continue;
      }
      if (!house) {
        if (model.startsWith('fence')) soups.wood.tri(_a, _b, _c, tint('#b4593a'), shade);
        else if (model === 'planter' && cell === '9,2' && yTop < 0.45) soups.paint.tri(_a, _b, _c, tint('#5b4030'));
        else soups.concrete.tri(_a, _b, _c, tint(model.startsWith('driveway') ? '#c4beb1' : '#cfc7b6'), shade);
        continue;
      }
      const ny = _n.subVectors(_b, _a).cross(_t.subVectors(_c, _a)).normalize().y;
      if (cell === '7,2') soups.siding.tri(_a, _b, _c, tint(wall));
      else if (cell === '1,1') soups.shingle.tri(_a, _b, _c, tint(roof), shade);
      else if (cell === '3,2') {
        if (Math.abs(ny) > 0.2) soups.paint.tri(_a, _b, _c, tint('#1f2a3a')); // paneles solares
        else if (yTop > 3) soups.siding.tri(_a, _b, _c, tint(SLATE));
        else soups.paint.tri(_a, _b, _c, tint(door));
      } else if (cell === '11,1') soups.paint.tri(_a, _b, _c, tint('#4f7181'));
      else if (cell === '9,2') soups.paint.tri(_a, _b, _c, tint('#5b4030'));
      else if (ny > 0.95 && yLow > 2.5) soups.shingle.tri(_a, _b, _c, tint('#5b5f62')); // azotea
      else soups.paint.tri(_a, _b, _c, tint(trim), shade);
    }
  }
  return leaves;
}
