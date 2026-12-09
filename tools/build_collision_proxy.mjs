// tools/build_collision_proxy.mjs
// Genera shared/map/eraCollisionProxy.data.js: las cajas de colisión para el MOVIMIENTO de cada edificación de época,
// a partir de su GLB en client/assets/models/structures (misma normalización que el cliente). Ejecutar de nuevo
// cuando cambie un modelo: npm run build:collision. test/eraCollisionProxy.test.js avisa si los datos no coinciden
// con los GLB actuales.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ERA_PROXY_PARTS, ERA_STRUCTURE_MODELS } from '../shared/map/eraStructures.js';
import { readGlbTriangles, normalizeLikeCocoraTemplate, simplifyForCollision, ensureGlbDecoder } from '../shared/physics/glbMesh.js';

await ensureGlbDecoder();
import { buildCollisionProxy } from '../shared/physics/collisionProxy.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Celda de 25 cm, niveles de 15 cm y huecos verticales de hasta 30 cm rellenos (marcos, molduras)
export const PROXY_GRID = Object.freeze({ cell: 0.25, yStep: 0.15, gap: 2 });
// Misma simplificación que la malla de Rapier (shared/physics/rapierWorld.js, ERA_COLLISION_CELL)
const SIMPLIFY_CELL = 0.12;

/** Alto (m) de cada cilindro del follaje y margen (m) que se deja libre por dentro de los peldaños. */
const CYL_SLICE = 2;
const CYL_STAIR_GAP = 0.9;

/**
 * Pila de cilindros por dentro de la silueta de `body` (follaje y tronco) alrededor del eje (ax, az), sin llegar a los
 * peldaños de `solid` (sus caras que miran hacia arriba). Devuelve [cx, cz, y0, y1, r, ...].
 */
function foliageCylinders(body, ax, az, solid) {
  const radial = (P, i) => Math.hypot(P[i * 3] - ax, P[i * 3 + 2] - az);
  const top = body.max[1];
  const slices = Math.ceil(top / CYL_SLICE);
  const radii = Array.from({ length: slices }, () => []);
  const B = body.positions;
  for (let i = 0; i < B.length / 3; i++) {
    const k = Math.floor(B[i * 3 + 1] / CYL_SLICE);
    if (k >= 0 && k < slices) radii[k].push(radial(B, i));
  }
  // Lo más adentro que llega un peldaño (caras hacia arriba) en cada tramo (con 1,8 m de cabeza por encima)
  const inner = new Array(slices).fill(Infinity);
  const S = solid.positions;
  const I = solid.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3;
    const b = I[t + 1] * 3;
    const c = I[t + 2] * 3;
    const ux = S[b] - S[a], uy = S[b + 1] - S[a + 1], uz = S[b + 2] - S[a + 2];
    const vx = S[c] - S[a], vy = S[c + 1] - S[a + 1], vz = S[c + 2] - S[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 0) || Math.abs(ny / len) < 0.7) continue;
    for (const v of [I[t], I[t + 1], I[t + 2]]) {
      const y = S[v * 3 + 1];
      const r = radial(S, v);
      for (let k = Math.floor((y - 0.2) / CYL_SLICE); k <= Math.floor((y + 1.9) / CYL_SLICE); k++) {
        if (k >= 0 && k < slices) inner[k] = Math.min(inner[k], r);
      }
    }
  }
  const out = [];
  for (let k = 0; k < slices; k++) {
    const rs = radii[k].sort((p, q) => p - q);
    if (rs.length < 8) continue;
    // Silueta "llena" del tramo (el 60 % de los vértices quedan dentro), sin tocar los peldaños
    let r = rs[Math.floor(rs.length * 0.6)] * 0.9;
    r = Math.min(r, inner[k] - CYL_STAIR_GAP);
    if (!(r > 0.4)) continue;
    out.push(+ax.toFixed(3), +az.toFixed(3), +(k * CYL_SLICE).toFixed(3), +Math.min(top, (k + 1) * CYL_SLICE).toFixed(3), +r.toFixed(3));
  }
  return out;
}

/** Subida máxima (m) entre peldaños del proxy: por debajo de lo que sube el jugador caminando (maxStepHeight 0,45). */
const TREAD_MAX_RISE = 0.42;

