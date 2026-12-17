// client/js/world/puebloGround.js
// Suelo del Pueblo atómico (map.groundStyle === 'pueblo'): arena, calles, aceras y jardines en una sola rejilla partida justo por sus
// bordes, así el corte es limpio y nada se pinta dos veces. Todo está a la altura del suelo del mapa (los choques no cambian);
// solo los bordillos sobresalen unos centímetros. Encima, una malla de marcas: pasos peatonales, huellas de llantas, polvo y la
// sombra de contacto de las casas.

import * as THREE from 'three';
import { PUEBLO_GROUND as G, PUEBLO_GROUND_HALF, PUEBLO_GROUND_Y, PUEBLO_HALF } from '/shared/map/scenarios/puebloAtomico.js';
import { TILE } from './puebloTextures.js';
import { tint } from './puebloModels.js';

const STEP = 4;
const S_IN = G.streetZ - G.streetW / 2;
const S_OUT = G.streetZ + G.streetW / 2;
/** Hasta dónde sigue la calle por fuera de la reja, perdiéndose en la arena. */
const ROAD_END = PUEBLO_HALF + 10;
const LANE = G.laneW / 2;

/** Azar fijo. */
function random(seed) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Ruido barato 0..1 para variar el tono por vértice. */
const wobble = (x, z) => 0.5 + 0.25 * Math.sin(x * 0.071 + z * 0.113 + 1.7) + 0.25 * Math.sin(x * 0.19 - z * 0.157 + 0.4);

/** Qué hay en un punto: 'street' | 'concrete' | 'grass' | 'sand'. */
export function zoneAt(x, z) {
  const az = Math.abs(z);
  const ax = Math.abs(x);
  if (az > S_IN && az < S_OUT && ax < ROAD_END) return 'street';
  if (ax < LANE && az < S_IN) return 'street';
  if (ax < PUEBLO_HALF && ((az > S_OUT && az < S_OUT + G.walkW) || (az < S_IN && az > S_IN - G.walkW))) return 'concrete';
  if (ax < LANE + G.laneWalkW && az < S_IN) return 'concrete';
  const lot = G.slotX.some((sx) => Math.abs(x - sx) < G.lotHalfW);
  return lot && (az < S_IN || (az > S_OUT && az < G.lawnBackZ)) ? 'grass' : 'sand';
}

/** Cortes de la rejilla en un eje: los bordes de las zonas y, entre ellos, cada STEP m como mucho. */
function cuts(edges) {
  const all = [...new Set(edges.flatMap((e) => [e, e ? -e : 0]))].sort((a, b) => a - b);
  const out = [all[0]];
  for (let i = 1; i < all.length; i++) {
    const n = Math.max(1, Math.ceil((all[i] - all[i - 1]) / STEP));
    for (let k = 1; k <= n; k++) out.push(all[i - 1] + ((all[i] - all[i - 1]) * k) / n);
  }
  return out;
}

const SAND = new THREE.Color('#dcbd8c');
const SAND_FAR = new THREE.Color('#d8b98a'); // la arena del paisaje de fondo (horizonLandscape.js)
const TONES = { street: tint('#77767a'), concrete: tint('#b9b2a4'), grass: tint('#688745') };
const _c = new THREE.Color();

function colorAt(zone, x, z) {
  const w = wobble(x, z);
  if (zone === 'sand') {
    _c.copy(SAND).lerp(SAND_FAR, Math.min(1, Math.max(0, (Math.max(Math.abs(x), Math.abs(z)) - 84) / 36)));
    return _c.multiplyScalar(0.93 + w * 0.12);
  }
  _c.copy(TONES[zone]).multiplyScalar(0.9 + w * 0.2);
  // El asfalto se pierde en la arena al salir del pueblo
  if (zone === 'street') _c.lerp(SAND, Math.min(1, Math.max(0, (Math.abs(x) - PUEBLO_HALF) / (ROAD_END - PUEBLO_HALF))) * 0.9);
  return _c;
}

function flatGeometry(pos, uv, col, colSize) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, colSize));
  g.computeBoundingSphere();
  return g;
}

