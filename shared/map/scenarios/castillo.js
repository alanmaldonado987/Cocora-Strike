// shared/map/scenarios/castillo.js
// Escenario «Castillo San Felipe»: la fortaleza de Cartagena de Indias sobre el cerro de San Lázaro. La planta (predio,
// murallas y plataformas) sale de OpenStreetMap (castillo.data.js); las alturas, rampas y cobertura están puestas aquí.
//
// Todo el castillo es terreno: una rejilla de alturas de 50 cm (plataformas escalonadas, murallas en talud, pretiles y
// rampas) que el jugador pisa y contra la que choca como contra un barranco (playerController: maxStepHeight y
// maxWalkableSlope). Encima van pocos objetos con caja o cilindro: garitas, cañones, cobertura, plantas y el monumento.
// El dibujo sale de las mismas medidas (tools/bake_castillo.mjs -> scenarios/castillo_san_felipe/castillo_san_felipe.glb):
// si cambias una altura, una rampa o un objeto aquí, vuelve a correr `npm run castillo`.
//
// Planta en [x, n] (x al este, n al norte); en el mundo z = −n. La distribución es fija; la semilla solo cambia el botín.

import { CELL_SIZE, GRID_SIZE, MOVEMENT_CONFIG, SURFACE, WATER_LEVEL, WORLD_HALF } from '../../config.js';
import { createRNG } from '../../math.js';
import { datan2, dcos, dsin, dtan } from '../../detMath.js';
import { natureTrunk } from '../natureColliders.js';
import { CASTILLO_RINGS } from './castillo.data.js';
import { scenarioGrids, scenarioIndexes, addBoundaryWalls, lootFromSpots, assembleScenario, scenarioStorm } from './scenarioBase.js';

/** Altura de la calle (m): por encima del mar del escenario (WATER_LEVEL). */
export const CASTILLO_Y = 16;
/** Medio lado del área jugable (m): el predio del castillo y un borde de calle. */
export const CASTILLO_HALF = Object.freeze({ x: 116, z: 170 });
/** Medio lado del suelo que se dibuja (m); más allá, el mar. */
export const CASTILLO_GROUND_HALF = 210;
/**
 * Lado de los trozos en que va partido el modelo (m): con 240 son los cuatro cuadrantes alrededor del centro. Medido con
 * tools/perf/mapa_fps.mjs en una Intel UHD 620, sin tope de fotogramas, en la peor vista: 80 m (32 trozos) daba 85 FPS;
 * cuatro cuadrantes, 125; un solo trozo, 127 pero más triángulos por fotograma. Ahí pesan las llamadas de dibujo.
 */
export const CASTILLO_CHUNK = 240;
/** Alturas sobre la calle (m): pie de la muralla y cada plataforma. */
export const CASTILLO_H = Object.freeze({ hill: 6, t1: 14, orange: 19, teal: 19.5, purple: 24.5, bonete: 33.5, block: 17.6 });
/** Talud de las murallas: lo que se abre la base por metro de alto. */
export const BATTER = 0.17;
/** Pretil: ancho (m) y alto con que choca (el dibujo tiene banqueta de 0,55 m y merlones hasta 1,55 m). */
export const PARAPET_W = 1.05;
export const PARAPET_H = 1.3;

/**
 * La plataforma intermedia se corta antes de su punta norte: entera dejaba un paso de 2 m entre su muralla y la del
 * recinto bajo, por donde no cabía la ruta de los bots y apenas un jugador.
 */
const ORANGE_RING = Object.freeze([...CASTILLO_RINGS.orange.slice(0, 3), [-30.2, -52]]);

/** Lo mismo con el pico norte de la batería del norte: dejaba 2,6 m de paso hacia el extremo norte del recinto bajo. */
const TEAL_RING = Object.freeze(CASTILLO_RINGS.teal.filter((p) => !(p[0] === -20.2 && p[1] === 59.6)));

/** Plataformas, de abajo arriba: las de más arriba tapan a las de abajo. */
export const CASTILLO_TIERS = Object.freeze([
  { key: 't1', ring: CASTILLO_RINGS.t1, base: CASTILLO_H.hill, top: CASTILLO_H.t1, cannons: true },
  { key: 'orange', ring: ORANGE_RING, base: CASTILLO_H.t1, top: CASTILLO_H.orange, cannons: true },
  { key: 'teal', ring: TEAL_RING, base: CASTILLO_H.t1, top: CASTILLO_H.teal, cannons: true },
  { key: 'purple', ring: CASTILLO_RINGS.purple, base: CASTILLO_H.t1, top: CASTILLO_H.purple, cannons: true },
  { key: 'bonete', ring: CASTILLO_RINGS.bonete, base: CASTILLO_H.purple, top: CASTILLO_H.bonete, gapEvery: 3.6, gap: 0.9 },
  { key: 'block', ring: CASTILLO_RINGS.block, base: CASTILLO_H.t1, top: CASTILLO_H.block, gapEvery: 4 }
]);

