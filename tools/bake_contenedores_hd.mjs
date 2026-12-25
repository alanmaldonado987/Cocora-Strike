// tools/bake_contenedores_hd.mjs
// Contenedores del Carguero en HD, para comparar (se piden con ?contenedores=hd; sin eso el juego usa los de siempre):
//   client/assets/models/scenarios/carguero/carguero_hd.glb   por modelo, cont_<marca>[_abierto] (de cerca) y el mismo
//                                                             nombre con _lejos (la geometría liviana de siempre)
// Uso: node tools/bake_contenedores_hd.mjs
//
// Mismas medidas que los de siempre: las cajas de colisión (carguero.data.js) valen para los dos y no se tocan.
// La onda es la de los originales (20 cm) y el techo también va ondulado; los herrajes (esquineros con sus huecos, barras,
// bisagras, manijas, huecos del montacargas) se arman aquí. Las texturas de los originales miden lo mismo que las del
// juego (512 × 256 el costado): van ampliadas al doble, y el grano, las abolladuras y el relieve se generan aquí, en un
// solo relieve para las nueve marcas. Los cerrados van con una
// sola cara por lámina (pintar las dos era más de la mitad de lo que costaba el HD); los abiertos, con las dos: se ven por dentro.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { ATLAS, Builder, FLOOR_Y, FRAME, H, L, ROOF_Y, SLOT, SRC, STEEL, W, buildContainer } from './bake_contenedores.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'client/assets/models/scenarios/carguero/carguero_hd.glb');
/** Lado del atlas y cuánto crece frente al de siempre (los UV van de 0 a 1: valen para los dos). */
const SIZE = 2048;
const K = SIZE / ATLAS;
/** Colores lisos: los dos de siempre, y goma, galvanizado y hueco en la parte libre del atlas. [x, y, ancho, alto], color */
const PLAIN = {
  frame: [[SLOT.color[0], SLOT.color[1], 128, 256], FRAME],
  steel: [[SLOT.color[0] + 128, SLOT.color[1], 128, 256], STEEL],
  rubber: [[0, 768, 128, 256], [16, 17, 18]],
  galvanized: [[128, 768, 128, 256], [128, 134, 138]],
  hole: [[256, 768, 128, 256], [9, 10, 11]]
};

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const len = (a) => Math.hypot(...a);
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];

class HdBuilder extends Builder {
  /** Cara de color liso: la textura se reparte a la misma escala en todas, para que el grano no se estire. */
  plain(p, kind) {
    const [x, y, w, h] = PLAIN[kind][0];
    const a = len(add(p[1], p[0], -1));
    const b = len(add(p[3], p[0], -1));
    const [long, short] = a > b ? [a, b] : [b, a];
    const s = Math.min(90, (h - 12) / long, (w - 12) / short);
    const at = (l, c) => [(x + 6 + c * s) / ATLAS, (y + 6 + l * s) / ATLAS];
    this.quad(p, a > b ? [at(0, 0), at(a, 0), at(a, b), at(0, b)] : [at(0, 0), at(0, a), at(b, a), at(b, 0)]);
  }