/** Centro (x, z) de una malla. */
function axisOf(mesh) {
  let ax = 0;
  let az = 0;
  const n = mesh.positions.length / 3;
  for (let i = 0; i < n; i++) {
    ax += mesh.positions[i * 3];
    az += mesh.positions[i * 3 + 2];
  }
  return [ax / (n || 1), az / (n || 1)];
}

/**
 * Peldaños de una escalera en espiral: las caras que miran hacia arriba se agrupan por peldaño (misma altura y a menos
 * de 2,5 m) y cada grupo se vuelve una caja orientada con su eje X hacia afuera del eje del árbol (ax, az).
 * Devuelve [cx, cz, yaw, hx, hz, yTop, ...]; las alturas se ajustan para que ninguna subida pase de TREAD_MAX_RISE y
 * cada escalera sigue hasta `floorTop` (el piso de arriba).
 */
function spiralTreads(stairs, ax, az, floorTop = NaN) {
  const P = stairs.positions;
  const I = stairs.indices;
  /** @type {Array<{ y: number, x: number, z: number, verts: number[] }>} */
  const faces = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3;
    const b = I[t + 1] * 3;
    const c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 1e-9) || ny / len < 0.9) continue;
    faces.push({ y: (P[a + 1] + P[b + 1] + P[c + 1]) / 3, x: (P[a] + P[b] + P[c]) / 3, z: (P[a + 2] + P[b + 2] + P[c + 2]) / 3, verts: [a, b, c] });
  }
  /** @type {Array<{ y: number, x: number, z: number, verts: number[], n: number }>} */
  const groups = [];
  for (const f of faces) {
    const g = groups.find((q) => Math.abs(q.y - f.y) < 0.06 && Math.hypot(q.x - f.x, q.z - f.z) < 2.5);
    if (g) {
      g.x = (g.x * g.n + f.x) / (g.n + 1);
      g.z = (g.z * g.n + f.z) / (g.n + 1);
      g.y = Math.max(g.y, f.y);
      g.verts.push(...f.verts);
      g.n++;
    } else groups.push({ ...f, verts: [...f.verts], n: 1 });
  }
  // Trozos de un mismo peldaño (la nieve o el borde quedan a otra altura): se juntan
  for (let i = 0; i < groups.length; i++) {
    for (let j = groups.length - 1; j > i; j--) {
      const a = groups[i];
      const b = groups[j];
      if (Math.abs(a.y - b.y) < 0.2 && Math.hypot(a.x - b.x, a.z - b.z) < 1.2) {
        a.x = (a.x * a.n + b.x * b.n) / (a.n + b.n);
        a.z = (a.z * a.n + b.z * b.n) / (a.n + b.n);
        a.y = Math.max(a.y, b.y);
        a.verts.push(...b.verts);
        a.n += b.n;
        groups.splice(j, 1);
      }
    }
  }
  const treads = [];
  for (const g of groups) {
    const r = Math.hypot(g.x - ax, g.z - az) || 1;
    const ux = (g.x - ax) / r;
    const uz = (g.z - az) / r;
    // Extensión a lo largo del radio (u) y de la tangente (v)
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const k of g.verts) {
      const dx = P[k] - g.x;
      const dz = P[k + 2] - g.z;
      const u = dx * ux + dz * uz;
      const v = -dx * uz + dz * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u);
      v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const hx = (u1 - u0) / 2;
    const hz = (v1 - v0) / 2;
    if (hx < 0.3 || hz < 0.15) continue; // remates y bordes, no peldaños
    const cu = (u0 + u1) / 2;
    const cv = (v0 + v1) / 2;
    treads.push({ x: g.x + ux * cu - uz * cv, z: g.z + uz * cu + ux * cv, yaw: Math.atan2(-uz, ux), hx, hz, y: g.y });
  }
  // Cada escalera: cadena de peldaños (el siguiente es el más cercano un poco más alto). Ninguna subida mayor que
  // TREAD_MAX_RISE: los peldaños de más abajo de la cadena se suben lo justo (unos centímetros)
  treads.sort((p, q) => p.y - q.y);
  const used = new Set();
  for (const start of treads) {
    if (used.has(start)) continue;
    const chain = [start];
    used.add(start);
    for (;;) {
      const cur = chain[chain.length - 1];
      let best = null;
      let bestD = 5;
      for (const t of treads) {
        if (used.has(t) || t.y < cur.y - 0.01 || t.y - cur.y > 3.3) continue;
        const d = Math.hypot(t.x - cur.x, t.z - cur.z);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      if (!best) break;
      used.add(best);
      chain.push(best);
    }
    // Peldaños que la simplificación del modelo dejó sin cara de pisar: se rellenan entre sus vecinos
    for (let i = chain.length - 2; i >= 0; i--) {
      const a = chain[i];
      const b = chain[i + 1];
      const n = Math.ceil((b.y - a.y) / TREAD_MAX_RISE) - 1;
      for (let k = n; k >= 1; k--) {
        const f = k / (n + 1);
        const fill = {
          x: a.x + (b.x - a.x) * f,
          z: a.z + (b.z - a.z) * f,
          yaw: a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * f,
          hx: Math.min(a.hx, b.hx),
          hz: Math.max(a.hz, b.hz),
          y: a.y + (b.y - a.y) * f
        };
        chain.splice(i + 1, 0, fill);
        treads.push(fill);
        used.add(fill);
      }
    }
    for (let i = chain.length - 2; i >= 0; i--) chain[i].y = Math.max(chain[i].y, chain[i + 1].y - TREAD_MAX_RISE);
    // Llegada: la espiral sigue, con el mismo paso, hasta la altura del piso de arriba (la plataforma de la copa); en el
    // modelo simplificado queda un hueco entre el último peldaño y los escalones de llegada
    if (chain.length > 20 && Number.isFinite(floorTop)) {
      const a = chain[chain.length - 2];
      const b = chain[chain.length - 1];
      const ra = Math.hypot(a.x - ax, a.z - az);
      const rb = Math.hypot(b.x - ax, b.z - az);
      const angA = Math.atan2(a.z - az, a.x - ax);
      const angB = Math.atan2(b.z - az, b.x - ax);
      const dAng = Math.atan2(Math.sin(angB - angA), Math.cos(angB - angA));
      const rise = Math.min(TREAD_MAX_RISE, Math.max(0.2, b.y - a.y));
      let last = b;
      for (let k = 1; k <= 6 && last.y < floorTop - 0.05; k++) {
        const ang = angB + dAng * k;
        const r = (ra + rb) / 2;
        const t = {
          x: ax + Math.cos(ang) * r,
          z: az + Math.sin(ang) * r,
          yaw: Math.atan2(-Math.sin(ang), Math.cos(ang)),
          hx: b.hx,
          hz: Math.max(b.hz, (r * Math.abs(dAng)) / 2 + 0.1),
          y: Math.min(floorTop, last.y + rise)
        };
        treads.push(t);
        last = t;
      }
    }
  }
  return treads.flatMap((t) => [t.x, t.z, t.yaw, t.hx, t.hz, t.y].map((v) => +v.toFixed(3)));
}