/**
 * Rampas: de a (x, n, alto) a b, con su ancho. `gate` es el hueco que abren en el pretil de arriba [x, n, radio].
 * La de acceso sube en zigzag desde la calle; las demás van pegadas a la muralla de la plataforma a la que suben.
 */
export const CASTILLO_RAMPS = Object.freeze([
  { a: [-104, -56.4, 0], b: [-82, -57.7, 1.2], w: 6.8, access: true },
  { a: [-82, -57.7, 1.2], b: [-69.5, -27.4, 5.2], w: 6.8, access: true },
  { a: [-69.5, -27.4, 5.2], b: [-59.7, -27.4, 6.4], w: 6.8, access: true },
  { a: [-59.7, -27.4, 6.4], b: [-42.5, -70, 14], w: 6.8, access: true, gate: [-40.5, -68.5, 4.6] },
  // El borde de adentro de cada una se mete medio metro en la plataforma a la que sube: si queda al ras, entre la
  // rampa y la muralla sale una ranura que corta el paso arriba
  { a: [-27.05, -97.1, 14], b: [-31.65, -73.4, 19], w: 6, gate: [-28.6, -73.5, 3.6] },
  { a: [-26.9, -72, 19], b: [-26.9, -56, 24.5], w: 6.4, gate: [-24, -55.5, 3.8] },
  // Las tres que siguen son más angostas: al lado tiene que quedar paso al nivel de abajo (3 m o más)
  { a: [34, -53.5, 24.5], b: [-8, -53.5, 33.5], w: 4.5, gate: [-7.5, -55.6, 3.6] },
  { a: [-37.1, 2, 14], b: [-37.1, 24, 19.5], w: 4, gate: [-35.4, 22.6, 3.4] },
  { a: [18.6, -105.7, 14], b: [45.3, -62.2, 24.5], w: 4, gate: [44.2, -61.2, 3.4] }
]);

// ---------- Geometría de planta ----------
export const ringArea2 = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a; };
export function inRing(x, n, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > n) !== (r[j][1] > n) && x < ((r[j][0] - r[i][0]) * (n - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  }
  return c;
}
/** Corre un anillo antihorario hacia afuera (d > 0) o hacia adentro (d < 0), con el inglete limitado. */
export function offsetRing(r, d) {
  const n = r.length;
  return r.map((p, i) => {
    const a = r[(i + n - 1) % n], b = r[(i + 1) % n];
    const e1 = [p[0] - a[0], p[1] - a[1]], e2 = [b[0] - p[0], b[1] - p[1]];
    const l1 = Math.hypot(e1[0], e1[1]) || 1, l2 = Math.hypot(e2[0], e2[1]) || 1;
    const n1 = [e1[1] / l1, -e1[0] / l1], n2 = [e2[1] / l2, -e2[0] / l2];
    const k = Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + ((n1[0] + n2[0]) / k) * d, p[1] + ((n1[1] + n2[1]) / k) * d];
  });
}
export function distToRing(x, n, r) {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const ax = r[j][0], an = r[j][1], dx = r[i][0] - ax, dn = r[i][1] - an;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / (dx * dx + dn * dn || 1)));
    const d = Math.hypot(x - ax - dx * t, n - an - dn * t);
    if (d < best) best = d;
  }
  return best;
}
/** Posición en una rampa: t a lo largo (0 en a, 1 en b) y distancia de lado; null fuera (con `pad` de margen). */
function onRamp(ramp, x, n, pad = 0) {
  const dx = ramp.b[0] - ramp.a[0], dn = ramp.b[1] - ramp.a[1], len = Math.hypot(dx, dn);
  const t = ((x - ramp.a[0]) * dx + (n - ramp.a[1]) * dn) / (len * len);
  const side = Math.abs((x - ramp.a[0]) * dn - (n - ramp.a[1]) * dx) / len;
  if (t < -pad / len || t > 1 + pad / len || side > ramp.w / 2 + pad) return null;
  return t;
}
/** Tramo llano con que terminan arriba las rampas entre plataformas (m): por ahí se entra a la plataforma. */
export const RAMP_LANDING = 3.5;
/** Altura de una rampa a lo largo (t de 0 a 1): la de acceso sube pareja; las demás llegan arriba antes del final. */
export function rampHeight(ramp, t) {
  const len = Math.hypot(ramp.b[0] - ramp.a[0], ramp.b[1] - ramp.a[1]);
  const k = ramp.access ? t : (t * len) / (len - RAMP_LANDING);
  return ramp.a[2] + (ramp.b[2] - ramp.a[2]) * Math.max(0, Math.min(1, k));
}
/** ¿Cae en una rampa o en su hueco del pretil? (ahí no van merlones, cañones ni cobertura) */
export function inRampZone(x, n, pad = 0) {
  for (const r of CASTILLO_RAMPS) {
    if (onRamp(r, x, n, pad) !== null) return true;
    if (r.gate && Math.hypot(x - r.gate[0], n - r.gate[1]) < r.gate[2] + pad) return true;
  }
  return false;
}
/** Pie de la muralla del recinto bajo: hasta ahí llega la ladera. */
export const T1_BASE = offsetRing(CASTILLO_RINGS.t1, (CASTILLO_H.t1 - CASTILLO_H.hill) * BATTER);