  /** Paralelepípedo desde la esquina `o` con aristas u, v, n (u × v apunta hacia n). `skip` = caras que no se ven. */
  block(o, u, v, n, kind, skip = '') {
    const P = (i, j, k) => add(add(add(o, u, i), v, j), n, k);
    const faces = {
      n: [P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)],
      N: [P(1, 0, 0), P(0, 0, 0), P(0, 1, 0), P(1, 1, 0)],
      u: [P(1, 0, 1), P(1, 0, 0), P(1, 1, 0), P(1, 1, 1)],
      U: [P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0)],
      v: [P(0, 1, 1), P(1, 1, 1), P(1, 1, 0), P(0, 1, 0)],
      V: [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)]
    };
    for (const [k, p] of Object.entries(faces)) if (!skip.includes(k)) this.plain(p, kind);
  }

  /** Cara con un hueco en el centro: marco, paredes y fondo a `depth` m. hu, hv: parte del ancho y del alto que ocupa. */
  holeFace(o, u, v, hu, hv, depth, kind) {
    const n = cross(u, v);
    const m = n.map((k) => (-k / len(n)) * depth);
    const P = (i, j, k = 0) => add(add(add(o, u, i), v, j), m, k);
    const [a, b, c, d] = [(1 - hu) / 2, (1 + hu) / 2, (1 - hv) / 2, (1 + hv) / 2];
    this.plain([P(0, 0), P(1, 0), P(1, c), P(0, c)], kind);
    this.plain([P(0, d), P(1, d), P(1, 1), P(0, 1)], kind);
    this.plain([P(0, c), P(a, c), P(a, d), P(0, d)], kind);
    this.plain([P(b, c), P(1, c), P(1, d), P(b, d)], kind);
    this.plain([P(a, c), P(b, c), P(b, c, 1), P(a, c, 1)], kind);
    this.plain([P(b, d), P(a, d), P(a, d, 1), P(b, d, 1)], kind);
    this.plain([P(a, d), P(a, c), P(a, c, 1), P(a, d, 1)], kind);
    this.plain([P(b, c), P(b, d), P(b, d, 1), P(b, c, 1)], kind);
    this.plain([P(a, c, 1), P(b, c, 1), P(b, d, 1), P(a, d, 1)], 'hole');
  }

  /** Lámina ondulada con la textura de una región propia: uv(0..1 a lo largo, 0..1 hacia abajo). */
  strip(profile, at, y0, y1, length, uv) {
    for (let i = 0; i + 1 < profile.length; i++) {
      const [s0, d0] = profile[i];
      const [s1, d1] = profile[i + 1];
      const [xa, za] = at(s0, d0);
      const [xb, zb] = at(s1, d1);
      this.quad([[xa, y0, za], [xb, y0, zb], [xb, y1, zb], [xa, y1, za]], [uv(s0 / length, 1), uv(s1 / length, 1), uv(s1 / length, 0), uv(s0 / length, 0)]);
    }
  }
}

/** Onda de los originales (unos 20 cm), con los dobleces redondeados. */
function wave(length, depth, pitch) {
  const n = Math.max(1, Math.round(length / pitch));
  const p = length / n;
  const shape = [[0, 1], [0.31, 1], [0.345, 0.86], [0.465, 0.14], [0.5, 0], [0.81, 0], [0.845, 0.14], [0.965, 0.86]];
  const out = [];
  for (let i = 0; i < n; i++) for (const [s, d] of shape) out.push([(i + s) * p, d * depth]);
  out.push([length, depth]);
  return out;
}