/** Raíces: celdas de ROOT_CELL m y altura máxima (m sobre el piso del modelo) de su parte de abajo que se registra. */
const ROOT_CELL = 1;
const ROOT_MAX_UNDER = 1.6;

/**
 * Cama de raíces: en celdas de ROOT_CELL m, la parte más baja de las raíces, donde queda a menos de ROOT_MAX_UNDER m
 * del piso del modelo (`groundY`). Devuelve [x, z, yAbajo, ...] en el espacio del modelo.
 */
function rootBed(roots, groundY) {
  const P = roots.positions;
  const bins = new Map();
  for (let i = 0; i < P.length; i += 3) {
    const k = `${Math.round(P[i] / ROOT_CELL)},${Math.round(P[i + 2] / ROOT_CELL)}`;
    const y = P[i + 1];
    if (!(bins.get(k) <= y)) bins.set(k, y);
  }
  const out = [];
  for (const [k, y] of bins) {
    if (y - groundY > ROOT_MAX_UNDER) continue;
    const [bx, bz] = k.split(',').map(Number);
    out.push(bx * ROOT_CELL, bz * ROOT_CELL, +y.toFixed(2));
  }
  return out;
}

/**
 * Huecos de escalera: sobre cada peldaño que tiene un piso (`boxes`) a la altura de la cabeza (el paseo de la copa pasa
 * encima de los últimos peldaños con 1,5-2 m libres), se recorta de la colisión la caja del peldaño hasta TREAD_HEADROOM
 * m por encima. Solo ese hueco: el resto del piso queda entero. Devuelve [x0, x1, y0, y1, z0, z1, ...] en el espacio del
 * modelo (los resta placeProxyWithCarves).
 */