/**
 * Ladera de césped: llana en los 3 m del borde del predio y de ahí sube hasta el pie de la muralla (dentro de él, a su
 * altura). Fuera del predio, 0. La usan la rejilla de choque y el dibujo.
 */
export function castilloHill(x, n) {
  if (inRing(x, n, T1_BASE)) return CASTILLO_H.hill;
  if (!inRing(x, n, CASTILLO_RINGS.site)) return 0;
  const d1 = Math.max(0, distToRing(x, n, CASTILLO_RINGS.site) - 3), d2 = distToRing(x, n, T1_BASE);
  const t = d1 / (d1 + d2 || 1);
  return CASTILLO_H.hill * t * t * (3 - 2 * t);
}

// ---------- Rejilla de alturas ----------
const STEP = 0.5;
const GX0 = -126, GN0 = -180, GW = 505, GH = 721;

/** Recorre los nudos de la rejilla que caen dentro de un anillo. */
function fillRing(ring, fn) {
  let n0 = Infinity, n1 = -Infinity;
  for (const p of ring) { n0 = Math.min(n0, p[1]); n1 = Math.max(n1, p[1]); }
  const j0 = Math.max(0, Math.ceil((n0 - GN0) / STEP)), j1 = Math.min(GH - 1, Math.floor((n1 - GN0) / STEP));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const n = GN0 + j * STEP + 1e-4;
    xs.length = 0;
    for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
      const a = ring[k], b = ring[i];
      if ((a[1] > n) !== (b[1] > n)) xs.push(a[0] + ((n - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((u, v) => u - v);
    for (let s = 0; s + 1 < xs.length; s += 2) {
      const i0 = Math.max(0, Math.ceil((xs[s] - GX0) / STEP)), i1 = Math.min(GW - 1, Math.floor((xs[s + 1] - GX0) / STEP));
      for (let i = i0; i <= i1; i++) fn(j * GW + i, GX0 + i * STEP, n);
    }
  }
}

let cached = null;
/** Piso (sin pretil) y pretil de cada nudo, en metros sobre la calle. Se calcula una vez. */
export function castilloGrid() {
  if (cached) return cached;
  const floor = new Float32Array(GW * GH);
  const wall = new Uint8Array(GW * GH);
  const { site } = CASTILLO_RINGS;
  // Ladera: la función exacta cada 2 m y, entre medias, interpolada (medir la distancia a los anillos en cada nudo
  // de 50 cm tardaba casi un segundo)
  const C = 2, CW = Math.ceil((GW - 1) * STEP / C) + 2, CH = Math.ceil((GH - 1) * STEP / C) + 2;
  const coarse = new Float32Array(CW * CH);
  for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) coarse[j * CW + i] = castilloHill(GX0 + i * C, GN0 + j * C);
  fillRing(site, (k, x, n) => {
    const fx = (x - GX0) / C, fn = (n - GN0) / C, i = Math.floor(fx), j = Math.floor(fn), u = fx - i, v = fn - j, q = j * CW + i;
    floor[k] = (coarse[q] * (1 - u) + coarse[q + 1] * u) * (1 - v) + (coarse[q + CW] * (1 - u) + coarse[q + CW + 1] * u) * v;
  });
  for (const tier of CASTILLO_TIERS) {
    const rise = tier.top - tier.base;
    for (let s = 2; s >= 1; s--) {                     // talud en dos escalones
      const h = tier.base + rise * (1 - s / 3);
      fillRing(offsetRing(tier.ring, rise * BATTER * (s / 3)), (k) => { if (floor[k] < h) floor[k] = h; });
    }
    fillRing(tier.ring, (k) => { floor[k] = tier.top; wall[k] = 1; });
    fillRing(offsetRing(tier.ring, -PARAPET_W), (k) => { wall[k] = 0; });
  }
  for (const r of CASTILLO_RAMPS) {
    const pad = r.w / 2 + 6;
    const i0 = Math.max(0, Math.floor((Math.min(r.a[0], r.b[0]) - pad - GX0) / STEP)), i1 = Math.min(GW - 1, Math.ceil((Math.max(r.a[0], r.b[0]) + pad - GX0) / STEP));
    const j0 = Math.max(0, Math.floor((Math.min(r.a[1], r.b[1]) - pad - GN0) / STEP)), j1 = Math.min(GH - 1, Math.ceil((Math.max(r.a[1], r.b[1]) + pad - GN0) / STEP));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = GX0 + i * STEP, n = GN0 + j * STEP, k = j * GW + i;
        // en los giros, un descanso redondo a la altura de cada punta
        for (const [px, pn, ph] of [r.a, r.b]) if (r.access && Math.hypot(x - px, n - pn) <= r.w / 2 && floor[k] < ph) { floor[k] = ph; wall[k] = 0; }
        const t = onRamp(r, x, n);
        if (t !== null) {
          const h = rampHeight(r, t);
          if (floor[k] < h) floor[k] = h;
          wall[k] = 0;
        }
        if (r.gate && Math.hypot(x - r.gate[0], n - r.gate[1]) < r.gate[2]) wall[k] = 0;
      }
    }
  }
  cached = { floor, wall };
  return cached;
}