/** Geometría de cada zona (posición, normal hacia arriba, uv y color). @returns {Record<string, THREE.BufferGeometry>} */
export function groundGeometries() {
  const lots = G.slotX.filter((s) => s > 0).flatMap((s) => [s - G.lotHalfW, s + G.lotHalfW]);
  const xs = cuts([PUEBLO_GROUND_HALF, ROAD_END, PUEBLO_HALF, LANE, LANE + G.laneWalkW, ...lots]);
  const zs = cuts([PUEBLO_GROUND_HALF, G.lawnBackZ, S_OUT + G.walkW, S_OUT, S_IN, S_IN - G.walkW, 0]);
  const acc = {};
  for (let j = 0; j + 1 < zs.length; j++) {
    for (let i = 0; i + 1 < xs.length; i++) {
      const [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[j], zs[j + 1]];
      const zone = zoneAt((x0 + x1) / 2, (z0 + z1) / 2);
      const a = (acc[zone] ??= { pos: [], uv: [], col: [] });
      const lane = zone === 'street' && Math.abs((z0 + z1) / 2) < S_IN;
      for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) {
        a.pos.push(x, PUEBLO_GROUND_Y, z);
        // La textura de la calle lleva la línea a lo largo de u: en el callejón va girada y a su ancho
        if (lane) a.uv.push(z / TILE.street, (x + LANE) / G.laneW);
        else if (zone === 'street') a.uv.push(x / TILE.street, (Math.abs(z) - S_IN) / G.streetW);
        else a.uv.push(x / TILE[zone], z / TILE[zone]);
        const c = colorAt(zone, x, z);
        a.col.push(c.r, c.g, c.b);
      }
    }
  }
  return Object.fromEntries(Object.entries(acc).map(([zone, { pos, uv, col }]) => [zone, flatGeometry(pos, uv, col, 3)]));
}

/** Bordillos a los dos lados de las calles y del callejón. @param {import('./puebloModels.js').Builder} b */
export function drawCurbs(b) {
  b.at(0, PUEBLO_GROUND_Y, 0);
  const H = 0.11;
  const W = 0.18;
  const gap = LANE + 0.1;
  const tone = '#bdb6a8';
  const run = (x0, x1, z) => b.box('concrete', (x0 + x1) / 2, 0, z, x1 - x0, H, W, tone);
  for (const s of [-1, 1]) {
    run(-PUEBLO_HALF, PUEBLO_HALF, s * (S_OUT + W / 2));
    run(-PUEBLO_HALF, -gap, s * (S_IN - W / 2));
    run(gap, PUEBLO_HALF, s * (S_IN - W / 2));
    b.box('concrete', s * (LANE + W / 2), 0, 0, W, H, (S_IN - W) * 2, tone);
  }
}

/** Casillas de la textura de marcas (puebloTextures.js): [u0, v0, u1, v1]. */
const CELL = { dust: [0.01, 0.51, 0.49, 0.99], tread: [0.505, 0.51, 0.995, 0.99], paint: [0.01, 0.01, 0.49, 0.49], flat: [0.6, 0.1, 0.9, 0.4] };

/**
 * Marcas del suelo en una malla transparente (color y opacidad por vértice).
 * @param {any} map colisiones de las casas, para su sombra de contacto
 */