const STAIRWELL_MARGIN = 0.6;
function stairwellCarves(boxes, treads) {
  const { cell, yStep } = PROXY_GRID;
  const out = [];
  for (let t = 0; t < treads.length; t += 6) {
    const [tx, tz, yaw, hx, hz, top] = treads.slice(t, t + 6);
    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    // Con el ancho del jugador (radio ~0,4 m) y un poco más
    const ex = c * hx + s * hz + STAIRWELL_MARGIN;
    const ez = s * hx + c * hz + STAIRWELL_MARGIN;
    let blocked = false;
    for (let i = 0; i < boxes.length && !blocked; i += 6) {
      const y0 = boxes[i + 2] * yStep;
      if (y0 <= top + 0.05 || y0 >= top + TREAD_HEADROOM) continue;
      blocked = (boxes[i + 1] + 1) * cell > tx - ex && boxes[i] * cell < tx + ex && (boxes[i + 5] + 1) * cell > tz - ez && boxes[i + 4] * cell < tz + ez;
    }
    // Hasta la cabeza de quien ya subió al peldaño siguiente (si no, queda una lámina del piso a la altura de la cabeza)
    if (blocked) out.push(...[tx - ex, tx + ex, top + 0.05, top + TREAD_HEADROOM + TREAD_MAX_RISE + 0.1, tz - ez, tz + ez].map((v) => +v.toFixed(3)));
  }
  return out;
}

/**
 * Grietas de los pisos: las celdas vacías (de la rejilla del proxy) que tienen piso a los dos lados (a menos de
 * CRACK_CELLS celdas, en X o en Z) casi a la misma altura se tapan con una losa delgada. La voxelización deja ranuras
 * de 25-50 cm entre piezas que en el modelo se tocan (la plataforma de la copa y su anillo, por ejemplo).
 * @param {number[]} boxes cajas del proxy (celdas)
 * @returns {number[]} cajas nuevas (celdas)
 */
const CRACK_CELLS = 3;
function fillFloorCracks(boxes) {
  // Tope de los pisos delgados por columna
  const top = new Map();
  const key = (ix, iz) => ix * 65536 + iz;
  for (let i = 0; i < boxes.length; i += 6) {
    if ((boxes[i + 3] - boxes[i + 2] + 1) * PROXY_GRID.yStep > 0.8) continue;
    for (let ix = boxes[i]; ix <= boxes[i + 1]; ix++) {
      for (let iz = boxes[i + 4]; iz <= boxes[i + 5]; iz++) {
        const k = key(ix, iz);
        top.set(k, Math.max(top.get(k) ?? -Infinity, boxes[i + 3]));
      }
    }
  }
  const out = [];
  const near = (ix, iz, dx, dz) => {
    for (let s = 1; s <= CRACK_CELLS; s++) {
      const v = top.get(key(ix + dx * s, iz + dz * s));
      if (v !== undefined) return v;
    }
    return undefined;
  };
  const seen = new Set();
  for (const k of top.keys()) {
    const ix = Math.floor(k / 65536);
    const iz = k - ix * 65536;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cx = ix + dx;
      const cz = iz + dz;
      const ck = key(cx, cz);
      if (top.has(ck) || seen.has(ck)) continue;
      // Piso a los dos lados de la celda vacía, en X o en Z, casi a la misma altura (≤ 4 niveles: 60 cm)
      for (const [ax, az] of [[1, 0], [0, 1]]) {
        const a = near(cx, cz, ax, az);
        const b = near(cx, cz, -ax, -az);
        if (a === undefined || b === undefined || Math.abs(a - b) > 4) continue;
        const y = Math.min(a, b);
        out.push(cx, cx, y, y, cz, cz);
        seen.add(ck);
        break;
      }
    }
  }
  return out;
}