function buildHd(open) {
  const b = new HdBuilder();
  const post = 0.165;
  const X = [1, 0, 0];
  const Y = [0, 1, 0];
  const Z = [0, 0, 1];
  const mul = (a, k) => a.map((c) => c * k);
  const cast = { x: 0.178, y: 0.118, z: 0.162 };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    // Postes entre esquineros, 6 mm más adentro que ellos
    const x0 = sx < 0 ? -L + 0.006 : L - post;
    const z0 = sz < 0 ? -W + 0.006 : W - post;
    b.box(x0, cast.y, z0, x0 + post - 0.006, H - cast.y, z0 + post - 0.006, false, ['+y', '-y']);
    // Esquineros: las tres caras de afuera con su hueco (por ahí se enganchan)
    for (const top of [0, 1]) {
      const ox = sx * L;
      const oz = sz * W;
      const oy = top ? H - cast.y : 0;
      const inX = mul(X, -sx * cast.x);
      const inZ = mul(Z, -sz * cast.z);
      const face = (o, u, v, out, hu, hv) => (cross(u, v).reduce((s, c, i) => s + c * out[i], 0) > 0 ? b.holeFace(o, u, v, hu, hv, 0.05, 'steel') : b.holeFace(o, v, u, hv, hu, 0.05, 'steel'));
      face([ox, oy, oz], inX, mul(Y, cast.y), mul(Z, sz), 0.45, 0.5);
      face([ox, oy, oz], inZ, mul(Y, cast.y), mul(X, sx), 0.42, 0.55);
      if (top) face([ox, H, oz], inX, inZ, Y, 0.6, 0.42);
      // Caras de adentro
      b.plain([[ox + inX[0], oy, oz], [ox + inX[0], oy, oz + inZ[2]], [ox + inX[0], oy + cast.y, oz + inZ[2]], [ox + inX[0], oy + cast.y, oz]], 'steel');
      b.plain([[ox, oy, oz + inZ[2]], [ox + inX[0], oy, oz + inZ[2]], [ox + inX[0], oy + cast.y, oz + inZ[2]], [ox, oy + cast.y, oz + inZ[2]]], 'steel');
      const yi = top ? oy : oy + cast.y;
      b.plain([[ox, yi, oz], [ox + inX[0], yi, oz], [ox + inX[0], yi, oz + inZ[2]], [ox, yi, oz + inZ[2]]], 'steel');
    }
  }
  // Vigas de los costados: la de abajo con los dos huecos del montacargas
  for (const sz of [-1, 1]) {
    const z0 = sz < 0 ? -W + 0.004 : W - 0.09;
    const z1 = z0 + 0.086;
    const zOut = sz < 0 ? z0 : z1;
    const ends = ['+x', '-x'];
    for (const [a, c] of [[-L + post, -1.03], [-0.67, 0.67], [1.03, L - post]]) b.box(a, 0.01, z0, c, 0.15, z1, false, a === -L + post ? ['-x'] : c === L - post ? ['+x'] : []);
    for (const cx of [-0.85, 0.85]) {
      b.box(cx - 0.18, 0.01, z0, cx + 0.18, 0.024, z1, false, ends);
      b.box(cx - 0.18, 0.136, z0, cx + 0.18, 0.15, z1, false, ends);
      const zi = zOut - sz * 0.5;
      b.plain([[cx - 0.18, 0.024, zi], [cx + 0.18, 0.024, zi], [cx + 0.18, 0.136, zi], [cx - 0.18, 0.136, zi]], 'hole');
    }
    b.box(-L + post, ROOF_Y - 0.01, z0, L - post, 2.55, z1, false, ends);
    // Filete de soldadura entre la lámina y las vigas
    b.box(-L + post, 0.15, sz < 0 ? -W + 0.028 : W - 0.05, L - post, 0.162, sz < 0 ? -W + 0.05 : W - 0.028, true, [...ends, '-y']);
  }
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? -L + 0.004 : L - 0.09;
    b.box(x0, 0.01, -W + post, x0 + 0.086, 0.14, W - post, false, ['+z', '-z']);
    b.box(x0, sx > 0 ? 2.39 : ROOF_Y - 0.01, -W + post, x0 + 0.086, 2.55, W - post, false, ['+z', '-z']);
  }
  // Costados y fondo
  const side = wave(5.74, 0.045, 0.205);
  b.sheet(side, (s, d) => [-2.87 + s, W - 0.06 + d], 0.12, 2.47, 'lateral', 5.74);
  b.sheet(side, (s, d) => [2.87 - s, -(W - 0.06 + d)], 0.12, 2.47, 'lateral', 5.74);
  const back = wave(2.16, 0.045, 0.2);
  b.sheet(back, (s, d) => [-(L - 0.05 + d), -1.08 + s], 0.12, 2.47, 'testero', 2.16);
  // Techo ondulado de través
  const region = ([x, y, w, h], u0 = 0, u1 = 1, v0 = 0, v1 = 1) => (u, v) => [(x + 2 + (u0 + u * (u1 - u0)) * (w - 4)) / ATLAS, (y + 2 + (v0 + v * (v1 - v0)) * (h - 4)) / ATLAS];
  const t = region(SLOT.techo);
  const roof = wave(5.92, 0.022, 0.21);
  for (let i = 0; i + 1 < roof.length; i++) {
    const [s0, d0] = roof[i];
    const [s1, d1] = roof[i + 1];
    b.quad([[-2.96 + s0, 2.485 + d0, 1.16], [-2.96 + s1, 2.485 + d1, 1.16], [-2.96 + s1, 2.485 + d1, -1.16], [-2.96 + s0, 2.485 + d0, -1.16]], [t(s0 / 5.92, 1), t(s1 / 5.92, 1), t(s1 / 5.92, 0), t(s0 / 5.92, 0)]);
  }
  // Tapa de abajo: se ve al caer, cuando se destruye el que lo sostiene
  b.plain([[-L + 0.09, 0.012, -W + 0.09], [L - 0.09, 0.012, -W + 0.09], [L - 0.09, 0.012, W - 0.09], [-L + 0.09, 0.012, W - 0.09]], 'frame');
  // Puertas
  for (const s of [-1, 1]) {
    const a = open ? (110 * Math.PI) / 180 : 0;
    const hx = L - 0.01;
    const hz = s * 1.13;
    const at = (r, d) => [hx + Math.sin(a) * r + Math.cos(a) * d, hz - s * Math.cos(a) * r + s * Math.sin(a) * d];
    const leaf = wave(1.12, 0.03, 0.28);
    if (s > 0) b.sheet(leaf, (r, d) => at(r, d), 0.14, 2.4, 'puerta', 1.12);
    else b.sheet(leaf, (r, d) => at(1.12 - r, d), 0.14, 2.4, 'puerta', 1.12);
    const p3 = (r, y, d) => { const [x, z] = at(r, d); return [x, y, z]; };
    /** Pieza en el marco de la hoja: r desde la bisagra, d hacia fuera. */
    const piece = (r0, r1, y0, y1, d0, d1, kind) => {
      const o = p3(r0, y0, d0);
      const u = add(p3(r1, y0, d0), o, -1);
      const n = add(p3(r0, y0, d1), o, -1);
      if (s > 0) b.block(o, u, [0, y1 - y0, 0], n, kind, 'N');
      else b.block(p3(r1, y0, d0), mul(u, -1), [0, y1 - y0, 0], n, kind, 'N');
    };
    // Goma del borde y marco de la hoja
    piece(0, 1.125, 0.13, 0.155, -0.005, 0.034, 'rubber');
    piece(0, 1.125, 2.385, 2.41, -0.005, 0.034, 'rubber');
    piece(1.105, 1.128, 0.155, 2.385, -0.005, 0.034, 'rubber');
    for (const y of [0.36, 0.95, 1.55, 2.14]) {
      piece(-0.02, 0.15, y - 0.045, y + 0.045, 0.028, 0.042, 'steel');
      piece(-0.035, 0.005, y - 0.06, y + 0.06, 0.02, 0.055, 'steel');
    }
    for (const r of [0.32, 0.82]) {
      // Barra redonda, con sus guías y las levas que la traban arriba y abajo
      const N = 10;
      for (let i = 0; i < N; i++) {
        const q = [i, i + 1].map((k) => [r + Math.cos((k / N) * Math.PI * 2) * 0.017, 0.057 + Math.sin((k / N) * Math.PI * 2) * 0.017]);
        const [m, n] = s > 0 ? [q[1], q[0]] : q;
        b.plain([p3(m[0], 0.17, m[1]), p3(n[0], 0.17, n[1]), p3(n[0], 2.37, n[1]), p3(m[0], 2.37, m[1])], 'galvanized');
      }
      for (const y of [0.62, 1.32, 1.98]) piece(r - 0.045, r + 0.045, y - 0.03, y + 0.03, 0.026, 0.079, 'steel');
      for (const y of [0.13, 2.335]) {
        piece(r - 0.05, r + 0.05, y, y + 0.075, 0.03, 0.079, 'steel');
        piece(r - 0.025, r + 0.075, y + 0.022, y + 0.052, 0.079, 0.083, 'galvanized');
      }
      // Manija, con su seguro
      const dir = r < 0.5 ? 1 : -1;
      const y = r < 0.5 ? 1.0 : 1.12;
      piece(Math.min(r, r + dir * 0.36), Math.max(r, r + dir * 0.36), y - 0.014, y + 0.014, 0.066, 0.08, 'galvanized');
      piece(r + dir * 0.3 - 0.035, r + dir * 0.3 + 0.035, y - 0.05, y + 0.05, 0.026, 0.066, 'steel');
    }
  }
  if (open) {
    // Adentro: la misma onda 1,5 cm hacia dentro, con la franja sin letras de la marca, y el piso de madera
    const l = region(SLOT.lateral, 0.3, 0.6, 0.26, 0.38);
    b.strip(side, (s, d) => [-2.87 + s, W - 0.075 + d], FLOOR_Y, 2.47, 5.74, l);
    b.strip(side, (s, d) => [2.87 - s, -(W - 0.075 + d)], FLOOR_Y, 2.47, 5.74, l);
    b.strip(back, (s, d) => [-(L - 0.065 + d), -1.08 + s], FLOOR_Y, 2.47, 2.16, l);
    for (const s of [-1, 1]) {
      const a = (110 * Math.PI) / 180;
      const p = (r) => [L - 0.01 + Math.sin(a) * r - Math.cos(a) * 0.015, s * 1.13 - s * Math.cos(a) * r - s * Math.sin(a) * 0.015];
      const [q, r] = s > 0 ? [p(1.12), p(0)] : [p(0), p(1.12)];
      b.quad([[q[0], 0.14, q[1]], [r[0], 0.14, r[1]], [r[0], 2.4, r[1]], [q[0], 2.4, q[1]]], [l(0, 1), l(1, 1), l(1, 0), l(0, 0)]);
    }
    const f = region(SLOT.suelo);
    b.quad([[-2.95, FLOOR_Y, 1.16], [3.0, FLOOR_Y, 1.16], [3.0, FLOOR_Y, -1.16], [-2.95, FLOOR_Y, -1.16]], [f(0, 1), f(1, 1), f(1, 0), f(0, 0)]);
  }
  return b;
}