export function groundMarks(map) {
  const pos = [];
  const uv = [];
  const col = [];
  const Y = PUEBLO_GROUND_Y + 0.012;
  const rnd = random(7);
  /** Cuadro p0..p3 (xz, en orden) con la opacidad de cada esquina. */
  const quad = (p, cell, hex, alpha) => {
    const [u0, v0, u1, v1] = CELL[cell];
    const t = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    const c = tint(hex);
    const a = Array.isArray(alpha) ? alpha : [alpha, alpha, alpha, alpha];
    // Siempre mirando hacia arriba
    const cross = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
    for (const k of cross > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
      pos.push(p[k][0], Y, p[k][1]);
      uv.push(...t[k]);
      col.push(c.r, c.g, c.b, a[k]);
    }
  };
  const blob = (x, z, w, d, hex, alpha, a = rnd() * Math.PI) => {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + (i * w * c - j * d * s) / 2, z + (i * w * s + j * d * c) / 2]), 'dust', hex, alpha);
  };

  // Manchas en la arena, que rompen la repetición
  for (let i = 0; i < 70; i++) {
    const x = (rnd() * 2 - 1) * 112;
    const z = (rnd() * 2 - 1) * 112;
    if (zoneAt(x, z) === 'sand') blob(x, z, 8 + rnd() * 12, 5 + rnd() * 8, rnd() < 0.5 ? '#b98a55' : '#f3d9ab', 0.4);
  }

  // Pasos peatonales: en las puntas de las calles y en los cruces con el callejón
  const bars = (x, z, len, alongX) => {
    const [hx, hz] = alongX ? [1.3, 0.25] : [0.25, 1.3];
    for (let k = -len / 2 + 0.5; k <= len / 2 - 0.4; k += 1) {
      const [cx, cz] = alongX ? [x, z + k] : [x + k, z];
      quad([[cx - hx, cz - hz], [cx + hx, cz - hz], [cx + hx, cz + hz], [cx - hx, cz + hz]], 'paint', '#f2efe6', 0.95);
    }
  };
  for (const s of [-1, 1]) {
    for (const x of [-71, -10.8, 10.8, 71]) bars(x, s * G.streetZ, G.streetW, true);
    bars(0, s * (S_IN - 1.9), G.laneW, false);
  }

  // Huellas de llantas: una vuelta al pueblo por dentro de la reja, los óvalos de las bases y las que vienen de fuera
  const trail = (pts, alpha, closed = false) => {
    const n = pts.length;
    const w = 1.9;
    const side = pts.map((_, i) => {
      const a = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
      const b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(-(b[1] - a[1]) / l) * (w / 2), ((b[0] - a[0]) / l) * (w / 2)];
    });
    const on = (r) => (zoneAt(r[0], r[1]) === 'sand' ? alpha : 0); // en lo duro no se marcan
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n;
      const [p, q, m, k] = [pts[i], pts[j], side[i], side[j]];
      const [a0, a1] = [on(p), on(q)];
      if (a0 + a1 === 0) continue;
      quad([[p[0] - m[0], p[1] - m[1]], [q[0] - k[0], q[1] - k[1]], [q[0] + k[0], q[1] + k[1]], [p[0] + m[0], p[1] + m[1]]], 'tread', '#8a5f35', [a0, a1, a1, a0]);
    }
  };
  /** Óvalo (superelipse) con un poco de temblor, en tramos de unos 2 m. */
  const loop = (cx, cz, rx, rz, pow, shake, f) => {
    const e = (v) => Math.sign(v) * Math.abs(v) ** (2 / pow);
    const raw = Array.from({ length: 1200 }, (_, i) => {
      const a = (i / 1200) * Math.PI * 2;
      const r = 1 + shake * Math.sin(a * f + cx);
      return [cx + rx * e(Math.cos(a)) * r, cz + rz * e(Math.sin(a)) * r];
    });
    const out = [raw[0]];
    for (const p of raw) if (Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 2) out.push(p);
    return out;
  };
  trail(loop(0, 0, 74.6, 75, 9, 0.006, 11), 0.5, true);
  trail(loop(0, 0, 73.4, 73.6, 7, 0.01, 7), 0.32, true);
  for (const s of [-1, 1]) {
    for (const x of [-34, 34]) trail(loop(x, s * 65.5, 17, 7.2, 2.6, 0.02, 3), 0.45, true);
    for (const k of [-1, 0, 1]) {
      trail(Array.from({ length: 34 }, (_, i) => [s * (10 + k * 2.4) + Math.sin(i * 0.22 + k) * (1.5 + i * 0.1), s * (70 + i * 1.6)]), 0.4 - Math.abs(k) * 0.1);
    }
  }

  // Polvo acumulado contra las aceras, en las puntas de las calles y al borde de los jardines
  const DUST = '#dcb782';
  for (const s of [-1, 1]) {
    for (let x = -78; x < 78; x += 5.5) {
      if (rnd() < 0.75) blob(x + rnd() * 4, s * (S_OUT - 0.2 + rnd() * 0.9), 4 + rnd() * 4, 1.4 + rnd() * 1.4, DUST, 0.6, (rnd() - 0.5) * 0.3);
      if (rnd() < 0.6) blob(x + rnd() * 4, s * (S_IN + 0.2 - rnd() * 0.9), 4 + rnd() * 3, 1.2 + rnd(), DUST, 0.5, (rnd() - 0.5) * 0.3);
      if (rnd() < 0.7) blob(x + rnd() * 4, s * (G.lawnBackZ + rnd() * 0.6), 4 + rnd() * 4, 1.2 + rnd() * 1.4, DUST, 0.75, (rnd() - 0.5) * 0.3);
    }
    for (const e of [-1, 1]) for (let k = 0; k < 6; k++) blob(e * (76 + rnd() * 10), s * (S_IN + rnd() * G.streetW), 5 + rnd() * 6, 3 + rnd() * 3, DUST, 0.7);
  }
  for (const sx of G.slotX) {
    for (const e of [-1, 1]) {
      for (let z = -50; z <= 50; z += 6) {
        const x = sx + e * G.lotHalfW;
        if (zoneAt(x + e * 0.5, z) === 'sand' && rnd() < 0.6) blob(x, z + rnd() * 3, 3 + rnd() * 3, 1 + rnd(), DUST, 0.7, Math.PI / 2 + (rnd() - 0.5) * 0.3);
      }
    }
  }

  // Sombra de contacto alrededor de las casas, las cercas, las materas y los objetos
  const dark = '#17120c';
  for (const c of map.colliders.allColliders) {
    if (c.type !== 'box' || (c.tag !== 'scenario_house' && c.tag !== 'scenario_prop') || c.minY > PUEBLO_GROUND_Y + 0.1) continue;
    const big = c.tag === 'scenario_house';
    const r = big ? 1.1 : Math.min(0.45, 0.15 + (c.maxX - c.minX) * 0.2);
    const k = big ? 0.5 : 0.38;
    const [x0, x1, z0, z1] = [c.minX, c.maxX, c.minZ, c.maxZ];
    quad([[x0, z0], [x1, z0], [x1 + r, z0 - r], [x0 - r, z0 - r]], 'flat', dark, [k, k, 0, 0]);
    quad([[x0, z1], [x1, z1], [x1 + r, z1 + r], [x0 - r, z1 + r]], 'flat', dark, [k, k, 0, 0]);
    quad([[x0, z0], [x0, z1], [x0 - r, z1 + r], [x0 - r, z0 - r]], 'flat', dark, [k, k, 0, 0]);
    quad([[x1, z0], [x1, z1], [x1 + r, z1 + r], [x1 + r, z0 - r]], 'flat', dark, [k, k, 0, 0]);
    if (!big) quad([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], 'flat', dark, k);
  }
  return flatGeometry(pos, uv, col, 4);
}

