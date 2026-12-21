// client/js/world/puebloTextures.js
// Texturas del Pueblo atómico hechas en código (lienzos de 512 px, repetibles sin costura). Cada superficie trae dos: el color,
// claro y casi neutro porque el tono va en los vértices (una sola textura para casas de varios colores), y los datos: relieve en
// el canal rojo (bumpMap) y rugosidad en el verde (roughnessMap), que así comparten textura.
// Se hacen una vez, la primera vez que se arma el pueblo, escribiendo los píxeles directamente (nada de desenfoques del lienzo).

import * as THREE from 'three';

const S = 512;
const MASK = S - 1;
/** @type {Record<string, { map: THREE.Texture, data?: THREE.Texture }> | null} */
let _set = null;

/** Azar fijo. @param {number} seed */
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Ruido suave 0..1 que se repite cada S píxeles: suma de octavas de rejillas periódicas. */
function tileNoise(seed, cells, octaves) {
  const out = new Float32Array(S * S);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++, amp *= 0.5) {
    const n = cells << o;
    const rnd = random(seed + o * 97);
    const g = Float32Array.from({ length: n * n }, rnd);
    const step = n / S;
    for (let y = 0; y < S; y++) {
      const fy = y * step;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const r0 = y0 * n;
      const r1 = ((y0 + 1) % n) * n;
      for (let x = 0; x < S; x++) {
        const fx = x * step;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const x1 = (x0 + 1) % n;
        const a = g[r0 + x0] + (g[r0 + x1] - g[r0 + x0]) * sx;
        const b = g[r1 + x0] + (g[r1 + x1] - g[r1 + x0]) * sx;
        out[y * S + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Textura a partir de una función de píxel que escribe r, g, b, a (0..1) en `px`. En userData.mean queda su claridad media
 * (lineal): el material la compensa, así el tono de los vértices se ve como se pidió.
 */
function paint(fn, srgb) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const px = [0, 0, 0, 1];
  let sum = 0;
  for (let y = 0, o = 0; y < S; y++) {
    for (let x = 0; x < S; x++, o += 4) {
      px[3] = 1;
      fn(x, y, px, y * S + x);
      img.data[o] = px[0] * 255;
      img.data[o + 1] = px[1] * 255;
      img.data[o + 2] = px[2] * 255;
      img.data[o + 3] = px[3] * 255;
      sum += px[1] ** 2.2;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.userData.mean = sum / (S * S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Grietas: caminos quebrados que se repiten en los bordes; devuelve la distancia (px) a la grieta más cercana, hasta `reach`. */
function cracks(seed, count, length, reach) {
  const d = new Float32Array(S * S).fill(reach);
  const rnd = random(seed);
  for (let i = 0; i < count; i++) {
    let x = rnd() * S;
    let y = rnd() * S;
    let a = rnd() * Math.PI * 2;
    const steps = length * (0.4 + rnd());
    for (let k = 0; k < steps; k++) {
      if (k % 9 === 0) a += (rnd() - 0.5) * 1.5;
      x += Math.cos(a);
      y += Math.sin(a);
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const j = ((iy + dy) & MASK) * S + ((ix + dx) & MASK);
          d[j] = Math.min(d[j], Math.hypot(dx, dy));
        }
      }
    }
  }
  return d;
}

/**
 * Las texturas del pueblo. `map` es el color y `data` el relieve (rojo) y la rugosidad (verde).
 * Metros que cubre cada una: TILE.
 */
export const TILE = Object.freeze({ sand: 8, street: 10, concrete: 4, grass: 5, siding: 2.4, shingle: 2.4, wood: 1.6, paint: 3 });

export function puebloTextures() {
  if (_set) return _set;
  const soft = tileNoise(11, 4, 4); // manchas grandes
  const mid = tileNoise(23, 16, 3);
  const fine = tileNoise(37, 128, 2); // grano
  const at = (n, x, y) => n[(y & MASK) * S + (x & MASK)];
  const gray = (px, v, warm = 0) => { px[0] = clamp01(v * (1 + warm)); px[1] = clamp01(v); px[2] = clamp01(v * (1 - warm)); };

  // ---- Arena: ondas de viento torcidas por el ruido, grano y piedritas ----
  const ripple = (x, y, i) => {
    const w = Math.sin(((x * 2 + y * 22) / S) * Math.PI * 2 + (soft[i] - 0.5) * 15 + (mid[i] - 0.5) * 3);
    return (0.5 + 0.5 * w) * smooth(0.2, 0.7, at(soft, x + 190, y + 70));
  };
  const pebble = (x, y) => smooth(0.8, 0.86, at(fine, x * 2, y * 2)) * smooth(0.55, 0.7, at(mid, x + 90, y + 300));
  const sand = {
    map: paint((x, y, px, i) => gray(px, 0.83 + (soft[i] - 0.5) * 0.05 + (fine[i] - 0.5) * 0.15 + ripple(x, y, i) * 0.07 - 0.03 - pebble(x, y) * 0.22, 0.012), true),
    data: paint((x, y, px, i) => { px[0] = 0.3 + ripple(x, y, i) * 0.45 + fine[i] * 0.2 + pebble(x, y) * 0.25; px[1] = 0.92 + fine[i] * 0.08; px[2] = 0; })
  };

  // ---- Calle: 10 m de ancho (vertical en la textura) con la doble línea amarilla en el centro y desgaste de ruedas ----
  const crack = cracks(5, 7, 130, 3);
  const line = (x, y, i) => {
    const m = (y / S) * TILE.street;
    const on = (c) => smooth(0.075, 0.055, Math.abs(m - c));
    return Math.max(on(4.87), on(5.13)) * smooth(0.28, 0.5, mid[i] * 0.6 + fine[i] * 0.5);
  };
  const street = {
    map: paint((x, y, px, i) => {
      const m = (y / S) * TILE.street;
      // Rodadas un poco más claras, el centro y las orillas con polvo
      const lane = Math.abs(m - 5);
      const tread = smooth(0.55, 0, Math.abs(lane - 1.4)) + smooth(0.55, 0, Math.abs(lane - 3));
      let v = 0.7 + (soft[i] - 0.5) * 0.14 + (fine[i] - 0.5) * 0.26 + tread * 0.05;
      const k = smooth(1.7, 0.5, crack[i]);
      v *= 1 - k * 0.42;
      const dust = smooth(3.9, 5, lane) * smooth(0.35, 0.7, mid[i]) * 0.6;
      gray(px, v);
      px[0] += dust * 0.26; px[1] += dust * 0.18; px[2] += dust * 0.06;
      const l = line(x, y, i) * (1 - k * 0.7);
      px[0] = clamp01(px[0] + (1 - px[0]) * l); px[1] = clamp01(px[1] + (0.86 - px[1]) * l); px[2] = clamp01(px[2] + (0.3 - px[2]) * l);
    }, true),
    data: paint((x, y, px, i) => { px[0] = 0.5 + (fine[i] - 0.5) * 0.5 - smooth(1.7, 0.4, crack[i]) * 0.4; px[1] = 0.82 + fine[i] * 0.18; px[2] = 0; })
  };

  // ---- Concreto de aceras, bordillos y entradas: losas de 2 m con junta ----
  const joint = (x, y) => {
    const q = S / 2;
    const dx = Math.min(x % q, q - (x % q));
    const dy = Math.min(y % q, q - (y % q));
    return smooth(4.5, 1.5, Math.min(dx, dy));
  };
  const crack2 = cracks(71, 4, 130, 3);
  const concrete = {
    map: paint((x, y, px, i) => gray(px, (0.84 + (soft[i] - 0.5) * 0.2 + (fine[i] - 0.5) * 0.14) * (1 - joint(x, y) * 0.4) * (1 - smooth(1.8, 0.4, crack2[i]) * 0.35), 0.012), true),
    data: paint((x, y, px, i) => { px[0] = 0.6 + (fine[i] - 0.5) * 0.25 - joint(x, y) * 0.5 - smooth(1.8, 0.4, crack2[i]) * 0.3; px[1] = 0.9; px[2] = 0; })
  };

  // ---- Césped: briznas cortas en todas direcciones, zonas secas y verdes ----
  const blades = new Float32Array(S * S).fill(0.25);
  {
    const rnd = random(99);
    for (let i = 0; i < 15000; i++) {
      let x = rnd() * S;
      let y = rnd() * S;
      const a = rnd() * Math.PI * 2;
      const len = 5 + rnd() * 9;
      const top = 0.35 + rnd() * 0.65;
      for (let k = 0; k < len; k++) {
        x += Math.cos(a);
        y += Math.sin(a);
        blades[(Math.floor(y) & MASK) * S + (Math.floor(x) & MASK)] = 0.25 + (top - 0.25) * (k / len);
      }
    }
  }
  const grass = {
    map: paint((x, y, px, i) => {
      const v = 0.52 + blades[i] * 0.5 + (fine[i] - 0.5) * 0.08;
      const dry = smooth(0.52, 0.74, soft[i] * 0.7 + mid[i] * 0.4);
      px[0] = clamp01(v * (0.9 + dry * 0.34)); px[1] = clamp01(v * (1 + dry * 0.03)); px[2] = clamp01(v * (0.9 - dry * 0.12));
    }, true),
    data: paint((x, y, px, i) => { px[0] = blades[i]; px[1] = 0.95; px[2] = 0; })
  };

  // ---- Revestimiento de tablas horizontales (12 por baldosa) ----
  const BOARDS = 12;
  const board = (y) => ((y / S) * BOARDS) % 1; // 0 arriba de la tabla .. 1 en su borde de abajo (la textura va cabeza abajo)
  const siding = {
    map: paint((x, y, px, i) => {
      const b = board(y);
      const row = Math.floor((y / S) * BOARDS);
      const tone = at(soft, row * 40, row * 173) - 0.5;
      const grain = at(fine, x >> 2, y * 2) - 0.5;
      const seam = smooth(1.6, 0.4, Math.abs(((x + row * 197) % S) - 256));
      gray(px, (0.9 + tone * 0.07 + grain * 0.06 + (soft[i] - 0.5) * 0.09) * (1 - smooth(0.86, 1, b) * 0.34) * (1 - seam * 0.2) * (1 - smooth(0.72, 0.85, mid[i]) * 0.1));
    }, true),
    data: paint((x, y, px, i) => { const b = board(y); px[0] = 0.25 + b * 0.6 * smooth(1, 0.94, b) + at(fine, x >> 2, y * 2) * 0.1; px[1] = 0.66 + mid[i] * 0.2; px[2] = 0; })
  };

  // ---- Teja asfáltica: hileras con las pestañas corridas, cada una de su tono ----
  const ROWS = 12;
  const TABS = 8;
  const tab = (x, y) => {
    const r = (y / S) * ROWS;
    const row = Math.floor(r);
    const u = (x / S) * TABS + (row % 2) * 0.5;
    const col = Math.floor(u) % TABS;
    return { f: r - row, gap: Math.min(u % 1, 1 - (u % 1)), tone: at(fine, col * 37 + row * 11, row * 59 + col * 7) };
  };
  const shingle = {
    map: paint((x, y, px, i) => {
      const t = tab(x, y);
      gray(px, (0.72 + (t.tone - 0.5) * 0.42 + (fine[i] - 0.5) * 0.28 + (soft[i] - 0.5) * 0.12) * (1 - smooth(0.82, 1, t.f) * 0.45) * (1 - smooth(0.05, 0.02, t.gap) * smooth(0.25, 0.4, t.f) * 0.5));
    }, true),
    data: paint((x, y, px, i) => { const t = tab(x, y); px[0] = 0.2 + t.f * 0.6 * smooth(1, 0.93, t.f) * smooth(0.02, 0.05, t.gap) + fine[i] * 0.15; px[1] = 0.94; px[2] = 0; })
  };

  // ---- Madera: tablas verticales con veta (cercas, torres, mesas y cajas) ----
  const PLANKS = 8;
  const plank = (x) => ((x / S) * PLANKS) % 1;
  const vein = (x, y) => at(mid, x * 5, (y >> 1) + (Math.floor((x / S) * PLANKS) * 61)) * 0.6 + at(fine, x * 2, y >> 3) * 0.4;
  const wood = {
    map: paint((x, y, px, i) => {
      const p = plank(x);
      const n = Math.floor((x / S) * PLANKS);
      gray(px, (0.78 + (at(soft, n * 90, n * 31) - 0.5) * 0.25 + (vein(x, y) - 0.5) * 0.36 + (soft[i] - 0.5) * 0.1) * (1 - smooth(0.05, 0.015, Math.min(p, 1 - p)) * 0.55), 0.02);
    }, true),
    data: paint((x, y, px) => { const p = plank(x); px[0] = (0.55 + (vein(x, y) - 0.5) * 0.4) * (1 - smooth(0.06, 0.015, Math.min(p, 1 - p)) * 0.8); px[1] = 0.88; px[2] = 0; })
  };

  // ---- Pintura gastada: molduras, carros, postes (desconchones y suciedad suaves) ----
  const paintTex = {
    map: paint((x, y, px, i) => {
      const worn = smooth(0.62, 0.72, mid[i] * 0.7 + fine[i] * 0.35);
      gray(px, 0.93 + (soft[i] - 0.5) * 0.12 + (fine[i] - 0.5) * 0.05 - worn * 0.07, worn * 0.02);
    }, true)
  };

  // ---- Marcas del suelo (opacidad): 4 casillas. Arriba: polvo, huella de llanta; abajo: pintura blanca gastada, liso ----
  const marks = paint((x, y, px, i) => {
    const H = S / 2;
    const cx = x % H;
    const cy = y % H;
    px[0] = px[1] = px[2] = 1;
    if (y < H && x < H) {
      const r = Math.hypot(cx - H / 2, cy - H / 2) / (H / 2);
      px[3] = smooth(0.96, 0.25, r + (mid[i] - 0.5) * 0.5) * smooth(0.25, 0.75, mid[i] * 0.5 + fine[i] * 0.3 + soft[i] * 0.4);
    } else if (y < H) {
      // Dos bandas de dibujo en espiga a lo largo de x
      const v = cy / H;
      const band = Math.max(smooth(0.11, 0.07, Math.abs(v - 0.22)), smooth(0.11, 0.07, Math.abs(v - 0.78)));
      const side = v < 0.5 ? v - 0.22 : v - 0.78;
      const block = 0.5 + 0.5 * Math.sin((cx / H) * Math.PI * 2 * 14 + Math.abs(side) * 60);
      px[3] = band * (0.35 + 0.65 * smooth(0.25, 0.6, block)) * smooth(0.2, 0.6, at(mid, x * 2, y) * 0.8 + fine[i] * 0.3);
    } else if (x < H) px[3] = smooth(0.26, 0.5, mid[i] * 0.6 + fine[i] * 0.5);
    else px[3] = 1;
  }, true);
  marks.wrapS = marks.wrapT = THREE.ClampToEdgeWrapping;

  // ---- Flores: matas de tres tonos con recorte (para planos cruzados) ----
  const petals = [];
  {
    const rnd = random(314);
    for (let i = 0; i < 46; i++) petals.push([40 + rnd() * (S - 80), 30 + rnd() * 250, 13 + rnd() * 13, i % 3, rnd() * 6]);
  }
  const PETAL = [[0.98, 0.86, 0.25], [0.97, 0.97, 0.95], [0.93, 0.36, 0.42]];
  const flower = paint((x, y, px, i) => {
    px[0] = 0.24; px[1] = 0.46; px[2] = 0.16;
    // Tallos: rayas que suben abriéndose
    const u = (x - S / 2) / (0.35 + 0.65 * (1 - y / S));
    px[3] = y > 190 && Math.abs(((u + 4000) % 34) - 17) < 4 && Math.abs(x - S / 2) < 215 && fine[i] > 0.2 ? 1 : 0;
    for (const [fx, fy, r, c, a] of petals) {
      const dx = x - fx;
      const dy = y - fy;
      if (Math.abs(dx) > 30 || Math.abs(dy) > 30) continue;
      const d = Math.hypot(dx, dy);
      if (d < r * (0.72 + 0.28 * Math.cos(Math.atan2(dy, dx) * 5 + a))) {
        const core = d < r * 0.28;
        px[0] = core ? 0.75 : PETAL[c][0]; px[1] = core ? 0.5 : PETAL[c][1] * (0.8 + 0.2 * (d / r)); px[2] = core ? 0.1 : PETAL[c][2];
        px[3] = 1;
      }
    }
  }, true);
  flower.wrapS = flower.wrapT = THREE.ClampToEdgeWrapping;

  _set = { sand, street, concrete, grass, siding, shingle, wood, paint: paintTex, marks: { map: marks }, flower: { map: flower } };
  return _set;
}

/** Saca las texturas de la tarjeta gráfica al cambiar de mapa (los lienzos quedan: al volver, se suben de nuevo). */
export function releasePuebloTextures() {
  for (const t of Object.values(_set ?? {})) {
    t.map.dispose();
    t.data?.dispose();
  }
}