/** Altura sobre la calle en un punto de la planta, con o sin pretil (interpolada entre nudos). */
export function castilloHeight(x, n, withWalls = true) {
  const fx = (x - GX0) / STEP, fn = (n - GN0) / STEP;
  if (!(fx >= 0 && fn >= 0 && fx < GW - 1 && fn < GH - 1)) return 0;
  const { floor, wall } = castilloGrid();
  const i = Math.floor(fx), j = Math.floor(fn), u = fx - i, v = fn - j, k = j * GW + i;
  const at = (q) => floor[q] + (withWalls && wall[q] ? PARAPET_H : 0);
  return (at(k) * (1 - u) + at(k + 1) * u) * (1 - v) + (at(k + GW) * (1 - u) + at(k + GW + 1) * u) * v;
}
/** Altura del terreno en el mundo. */
export const castilloTerrainAt = (x, z) => CASTILLO_Y + castilloHeight(x, -z);

/** Zona que cubre la malla de choque (mundo): ahí el terreno de 2 m de Rapier y de los bots se hunde bajo la calle. */
export const CASTILLO_MESH_AREA = Object.freeze({ minX: GX0, maxX: GX0 + (GW - 1) * STEP, minZ: -(GN0 + (GH - 1) * STEP), maxZ: -GN0 });

/** @type {any} */
let cachedMesh = null;
/**
 * El castillo como malla de triángulos (en el mundo), para lo que no usa la rejilla de alturas del jugador: los rayos
 * de los disparos (Rapier) y la malla de navegación de los bots. Sale de la misma rejilla de 50 cm: cada bloque de 2 m
 * que es casi plano va en dos triángulos y los demás (murallas, pretiles, bordes de rampa), celda por celda.
 * @returns {{ positions: Float32Array, indices: Uint32Array, area: { minX: number, maxX: number, minZ: number, maxZ: number } }}
 */
export function castilloCollisionMesh() {
  if (cachedMesh) return cachedMesh;
  const { floor, wall } = castilloGrid();
  const at = (i, j) => { const k = j * GW + i; return floor[k] + (wall[k] ? PARAPET_H : 0); };
  const pos = [], idx = [];
  const ids = new Map();
  const vert = (i, j) => {
    const k = j * GW + i;
    let v = ids.get(k);
    if (v === undefined) { v = pos.length / 3; ids.set(k, v); pos.push(GX0 + i * STEP, CASTILLO_Y + at(i, j), -(GN0 + j * STEP)); }
    return v;
  };
  // (i, j) crece hacia el este y el norte; con z = −n, este orden deja la cara hacia arriba
  const quad = (i0, j0, i1, j1) => {
    const a = vert(i0, j0), b = vert(i1, j0), c = vert(i1, j1), d = vert(i0, j1);
    idx.push(a, b, c, a, c, d);
  };
  const B = 4;
  for (let j = 0; j + B < GH; j += B) {
    for (let i = 0; i + B < GW; i += B) {
      const h00 = at(i, j), h10 = at(i + B, j), h01 = at(i, j + B), h11 = at(i + B, j + B);
      let flat = true;
      for (let v = 0; v <= B && flat; v++) {
        for (let u = 0; u <= B && flat; u++) {
          const fu = u / B, fv = v / B;
          // los dos triángulos del bloque comparten la diagonal 00–11
          const plane = fu >= fv ? h00 + (h10 - h00) * fu + (h11 - h10) * fv : h00 + (h01 - h00) * fv + (h11 - h01) * fu;
          if (Math.abs(at(i + u, j + v) - plane) > 0.06) flat = false;
        }
      }
      if (flat) quad(i, j, i + B, j + B);
      else for (let v = 0; v < B; v++) for (let u = 0; u < B; u++) quad(i + u, j + v, i + u + 1, j + v + 1);
    }
  }
  // area: ahí el terreno de 2 m no entra en la malla de los bots (navGeometry.js)
  cachedMesh = { positions: Float32Array.from(pos), indices: Uint32Array.from(idx), area: CASTILLO_MESH_AREA };
  return cachedMesh;
}

let cachedReach = null;
/**
 * ¿Se llega caminando desde la calle? (inundación de la rejilla con el escalón y la pendiente del jugador). Entre las
 * murallas quedan patios cerrados: ahí no debe salir nadie ni nada.
 */