/** Ruido suave repetible (0..1) de celda `cx` × `cy` píxeles. */
function noise(seed, cx, cy = cx) {
  const hash = (x, y) => {
    let h = (x * 374761393 + y * 668265263 + seed * 144269) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const w = Math.ceil(SIZE / cx) + 2;
  const g = new Float32Array(w * (Math.ceil(SIZE / cy) + 2));
  for (let i = 0; i < g.length; i++) g[i] = hash(i % w, (i / w) | 0);
  return (x, y) => {
    const fx = x / cx;
    const fy = y / cy;
    const i = fx | 0;
    const j = fy | 0;
    const u = (fx - i) * (fx - i) * (3 - 2 * (fx - i));
    const v = (fy - j) * (fy - j) * (3 - 2 * (fy - j));
    const k = j * w + i;
    return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + w] * (1 - u) + g[k + w + 1] * u) * v;
  };
}

/** Detalle común a las nueve marcas: tinte que multiplica al color, y relieve. */
async function sharedDetail(floorPng) {
  const n = SIZE * SIZE;
  const height = new Float32Array(n);
  const tint = new Float32Array(n);
  const [grain, orange, dent, drip, patch] = [noise(1, 2), noise(2, 7), noise(3, 150), noise(4, 9, 260), noise(5, 60)];
  const [fx, fy, fw, fh] = SLOT.suelo.map((v) => v * K);
  const floor = await sharp(floorPng).removeAlpha().greyscale().resize(fw, fh, { fit: 'fill' }).raw().toBuffer();
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    const wood = x >= fx && x < fx + fw && y >= fy && y < fy + fh;
    const g = grain(x, y);
    const p = patch(x, y);
    // Descascarado: puntos donde se juntan el parche y el grano grueso
    const chip = wood ? 0 : Math.max(0, Math.min(1, (p * 0.6 + orange(x, y) * 0.55 - 0.83) * 9));
    height[i] = wood ? (floor[(y - fy) * fw + (x - fx)] / 255) * 3.2 + g * 0.5 : g * 0.35 + orange(x, y) * 0.7 + dent(x, y) * 16 - chip * 1.3;
    // 1,08: con relieve sale algo más oscuro que el plano de siempre
    tint[i] = (0.95 + g * 0.1) * (wood ? 1 : 1.08 * (0.92 + drip(x, y) * 0.16) * (1 - chip * 0.16));
  }
  const normal = Buffer.alloc(n * 3);
  const h = (x, y) => height[Math.max(0, Math.min(SIZE - 1, y)) * SIZE + Math.max(0, Math.min(SIZE - 1, x))];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const dx = (h(x - 1, y) - h(x + 1, y)) * 0.5;
    const dy = (h(x, y + 1) - h(x, y - 1)) * 0.5;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * SIZE + x) * 3;
    normal[i] = Math.round((dx / l) * 127.5 + 127.5);
    normal[i + 1] = Math.round((dy / l) * 127.5 + 127.5);
    normal[i + 2] = Math.round((1 / l) * 127.5 + 127.5);
  }
  const raw = { raw: { width: SIZE, height: SIZE, channels: 3 } };
  return {
    tint,
    normal: await sharp(normal, raw).webp({ quality: 90, smartSubsample: true }).toBuffer()
  };
}