/** Baranda circular: tramos de RAIL_STEP_DEG grados y grosor (m) de la pared. */
const RAIL_STEP_DEG = 2;
const RAIL_HALF = 0.1;
/** Alto mínimo (m) de la pared de la baranda, hacia abajo desde el pasamanos. */
const RAIL_MIN_HEIGHT = 1.4;
/** Alto (m) que la pared de la baranda sube por encima del pasamanos. */
const RAIL_ABOVE = 2.2;

/**
 * Baranda circular (la de la copa del árbol): el radio donde se juntan sus vértices (el más alejado del centro con
 * muchos) y, en cada tramo de RAIL_STEP_DEG grados donde hay baranda a ese radio, una pared delgada de su alto.
 * Devuelve [cx, cz, yaw, hx, hz, y0, y1, ...] (el eje local X de cada pared es radial).
 */
function ringRailWalls(rail) {
  const P = rail.positions;
  const n = P.length / 3;
  if (!n) return [];
  let ax = 0;
  let az = 0;
  for (let i = 0; i < n; i++) {
    ax += P[i * 3];
    az += P[i * 3 + 2];
  }
  ax /= n;
  az /= n;
  // Radio de la baranda: el de la mayoría de los vértices (cada 0,25 m)
  const hist = new Map();
  for (let i = 0; i < n; i++) {
    const k = Math.round(Math.hypot(P[i * 3] - ax, P[i * 3 + 2] - az) * 4);
    hist.set(k, (hist.get(k) || 0) + 1);
  }
  let best = 0;
  let bestN = 0;
  for (const [k, c] of hist) if (c > bestN) [best, bestN] = [k, c];
  const R = best / 4;
  const bins = Math.round(360 / RAIL_STEP_DEG);
  const lo = new Array(bins).fill(Infinity);
  const hi = new Array(bins).fill(-Infinity);
  // Radio propio de cada tramo (la baranda no es un círculo perfecto)
  const rSum = new Array(bins).fill(0);
  const rN = new Array(bins).fill(0);
  // Se muestrean las superficies (no solo los vértices: un pasamanos largo no tiene vértices en medio)
  const I = rail.indices;
  for (let t = 0; t < I.length; t += 3) {
    for (let f = 0; f <= 1; f += 0.25) {
      for (let g = 0; g <= 1 - f + 1e-9; g += 0.25) {
        const w = 1 - f - g;
        const x = P[I[t] * 3] * w + P[I[t + 1] * 3] * f + P[I[t + 2] * 3] * g - ax;
        const y = P[I[t] * 3 + 1] * w + P[I[t + 1] * 3 + 1] * f + P[I[t + 2] * 3 + 1] * g;
        const z = P[I[t] * 3 + 2] * w + P[I[t + 1] * 3 + 2] * f + P[I[t + 2] * 3 + 2] * g - az;
        const r = Math.hypot(x, z);
        if (Math.abs(r - R) > 1.5) continue;
        const b = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * bins) % bins;
        lo[b] = Math.min(lo[b], y);
        hi[b] = Math.max(hi[b], y);
        rSum[b] += r;
        rN[b]++;
      }
    }
  }
  // Tramos sin vértices entre dos con baranda (barras largas sin vértices en medio) también son baranda
  const has = lo.map((v) => Number.isFinite(v));
  for (let b = 0; b < bins; b++) {
    if (has[b]) continue;
    for (const span of [1, 2, 3]) {
      const l = (b - span + bins) % bins;
      const r = (b + span) % bins;
      if (has[l] && has[r]) {
        lo[b] = Math.min(lo[l], lo[r]);
        hi[b] = Math.max(hi[l], hi[r]);
        rSum[b] = rSum[l] / rN[l] + rSum[r] / rN[r];
        rN[b] = 2;
        break;
      }
    }
  }
  const out = [];
  const arc = ((Math.PI * 2) / bins / 2) * 1.08;
  for (let b = 0; b < bins; b++) {
    if (!Number.isFinite(lo[b]) || hi[b] - lo[b] < 0.4) continue;
    const a = ((b + 0.5) / bins) * Math.PI * 2 - Math.PI;
    const Rb = rN[b] ? rSum[b] / rN[b] : R;
    // Desde el piso (sin hueco por debajo, por donde se pasaría tirado) hasta el pasamanos
    const y0 = Math.min(lo[b], hi[b] - RAIL_MIN_HEIGHT);
    // Y por encima del pasamanos RAIL_ABOVE m más (invisible): desde una banca o un adorno junto a la baranda no se
    // la puede pasar subiéndose encima
    out.push(...[ax + Math.cos(a) * Rb, az + Math.sin(a) * Rb, Math.atan2(-Math.sin(a), Math.cos(a)), RAIL_HALF, arc * Rb, y0, hi[b] + RAIL_ABOVE].map((v) => +v.toFixed(3)));
  }
  return out;
}