export function castilloReachable(x, n) {
  if (!cachedReach) {
    const { floor, wall } = castilloGrid();
    const h = (k) => floor[k] + (wall[k] ? PARAPET_H : 0);
    const seen = new Uint8Array(GW * GH);
    const queue = [0];
    seen[0] = 1;
    while (queue.length) {
      const k = queue.pop(), i = k % GW, j = (k - i) / GW;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= GW || b >= GH) continue;
        const q = b * GW + a, rise = h(q) - h(k);
        if (!seen[q] && (rise <= MOVEMENT_CONFIG.maxStepHeight || rise / STEP <= MOVEMENT_CONFIG.maxWalkableSlope)) { seen[q] = 1; queue.push(q); }
      }
    }
    cachedReach = seen;
  }
  const i = Math.round((x - GX0) / STEP), j = Math.round((n - GN0) / STEP);
  return i >= 0 && j >= 0 && i < GW && j < GH && cachedReach[j * GW + i] === 1;
}

/** ¿Hay piso llano y libre de pretil alrededor? Devuelve su altura o null. */
function flatAt(x, n, r = 1.6) {
  const h = castilloHeight(x, n);
  for (let a = 0; a < 8; a++) {
    const q = castilloHeight(x + dcos(a * 0.785) * r, n + dsin(a * 0.785) * r);
    if (Math.abs(q - h) > 0.12) return null;
  }
  return h;
}

// ---------- Pretiles: merlones y sitios de cañón (también los usa el dibujo) ----------
/**
 * Cuánto se retira el pretil de cada punta del lado i de un anillo (m): en una esquina saliente de menos de 90° una
 * caja de 1 m de fondo pegada a la punta sobresale por el otro lado, en el aire.
 */
export function parapetMargins(ring, i) {
  const n = ring.length;
  const at = (k) => {
    const a = ring[(k + n - 1) % n], p = ring[k], b = ring[(k + 1) % n];
    const e1 = [p[0] - a[0], p[1] - a[1]], e2 = [b[0] - p[0], b[1] - p[1]];
    const inner = Math.PI - datan2(e1[0] * e2[1] - e1[1] * e2[0], e1[0] * e2[0] + e1[1] * e2[1]);   // ángulo de adentro
    return inner < Math.PI / 2 ? Math.min(3, 1 / dtan(inner) + 0.05) : 0.15;
  };
  return [at(i), at((i + 1) % n)];
}

/** Merlones de una plataforma: cajas giradas { x, n, len, ang } y sitios de cañón tras las cañoneras. */
export function parapetPieces(tier) {
  const ring = tier.ring, gapEvery = tier.gapEvery ?? 5.2, gap = tier.gap ?? 1.25;
  const merlons = [], spots = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 2.2) continue;
    const dx = (b[0] - a[0]) / len, dn = (b[1] - a[1]) / len, ix = -dn, inn = dx;   // (ix, inn): hacia adentro
    const count = Math.max(1, Math.round(len / gapEvery)), seg = len / count;
    const [m0, m1] = parapetMargins(ring, i);
    for (let k = 0; k < count; k++) {
      const s0 = k * seg + (k === 0 ? m0 : gap / 2), s1 = (k + 1) * seg - (k === count - 1 ? m1 : gap / 2);
      if (s1 - s0 < 0.6) continue;
      const x = a[0] + dx * ((s0 + s1) / 2) + ix * 0.5, n = a[1] + dn * ((s0 + s1) / 2) + inn * 0.5;
      // entero sobre su plataforma y fuera de las rampas: se miran el centro y las dos puntas (uno largo con solo el
      // centro fuera del hueco de una rampa quedaba medio en el aire)
      const clear = [s0 + 0.2, (s0 + s1) / 2, s1 - 0.2].every((s) => {
        const px = a[0] + dx * s + ix * 0.5, pn = a[1] + dn * s + inn * 0.5;
        return !inRampZone(px, pn, 0.4) && Math.abs(castilloHeight(px, pn, false) - tier.top) < 0.1;
      });
      if (clear) merlons.push({ x, n, len: s1 - s0, ang: datan2(dn, dx) });
      if (tier.cannons && k > 0 && len > 9) spots.push({ x: a[0] + dx * k * seg + ix * 2.6, n: a[1] + dn * k * seg + inn * 2.6, h: tier.top, ang: datan2(-inn, -ix), len });
    }
  }
  return { merlons, spots };
}

// ---------- Objetos ----------
let cachedProps = null;
/**
 * Objetos del castillo, los mismos para chocar y para dibujar: { kind, x, n, h (alto del piso sobre la calle), ... }.
 * garita, canon (ang), muro (largo a lo largo de x o de n: `alongN`), cajas, barriles, asta, casa y monumento; y las
 * plantas (palma, platano, mata, con scale y rotY), que no van en el modelo: las siembra el cliente (map.props).
 */
