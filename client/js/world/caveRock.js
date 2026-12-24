// client/js/world/caveRock.js
// Peñasco exterior de las 3 cuevas del valle: roca estratificada gris clara con musgo arriba, en una sola malla con la boca
// abierta. Solo dibujo: queda por fuera de los choques de la cueva (shared/map/buildings.js) y no entra en el hueco libre.

import * as THREE from 'three';
import { ensureArchitecturalUVs } from './cocoraVisuals.js';

function hash3(x, y, z) {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return h - Math.floor(h);
}
/** Ruido de valor suave en 3D (0-1). */
function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const s = (t) => t * t * (3 - 2 * t);
  const fx = s(x - ix), fy = s(y - iy), fz = s(z - iz);
  const mix = (a, b, t) => a + (b - a) * t;
  const layer = (k) => mix(
    mix(hash3(ix, iy, k), hash3(ix + 1, iy, k), fx),
    mix(hash3(ix, iy + 1, k), hash3(ix + 1, iy + 1, k), fx), fy);
  return mix(layer(iz), layer(iz + 1), fz);
}

const LIGHT = new THREE.Color('#ece4d6');
const WARM = new THREE.Color('#d2c7b7');
const DARK = new THREE.Color('#97907f');
const MOSS = new THREE.Color('#86a548');

/** Color de la roca por vértice: capas, grietas y musgo donde mira hacia arriba. */
function rockColor(x, y, z, ny, out) {
  const band = noise3(x * 0.12, y * 1.5 + noise3(x * 0.3, 0, z * 0.3) * 1.6, z * 0.12);
  out.copy(WARM).lerp(LIGHT, band);
  out.lerp(DARK, Math.max(0, 0.36 - noise3(x * 0.55, y * 0.4, z * 0.55)) * 2.2);
  const moss = Math.min(1, Math.max(0, (ny - 0.3) / 0.3)) * Math.min(1, Math.max(0, (noise3(x * 0.4 + 9, y * 0.2, z * 0.4) - 0.2) * 3.4));
  return out.lerp(MOSS, moss * 0.85);
}

/** Pinta y cierra una geometría de triángulos sueltos: normales por cara, UV y color. */
function finishRock(geo) {
  geo.computeVertexNormals();
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) rockColor(p.getX(i), p.getY(i), p.getZ(i), n.getY(i), c).toArray(colors, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.deleteAttribute('uv');
  return ensureArchitecturalUVs(geo, 0.16);
}

/**
 * Cáscara de roca en el marco de la cueva: y = 0 es su piso y +z sale por la boca.
 * @param {{ width: number, length: number, clearanceH: number, floorY: number, roofTopY: number, x: number }} cv
 */
export function buildCaveShell(cv) {
  const halfW = cv.width * 0.5;
  const halfL = cv.length * 0.5;
  const W = halfW + 3.2;
  const H = cv.roofTopY - cv.floorY;
  const COLS = 44;
  const seed = Math.abs(cv.x) * 0.37;
  // Contorno de arco cuadrado: de la base izquierda a la derecha pasando por arriba
  const arch = (u, w, h, n, foot) => {
    if (u === 0 || u === 1) return [u === 0 ? -w : w, foot];
    const a = Math.PI * (1 - (u * COLS - 1) / (COLS - 2));
    const cx = Math.cos(a);
    return [Math.sign(cx) * w * Math.abs(cx) ** (2 / n), h * Math.abs(Math.sin(a)) ** (2 / n)];
  };
  const front = halfL + 1.5;
  /** Filas de puntos [x, y, z, cuánto se deforma] desde el borde interior de la boca hasta el cierre de atrás. */
  const rows = [];
  const mouth = (z, grow) => Array.from({ length: COLS + 1 }, (_, i) => [...arch(i / COLS, halfW + 0.35 + grow, cv.clearanceH + 0.35 + grow, 4, -2), z, 0]);
  rows.push(mouth(halfL - 1.2, 0), mouth(front + 0.2, 0.1));
  const FACE = 6;
  for (let k = 1; k < FACE; k++) {
    const t = k / FACE;
    rows.push(Array.from({ length: COLS + 1 }, (_, i) => {
      const a = arch(i / COLS, halfW + 0.45, cv.clearanceH + 0.45, 4, -2);
      const b = arch(i / COLS, W, H, 4.6, -4);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, front + 0.2 + Math.sin(t * Math.PI) * 0.7 - t * 0.5, 0.35 + t * 0.5];
    }));
  }
  const LEN = 13;
  const back = -(halfL + 0.9);
  for (let k = 0; k <= LEN; k++) {
    const z = front - 0.3 + (back - front + 0.3) * (k / LEN);
    rows.push(Array.from({ length: COLS + 1 }, (_, i) => [...arch(i / COLS, W, H, 4.6, -4), z, 1]));
  }
  for (let k = 1; k <= 5; k++) {
    const a = (k / 5) * Math.PI * 0.5;
    const s = Math.max(0.02, Math.cos(a)) ** 0.34;
    rows.push(Array.from({ length: COLS + 1 }, (_, i) => {
      const p = arch(i / COLS, W, H, 4.6, -4);
      return [p[0] * s, p[1] > 0 ? p[1] * s : p[1], back - 2.5 * Math.sin(a), 0.8];
    }));
  }

  const cols = COLS + 1;
  const base = new THREE.BufferGeometry();
  base.setAttribute('position', new THREE.Float32BufferAttribute(rows.flatMap((r) => r.flatMap((p) => [p[0], p[1], p[2]])), 3));
  const index = [];
  for (let j = 0; j < rows.length - 1; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * cols + i;
      index.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
  }
  base.setIndex(index);
  base.computeVertexNormals();
  // Las caras miran hacia afuera: se comprueba en lo alto del lomo
  const crest = (FACE + 1 + 6) * cols + COLS / 2;
  if (base.attributes.normal.getY(crest) < 0) {
    for (let t = 0; t < index.length; t += 3) [index[t + 1], index[t + 2]] = [index[t + 2], index[t + 1]];
    base.setIndex(index);
    base.computeVertexNormals();
  }
  // Deformación: cornisas por capas y bultos grandes. Arriba casi plana (ahí se puede pararse un jugador)
  const p = base.attributes.position;
  const n = base.attributes.normal;
  for (let j = 0; j < rows.length; j++) {
    for (let i = 0; i < cols; i++) {
      const k = rows[j][i][3];
      if (k === 0) continue;
      const v = j * cols + i;
      const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
      const up = Math.max(0, n.getY(v));
      const strata = (noise3(seed, y * 0.95 + noise3(x * 0.18, seed, z * 0.18) * 1.4, 3) - 0.5) * 1.5;
      const lump = (noise3(x * 0.34 + seed, y * 0.3, z * 0.34) - 0.5) * 2.6 + (noise3(x * 0.16, y * 0.16 + seed, z * 0.16) - 0.4) * 1.8;
      const d = (strata + lump) * k * (1 - up * 0.78);
      p.setXYZ(v, x + n.getX(v) * d, y + n.getY(v) * d, z + n.getZ(v) * d);
    }
  }
  const out = finishRock(base.toNonIndexed());
  base.dispose();
  return out;
}

/** Peñasco suelto estratificado de radio ~1 (pilares de la boca). */
export function buildStrataBoulder(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = 0.84 + (noise3(x * 1.4 + seed, y * 3.2, z * 1.4) - 0.5) * 0.36;
    p.setXYZ(i, x * r, y * r, z * r);
  }
  return finishRock(g);
}