/** Rocas rojas del desierto, fuera de la reja (nadie llega: sin choque). @param {import('./puebloModels.js').Soup} soup */
export function drawRocks(soup) {
  const rnd = random(41);
  const base = new THREE.IcosahedronGeometry(1, 1);
  const P = base.attributes.position;
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rnd() * 0.15;
    const r = 95 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) + rnd() * 22;
    const [cx, cz] = [Math.cos(a) * r, Math.sin(a) * r];
    const big = i % 4 === 0;
    for (let k = 0; k < (big ? 3 : 2); k++) {
      const s = (big ? 3.4 : 1.3) * (0.5 + rnd() * 0.6) * (k ? 0.5 : 1);
      const [ox, oz, turn] = [cx + (k ? (rnd() - 0.5) * 7 : 0), cz + (k ? (rnd() - 0.5) * 7 : 0), rnd() * 6];
      const tone = tint(['#b4643c', '#a5563a', '#c07a4c'][(i + k) % 3]);
      for (let t = 0; t < P.count; t += 3) {
        for (let q = 0; q < 3; q++) {
          v[q].fromBufferAttribute(P, t + q);
          const h = Math.sin(v[q].x * 12.9 + v[q].y * 7.7 + v[q].z * 17.3 + i * 3.1 + k) * 0.5 + 0.5;
          v[q].multiplyScalar(0.75 + h * 0.4);
          v[q].y = Math.min(v[q].y, 0.62) * 0.85; // cima plana
          v[q].applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn).multiplyScalar(s);
          v[q].x += ox;
          v[q].y += PUEBLO_GROUND_Y + s * 0.15;
          v[q].z += oz;
        }
        soup.tri(v[0], v[1], v[2], tone, 0.9 + rnd() * 0.2);
      }
    }
  }
  base.dispose();
}