export function castilloProps() {
  if (cachedProps) return cachedProps;
  const out = [];
  const rnd = createRNG(1657);
  // Garitas en las esquinas salientes
  const garitas = (tier, max) => {
    const ring = tier.ring, inner = offsetRing(ring, -0.45), picks = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[(i + ring.length - 1) % ring.length], p = ring[i], b = ring[(i + 1) % ring.length];
      const e1 = [p[0] - a[0], p[1] - a[1]], e2 = [b[0] - p[0], b[1] - p[1]];
      const ang = datan2(e1[0] * e2[1] - e1[1] * e2[0], e1[0] * e2[0] + e1[1] * e2[1]);
      if (ang > 0.75 && Math.hypot(e1[0], e1[1]) > 7 && Math.hypot(e2[0], e2[1]) > 7 && !inRampZone(p[0], p[1], 3)) picks.push({ i, ang });
    }
    picks.sort((u, v) => v.ang - u.ang);
    const used = [];
    for (const { i } of picks) {
      const p = ring[i];
      if (used.length >= max || used.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 24)) continue;
      used.push(p);
      out.push({ kind: 'garita', x: inner[i][0], n: inner[i][1], h: tier.top });
    }
  };
  const [t1, , teal, purple, bonete] = CASTILLO_TIERS;
  garitas(t1, 9); garitas(purple, 3); garitas(bonete, 2); garitas(teal, 2);
  // Cañones tras las cañoneras, repartidos
  const spots = CASTILLO_TIERS.flatMap((t) => parapetPieces(t).spots).sort((a, b) => b.len - a.len || a.x - b.x);
  const cannons = [];
  for (const s of spots) {
    if (cannons.length >= 26) break;
    // lejos de las rampas: junto a una, el pasillo que queda al lado es angosto y el cañón lo tapaba
    if (flatAt(s.x, s.n, 1.3) !== s.h || inRampZone(s.x, s.n, 5.5) || cannons.some((q) => Math.hypot(q.x - s.x, q.n - s.n) < 13)) continue;
    cannons.push(s);
    out.push({ kind: 'canon', x: s.x, n: s.n, h: s.h, ang: s.ang });
  }
  // Cima: casa del castellano y asta de la bandera
  out.push({ kind: 'casa', x: 13, n: -68, h: CASTILLO_H.bonete, w: 11, d: 6, alto: 3.4 });
  out.push({ kind: 'asta', x: 25, n: -63, h: CASTILLO_H.bonete });
  // Monumento a Blas de Lezo, al pie de la rampa
  out.push({ kind: 'monumento', x: -96, n: -70, h: 0 });
  // Cobertura en las plataformas: muros bajos, cajas y barriles
  const taken = out.filter((p) => p.kind !== 'garita').map((p) => [p.x, p.n]);
  const kinds = ['muro', 'cajas', 'muro', 'barriles'];
  let placed = 0;
  for (let tries = 0; tries < 6000 && placed < 46; tries++) {
    const x = -52 + rnd() * 152, n = -152 + rnd() * 296;
    const h = flatAt(x, n, 3.2);
    if (h === null || h < CASTILLO_H.t1 - 0.01 || inRampZone(x, n, 4.5) || taken.some((q) => Math.hypot(q[0] - x, q[1] - n) < 10)) continue;
    taken.push([x, n]);
    out.push({ kind: kinds[placed % kinds.length], x: +x.toFixed(2), n: +n.toFixed(2), h, alongN: rnd() < 0.5 });
    placed++;
  }
  // Vegetación del juego (client/js/world/unityNature.js), sembrada con el sistema del valle (map.props): palmas de
  // selva y plátanos en la ladera y al pie del cerro, y arbustos de sigilo en la ladera. Nada sobre la piedra.
  const plant = (kind, count, gap, scaleMin, scaleRange, where) => {
    for (let tries = 0, k = 0; tries < 6000 && k < count; tries++) {
      const x = -104 + rnd() * 208, n = -158 + rnd() * 316;
      if (!inRing(x, n, CASTILLO_RINGS.site) || inRing(x, n, offsetRing(T1_BASE, 3.5)) || inRampZone(x, n, 5)) continue;
      if (!where(castilloHill(x, n)) || taken.some((q) => Math.hypot(q[0] - x, q[1] - n) < gap)) continue;
      taken.push([x, n]);
      out.push({ kind, x: +x.toFixed(2), n: +n.toFixed(2), h: castilloHeight(x, n), scale: +(scaleMin + rnd() * scaleRange).toFixed(2), rotY: +(rnd() * 6.28).toFixed(2) });
      k++;
    }
  };
  plant('palma', 46, 7, 0.8, 0.45, () => true);
  plant('platano', 26, 4.5, 0.8, 0.4, (h) => h < 4.5);
  plant('mata', 34, 4, 0.82, 0.5, (h) => h > 0.4);
  cachedProps = out;
  return out;
}

/** Qué lista de map.props dibuja cada planta (foliage.js las siembra como en el valle). */
const PLANTS = Object.freeze({ palma: 'junglePalms', platano: 'plantains', mata: 'stealthBushes' });