/** Espacio libre (m) sobre cada peldaño: el alto del jugador y un poco más. */
const TREAD_HEADROOM = 2.1;

/**
 * Quita las cajas del proxy que quedan sobre un peldaño a la altura de la cabeza (el borde de la plataforma de la copa
 * por donde llega cada escalera): si no, el jugador choca al subir los últimos peldaños.
 */
function clearHeadroom(boxes, treads) {
  const { cell, yStep } = PROXY_GRID;
  const keep = [];
  for (let i = 0; i < boxes.length; i += 6) {
    const x0 = boxes[i] * cell, x1 = (boxes[i + 1] + 1) * cell;
    const y0 = boxes[i + 2] * yStep;
    const z0 = boxes[i + 4] * cell, z1 = (boxes[i + 5] + 1) * cell;
    let blocks = false;
    for (let t = 0; t < treads.length && !blocks; t += 6) {
      const [tx, tz, , hx, hz, top] = treads.slice(t, t + 6);
      const reach = Math.hypot(hx, hz) + 0.3;
      blocks = y0 > top + 0.05 && y0 < top + TREAD_HEADROOM && x1 > tx - reach && x0 < tx + reach && z1 > tz - reach && z0 < tz + reach;
    }
    if (!blocks) keep.push(...boxes.slice(i, i + 6));
  }
  return keep;
}

const models = {};
let total = 0;
for (const [key, spec] of Object.entries(ERA_STRUCTURE_MODELS)) {
  const bytes = await fs.readFile(path.join(ROOT, 'client/assets/models/structures', `${key}.glb`));
  const parts = /** @type {Record<string, { solid: RegExp, cylinders: RegExp }>} */ (ERA_PROXY_PARTS)[key];
  const read = (filter) => normalizeLikeCocoraTemplate(readGlbTriangles(bytes, filter ? (n, g) => filter.test(n) || filter.test(g) : null), spec.size);
  const solid = read(parts?.solid);
  const mesh = simplifyForCollision(solid, SIMPLIFY_CELL);
  let boxes = buildCollisionProxy(mesh, PROXY_GRID);
  // Pisos de las partes del árbol: sin grietas entre piezas que en el modelo se tocan
  if (parts) boxes = [...boxes, ...fillFloorCracks(boxes)];
  const entry = { glb: crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16), boxes };
  if (parts?.cylinders || parts?.treads) {
    const [ax, az] = axisOf(read(/^Tronco_central$/));
    const stairs = parts.treads ? read(parts.treads) : solid;
    if (parts.treads) {
      // (los recortes sobre los peldaños se calculan abajo, cuando ya están los peldaños)
      // Piso de arriba: el tope más alto de los pisos (solid) que quedan a menos de 1,5 m sobre el final de la escalera
      let stairTop = -Infinity;
      for (let i = 1; i < stairs.positions.length; i += 3) stairTop = Math.max(stairTop, stairs.positions[i]);
      let floorTop = NaN;
      for (let i = 0; i < boxes.length; i += 6) {
        const top = (boxes[i + 3] + 1) * PROXY_GRID.yStep;
        if (top > stairTop - 0.5 && top < stairTop + 1.5 && !(top <= floorTop)) floorTop = top;
      }
      entry.treads = spiralTreads(stairs, ax, az, floorTop);
      entry.carves = stairwellCarves(boxes, entry.treads);
    }
    if (parts.cylinders) entry.cylinders = foliageCylinders(read(parts.cylinders), ax, az, parts.treads ? stairs : solid);
  }
  if (parts?.rails) {
    // Barandales: cajas, sin las que quedan sobre un peldaño a la altura de la cabeza
    const rails = buildCollisionProxy(simplifyForCollision(read(parts.rails), SIMPLIFY_CELL), PROXY_GRID);
    entry.boxes = [...entry.boxes, ...(entry.treads ? clearHeadroom(rails, entry.treads) : rails)];
  }
  if (parts?.ringRails) entry.walls = ringRailWalls(read(parts.ringRails));
  if (parts?.props) {
    // Adornos: cajas sólidas (Papá Noel, regalos, letrero...)
    const props = buildCollisionProxy(simplifyForCollision(read(parts.props), SIMPLIFY_CELL), PROXY_GRID);
    entry.boxes = [...entry.boxes, ...(entry.treads ? clearHeadroom(props, entry.treads) : props)];
    console.log(`  ${key}: ${props.length / 6} cajas de adornos`);
  }
  if (parts?.roots) entry.roots = rootBed(read(parts.roots), (spec.ground ?? 0) * (spec.size / Math.max(...spec.dims)));
  models[key] = entry;
  total += boxes.length / 6;
  const extra = [entry.treads && `${entry.treads.length / 6} peldaños`, entry.cylinders && `${entry.cylinders.length / 5} cilindros`].filter(Boolean);
  console.log(`${key.padEnd(14)} ${String(boxes.length / 6).padStart(5)} cajas${extra.length ? ` + ${extra.join(' y ')}` : ''}`);
}