async function buildAtlas(tex, tint) {
  const layers = [];
  for (const key of ['lateral', 'techo', 'puerta', 'testero', 'suelo']) {
    const [left, top, width, height] = SLOT[key].map((v) => v * K);
    layers.push({ input: await sharp(tex[key]).removeAlpha().resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).sharpen({ sigma: 1.4, m1: 0.6, m2: 2.4 }).png().toBuffer(), left, top });
  }
  for (const [[x, y, w, h], c] of Object.values(PLAIN)) {
    layers.push({ input: { create: { width: w * K, height: h * K, channels: 3, background: { r: c[0], g: c[1], b: c[2] } } }, left: x * K, top: y * K });
  }
  const px = await sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: { r: FRAME[0], g: FRAME[1], b: FRAME[2] } } }).composite(layers).removeAlpha().raw().toBuffer();
  for (let i = 0; i < tint.length; i++) for (let c = 0; c < 3; c++) px[i * 3 + c] = Math.min(255, px[i * 3 + c] * tint[i]);
  return sharp(px, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 84 }).toBuffer();
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const files = (await fs.readdir(SRC)).filter((f) => f.toLowerCase().endsWith('.glb')).sort();
const out = new Document();
const buffer = out.createBuffer();
out.createExtension(EXTTextureWebP).setRequired(true);
const scene = out.createScene('carguero_hd');
const geometry = {};
for (const [key, b] of Object.entries({ cerrado: buildHd(false), abierto: buildHd(true), cerrado_lejos: buildContainer(false), abierto_lejos: buildContainer(true) })) {
  geometry[key] = {
    POSITION: out.createAccessor().setType('VEC3').setArray(new Float32Array(b.pos)).setBuffer(buffer),
    NORMAL: out.createAccessor().setType('VEC3').setArray(new Float32Array(b.nor)).setBuffer(buffer),
    TEXCOORD_0: out.createAccessor().setType('VEC2').setArray(new Float32Array(b.uv)).setBuffer(buffer),
    indices: out.createAccessor().setType('SCALAR').setArray(new Uint16Array(b.idx)).setBuffer(buffer)
  };
  const max = [0, 1, 2].map((k) => Math.max(...b.pos.filter((_, i) => i % 3 === k).map(Math.abs)).toFixed(3));
  console.log(`${key}: ${b.idx.length / 3} triángulos, hasta ${max.join(' / ')} m`);
}
let normal = null;
let tint = null;
/** @type {{ brand: string, nodes: any[], image: (name: string) => Buffer }[]} */
const sources = [];
for (const f of files) {
  const brand = f.slice(0, 4).toLowerCase();
  const nodes = (await io.read(path.join(SRC, f))).getRoot().listNodes();
  const image = (name) => Buffer.from(nodes.find((k) => k.getName() === name).getMesh().listPrimitives()[0].getMaterial().getBaseColorTexture().getImage());
  sources.push({ brand, nodes, image });
}
{
  const d = await sharedDetail(sources[0].image('suelo'));
  tint = d.tint;
  normal = out.createTexture('cont_relieve').setImage(new Uint8Array(d.normal)).setMimeType('image/webp');
}
const atlases = await Promise.all(sources.map(({ image }) => buildAtlas({ lateral: image('panel_lateral_der'), techo: image('panel_techo'), puerta: image('puerta_izq'), testero: image('panel_testero'), suelo: image('suelo') }, tint)));
for (const [i, { brand, nodes }] of sources.entries()) {
  const atlas = atlases[i];
  const tex = out.createTexture(`cont_${brand}`).setImage(new Uint8Array(atlas)).setMimeType('image/webp');
  const material = (open) => out.createMaterial(`cont_${brand}${open ? '_abierto' : ''}`).setBaseColorTexture(tex).setNormalTexture(normal).setRoughnessFactor(0.85).setMetallicFactor(0).setDoubleSided(open);
  const materials = { cerrado: material(false), abierto: null };
  const isOpen = Math.abs(nodes.find((n) => n.getName() === 'bisagra_izq')?.getRotation()[1] || 0) > 0.5;
  if (isOpen) materials.abierto = material(true);
  for (const key of isOpen ? ['cerrado', 'abierto'] : ['cerrado']) for (const far of ['', '_lejos']) {
    const g = geometry[key + far];
    const prim = out.createPrimitive().setMaterial(materials[key]).setIndices(g.indices);
    for (const s of ['POSITION', 'NORMAL', 'TEXCOORD_0']) prim.setAttribute(s, g[s]);
    const name = `cont_${brand}${key === 'abierto' ? '_abierto' : ''}${far}`;
    scene.addChild(out.createNode(name).setMesh(out.createMesh(name).addPrimitive(prim)));
  }
}
await io.write(OUT, out);
console.log(`${path.relative(ROOT, OUT)}: ${((await fs.stat(OUT)).size / 1048576).toFixed(1)} MB`);