/** Choques de los objetos (el terreno ya trae murallas, pretiles y rampas). */
function addPropColliders(idx) {
  const { colliders, exclusion } = idx;
  for (const p of castilloProps()) {
    const y = CASTILLO_Y + p.h, z = -p.n;
    if (p.kind === 'garita') colliders.addCylinder(p.x, z, 1.15, y, y + 4.2, 'scenario_prop', { model: 'garita' });
    else if (p.kind === 'canon') colliders.addCylinder(p.x, z, 0.85, y, y + 1.15, 'scenario_prop', { model: 'canon' });
    else if (p.kind === 'barriles') colliders.addCylinder(p.x, z, 0.95, y, y + 1.05, 'scenario_prop', { model: 'barriles' });
    else if (p.kind === 'palma' || p.kind === 'platano') {
      // el tronco, donde está en el modelo (natureColliders.js), con las etiquetas del valle
      const palm = p.kind === 'palma';
      const t = natureTrunk(palm ? 'junglePalms' : 'plantains', p.x, z, p.scale, p.rotY);
      colliders.addCylinder(t.x, t.z, t.r, y - 0.25, y + (palm ? 11 : 3.2) * p.scale, palm ? 'palm_trunk' : 'tree_trunk');
    } else if (p.kind === 'mata') idx.stealthBushGrid.register(p.x, z, 1.38);
    else if (p.kind === 'asta') colliders.addCylinder(p.x, z, 0.16, y, y + 15, 'scenario_prop', { model: 'asta' });
    else if (p.kind === 'muro') {
      const hx = p.alongN ? 0.45 : 1.7, hz = p.alongN ? 1.7 : 0.45;
      colliders.addBox(p.x - hx, p.x + hx, y, y + 1.15, z - hz, z + hz, true, 'scenario_prop', { model: 'muro' }, true);
    } else if (p.kind === 'cajas') {
      colliders.addBox(p.x - 1.15, p.x + 0.05, y, y + 1.2, z - 0.6, z + 0.6, true, 'scenario_prop', { model: 'cajas' }, true);
      colliders.addBox(p.x + 0.1, p.x + 1.1, y, y + 1.9, z - 0.5, z + 0.5, true, 'scenario_prop', { model: 'cajas' }, true);
    } else if (p.kind === 'casa') {
      colliders.addBox(p.x - p.w / 2, p.x + p.w / 2, y, y + p.alto + 1.9, z - p.d / 2, z + p.d / 2, false, 'scenario_house', { model: 'casa' });
    } else if (p.kind === 'monumento') {
      colliders.addBox(p.x - 2.6, p.x + 2.6, y, y + 0.65, z - 2.6, z + 2.6, true, 'scenario_prop', { model: 'monumento' }, true);
      colliders.addBox(p.x - 1.6, p.x + 1.6, y, y + 7.6, z - 1.6, z + 1.6, false, 'scenario_house', { model: 'monumento' });
    }
    exclusion.register(p.x, z, PLANTS[p.kind] ? 1.25 : 1.6);
  }
}

/** Sitios llanos y libres, bien repartidos (los más separados entre sí), a partir de una rejilla. */
function spreadSpots(step, count, accept, seed) {
  const rnd = createRNG(seed);
  const props = castilloProps();
  const cand = [];
  for (let n = -CASTILLO_HALF.z + 8; n <= CASTILLO_HALF.z - 8; n += step) {
    for (let x = -CASTILLO_HALF.x + 8; x <= CASTILLO_HALF.x - 8; x += step) {
      const px = x + (rnd() - 0.5) * step * 0.6, pn = n + (rnd() - 0.5) * step * 0.6;
      const h = flatAt(px, pn, 1.4);
      // la plataforma pequeña del sur no tiene subida: nada va ahí arriba
      if (h === null || Math.abs(h - CASTILLO_H.block) < 0.01 || !castilloReachable(px, pn) || !accept(px, pn, h) || props.some((p) => Math.hypot(p.x - px, p.n - pn) < 2.6)) continue;
      cand.push({ x: px, n: pn, h });
    }
  }
  const out = [cand[0]];
  const best = cand.map((c) => Math.hypot(c.x - cand[0].x, c.n - cand[0].n));
  while (out.length < count && out.length < cand.length) {
    let pick = 0;
    for (let i = 1; i < cand.length; i++) if (best[i] > best[pick]) pick = i;
    out.push(cand[pick]);
    for (let i = 0; i < cand.length; i++) best[i] = Math.min(best[i], Math.hypot(cand[i].x - cand[pick].x, cand[i].n - cand[pick].n));
  }
  return out;
}

/** Puntos de reaparición: en la calle, en el recinto bajo y en las plataformas, mirando a la cima. */
export function castilloSpawnPoints() {
  const TOP = [13, -75];
  return spreadSpots(9, 26, (x, n, h) => h < 0.3 || h >= CASTILLO_H.t1 - 0.01, 31)
    .map((p) => ({ x: p.x, z: -p.n, yaw: datan2(-(TOP[0] - p.x), TOP[1] - p.n) }));
}