const lines = [
  '// shared/map/eraCollisionProxy.data.js',
  '// GENERADO por tools/build_collision_proxy.mjs (npm run build:collision). No editar a mano.',
  '// Cajas de colisión para el movimiento de cada edificación de época: [ix0, ix1, iy0, iy1, iz0, iz1, ...] en celdas',
  '// de `cell` m y niveles de `yStep` m, en el espacio normalizado del modelo (ver shared/physics/collisionProxy.js).',
  '// `glb`: huella del archivo de origen; test/eraCollisionProxy.test.js comprueba que siga coincidiendo.',
  '// Solo modelos de ERA_PROXY_PARTS (el árbol de Navidad): `treads` = peldaños [cx, cz, yaw, hx, hz, yTop, ...] y',
  '// `cylinders` = follaje [cx, cz, y0, y1, r, ...] y `roots` = raíces cerca del piso [x, z, yAbajo, ...], en metros.',
  '// @ts-check',
  '',
  '/** @type {Readonly<{ cell: number, yStep: number, gap: number, models: Record<string, { glb: string, boxes: number[], treads?: number[], cylinders?: number[], roots?: number[], carves?: number[], walls?: number[] }> }>} */',
  'export const ERA_COLLISION_PROXY = Object.freeze({',
  `  cell: ${PROXY_GRID.cell},`,
  `  yStep: ${PROXY_GRID.yStep},`,
  `  gap: ${PROXY_GRID.gap},`,
  '  models: {'
];
const keys = Object.keys(models);
keys.forEach((key, i) => {
  const cyl = (models[key].treads ? `, treads: [${models[key].treads.join(',')}]` : '') +
    (models[key].cylinders ? `, cylinders: [${models[key].cylinders.join(',')}]` : '') +
    (models[key].roots ? `, roots: [${models[key].roots.join(',')}]` : '') +
    (models[key].carves?.length ? `, carves: [${models[key].carves.join(',')}]` : '') +
    (models[key].walls?.length ? `, walls: [${models[key].walls.join(',')}]` : '');
  lines.push(`    ${key}: { glb: '${models[key].glb}', boxes: [${models[key].boxes.join(',')}]${cyl} }${i < keys.length - 1 ? ',' : ''}`);
});
lines.push('  }', '});', '');
await fs.writeFile(path.join(ROOT, 'shared/map/eraCollisionProxy.data.js'), lines.join('\n'));
console.log(`total: ${total} cajas -> shared/map/eraCollisionProxy.data.js`);