/** Puestos de salida de un bando: los llanos más cercanos a su base, al nivel del recinto bajo. */
function teamSlotsNear(base, yaw) {
  const out = [];
  for (let dn = -14; dn <= 14; dn += 1.8) {
    for (let dx = -14; dx <= 14; dx += 1.8) {
      const x = base.x + dx, n = -base.z + dn;
      if (flatAt(x, n, 0.9) === CASTILLO_H.t1 && castilloReachable(x, n) && !inRampZone(x, n, 1) && !castilloProps().some((p) => Math.hypot(p.x - x, p.n - n) < 2.2)) out.push({ x, z: -n, yaw });
    }
  }
  return out.sort((a, b) => Math.hypot(a.x - base.x, a.z - base.z) - Math.hypot(b.x - base.x, b.z - base.z)).slice(0, 20);
}

function surfaceAt(x, z) {
  const n = -z;
  if (inRing(x, n, CASTILLO_RINGS.t1)) return SURFACE.TOWN_COBBLESTONE;
  if (inRing(x, n, CASTILLO_RINGS.site) && !inRampZone(x, n)) return SURFACE.GRASS_VALLEY;
  return SURFACE.TOWN_COBBLESTONE;
}

/**
 * Genera el escenario (mismas claves que el valle más playBounds, spawnPoints, teamBases y scenarioPieces).
 * @param {number} seed solo cambia el botín
 */
export function* generateCastilloSteps(seed) {
  castilloGrid();
  yield;
  const grids = scenarioGrids(castilloTerrainAt, surfaceAt);
  yield;

  const idx = scenarioIndexes();
  addPropColliders(idx);
  const { x: HX, z: HZ } = CASTILLO_HALF;
  addBoundaryWalls(idx, [[-HX - 2, -HX, -HZ - 2, HZ + 2], [HX, HX + 2, -HZ - 2, HZ + 2], [-HX - 2, HX + 2, -HZ - 2, -HZ], [-HX - 2, HX + 2, HZ, HZ + 2]], CASTILLO_Y);
  yield;

  // Botín: sitios fijos repartidos por la calle, la ladera y todas las plataformas; la semilla elige cuáles
  const rng = createRNG(seed * 7 + 1741);
  const spots = spreadSpots(6, 110, () => true, 53).map((p) => [p.x, -p.n]);
  const lootSpawns = lootFromSpots(spots, rng, castilloTerrainAt);

  const map = assembleScenario({ seed, ...grids, getTerrainHeightAt: castilloTerrainAt, ...idx, lootSpawns });
  // Disparos y bots usan la malla fina del castillo; la rejilla de 2 m, que redondea murallas y pretiles, se hunde
  // bajo la calle en esa zona para que no estorbe (rapierWorld.js, navGeometry.js)
  const physicsHeightGrid = Float32Array.from(grids.heightGrid);
  const A = CASTILLO_MESH_AREA;
  for (let gz = 0; gz <= GRID_SIZE; gz++) {
    for (let gx = 0; gx <= GRID_SIZE; gx++) {
      const x = gx * CELL_SIZE - WORLD_HALF, z = gz * CELL_SIZE - WORLD_HALF;
      if (x > A.minX && x < A.maxX && z > A.minZ && z < A.maxZ) physicsHeightGrid[gz * (GRID_SIZE + 1) + gx] = CASTILLO_Y - 0.5;
    }
  }
  for (const p of castilloProps()) {
    if (PLANTS[p.kind]) map.props[PLANTS[p.kind]].push({ x: p.x, y: CASTILLO_Y + p.h, z: -p.n, scale: p.scale, rotY: p.rotY });
  }
  const playBounds = { minX: -HX, maxX: HX, minZ: -HZ, maxZ: HZ };
  // Bases: el extremo norte y el extremo sur del recinto bajo
  const teamBases = { A: { x: 12, z: -98 }, B: { x: -4, z: 128 } };
  return Object.assign(map, {
    playBounds,
    ...scenarioStorm(playBounds),
    groundHalf: CASTILLO_GROUND_HALF,
    // El cliente no dibuja el terreno de 2 m del valle: el castillo, su cerro y las calles vienen en el modelo
    drawGround: false,
    physicsHeightGrid,
    collisionMesh: castilloCollisionMesh(),
    groundStyle: 'castillo',
    // Sin matas de pasto sembradas: casi todo es piedra (groundCover.js)
    groundCover: false,
    // Las plantas de map.props se siembran con el sistema del valle (world.js: los otros escenarios no lo usan)
    plantProps: true,
    biome: 'ocean',
    seaLevel: WATER_LEVEL,
    // El borde son calles abiertas: sin reja
    fenceStyle: 'none',
    spawnPoints: castilloSpawnPoints(),
    teamBases,
    teamSlots: { A: teamSlotsNear(teamBases.A, Math.PI), B: teamSlotsNear(teamBases.B, 0) },
    // El modelo va en cuatro cuadrantes alrededor del centro: el cliente no dibuja los que quedan fuera de la vista
    scenarioPieces: [-1, 0].flatMap((i) => [-1, 0].map((j) => ({ model: `castillo_${i}_${j}`, x: (i + 0.5) * CASTILLO_CHUNK, z: (j + 0.5) * CASTILLO_CHUNK, yaw: 0, y: CASTILLO_Y })))
  });
}
