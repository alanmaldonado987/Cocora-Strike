// tools/lib/fpOutfitMask.mjs
// Funciones puras de tools/build_fp_outfits.mjs (máscara de zonas de los brazos de primera persona y muestras de tela de
// cada personaje): clase de cada hueso, piel por color, rasterizado de triángulos en el espacio UV, media local por zona
// y el mayor cuadrado dentro de una zona. Sin dependencias (las prueba test/fpArmsOutfit.test.js).

/**
 * Clase de un hueso por su nombre: 'hand' (muñeca, palma y dedos), 'arm' (brazo, codo, antebrazo y el torso que asome)
 * u 'other'. Sirve para los packs (L_wrist_03, RightHand_05, R_Foretwist1, Joint_3_08...) y para los personajes
 * (LeftHand, LeftForeArm...).
 * @param {string} name
 * @returns {'hand' | 'arm' | 'other'}
 */
export function boneClass(name) {
  const n = String(name || '').toLowerCase();
  if (/wrist|hand|palm|thumb|point|index|middle|ring|pink|joint_3/.test(n)) return 'hand';
  if (/arm|elbow|foretwist|shoulder|clavicle|spine|chest/.test(n)) return 'arm';
  return 'other';
}

/**
 * ¿Parece piel? (r, g, b en 0..255, sRGB). Tonos cálidos (rojo > verde > azul) con algo de saturación y luz: separa la
 * piel de los guantes negros, cafés u oliva y de las mangas de tela. Devuelve 0..1 (borde suave).
 */
export function skinScore(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx < 60 || r < g || g < b * 0.85) return 0;
  const sat = (mx - mn) / mx;
  // Tono en grados (rojo = 0): piel 0..27° (el cuero café de los guantes, ~31°, ya no)
  const hue = mx === mn ? 0 : (60 * (g - b)) / (mx - mn);
  if (hue > 31 || sat < 0.12) return 0;
  const light = Math.min(1, (mx - 60) / 60);
  const satK = Math.min(1, (sat - 0.12) / 0.1) * (sat > 0.75 ? Math.max(0, 1 - (sat - 0.75) / 0.1) : 1);
  const hueK = hue <= 27 ? 1 : 1 - (hue - 27) / 4;
  return Math.max(0, Math.min(1, light * satK * hueK));
}

/**
 * Rasteriza triángulos en una imagen W x H con un valor por vértice interpolado (baricéntricas): cada texel cuyo centro
 * cae dentro de un triángulo recibe el valor; `cover` marca los texels cubiertos. UV de glTF: (0, 0) arriba a la
 * izquierda de la imagen (como la lee GLTFLoader, sin voltear), fuera de 0..1 se llevan a su celda.
 * @param {number} W @param {number} H
 * @param {ArrayLike<number>} uv pares u, v por vértice
 * @param {ArrayLike<number>} index tríos de índices
 * @param {ArrayLike<number>} value un valor por vértice
 * @param {Float32Array} out W*H valores
 * @param {Uint8Array} cover W*H (1 = cubierto)
 */
export function rasterizeUV(W, H, uv, index, value, out, cover) {
  for (let t = 0; t + 2 < index.length; t += 3) {
    const ia = index[t], ib = index[t + 1], ic = index[t + 2];
    // El triángulo se lleva entero a la celda UV de su primer vértice (UV repetidas fuera de 0..1)
    const ou = Math.floor(uv[ia * 2]), ov = Math.floor(uv[ia * 2 + 1]);
    const ax = (uv[ia * 2] - ou) * W, ay = (uv[ia * 2 + 1] - ov) * H;
    const bx = (uv[ib * 2] - ou) * W, by = (uv[ib * 2 + 1] - ov) * H;
    const cx = (uv[ic * 2] - ou) * W, cy = (uv[ic * 2 + 1] - ov) * H;
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(den) < 1e-12) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    const va = value[ia], vb = value[ib], vc = value[ic];
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const wa = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den;
        const wb = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den;
        const wc = 1 - wa - wb;
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
        const i = y * W + x;
        out[i] = wa * va + wb * vb + wc * vc;
        cover[i] = 1;
      }
    }
  }
  return out;
}

/**
 * Extiende los valores de los texels cubiertos a los vecinos sin cubrir (pasadas de 1 px, como el relleno de bordes de
 * un atlas), para que el filtrado bilineal y los mipmaps no mezclen el borde de una isla con el vacío.
 * @param {number} W @param {number} H
 * @param {Float32Array[]} channels canales a extender (se modifican)
 * @param {Uint8Array} cover se modifica (los extendidos pasan a cubiertos)
 * @param {number} passes
 */
export function dilate(W, H, channels, cover, passes) {
  for (let p = 0; p < passes; p++) {
    const add = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (cover[i]) continue;
        let n = 0;
        const sum = channels.map(() => 0);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (!cover[j]) continue;
          n++;
          channels.forEach((c, k) => { sum[k] += c[j]; });
        }
        if (n) add.push([i, sum.map((s) => s / n)]);
      }
    }
    if (!add.length) break;
    for (const [i, vals] of add) {
      cover[i] = 1;
      channels.forEach((c, k) => { c[i] = vals[k]; });
    }
  }
}

/**
 * Media local (caja de lado 2r+1) de `value` contando solo los texels con peso (`weight` 0..1): la media de la luz de la
 * tela alrededor de cada texel sin mezclar zonas (el guante negro no oscurece la media de la manga de al lado).
 * Tablas de sumas (O(W*H)).
 * @param {number} W @param {number} H
 * @param {Float32Array} value
 * @param {Float32Array} weight
 * @param {number} r
 * @returns {Float32Array} media (o 0 donde no hay peso cerca)
 */
export function localMean(W, H, value, weight, r) {
  const S = new Float64Array((W + 1) * (H + 1));
  const N = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let rs = 0, rn = 0;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      rs += value[i] * weight[i];
      rn += weight[i];
      const k = (y + 1) * (W + 1) + (x + 1);
      S[k] = S[k - (W + 1)] + rs;
      N[k] = N[k - (W + 1)] + rn;
    }
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      const a = y0 * (W + 1) + x0, b = y0 * (W + 1) + x1, c = y1 * (W + 1) + x0, d = y1 * (W + 1) + x1;
      const n = N[d] - N[b] - N[c] + N[a];
      out[y * W + x] = n > 1e-6 ? (S[d] - S[b] - S[c] + S[a]) / n : 0;
    }
  }
  return out;
}

/**
 * Mayor cuadrado (alineado a los ejes) lleno de texels marcados en `mask` (programación dinámica). Para cortar la
 * muestra de tela de un personaje de la isla más grande de su manga en el atlas.
 * @param {number} W @param {number} H
 * @param {Uint8Array} mask 1 = sirve
 * @returns {{ x: number, y: number, size: number }} esquina de arriba a la izquierda y lado (px); size 0 si no hay nada
 */
export function largestSquare(W, H, mask) {
  const dp = new Uint16Array(W * H);
  let best = { x: 0, y: 0, size: 0 };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!mask[i]) continue;
      const v = x && y ? 1 + Math.min(dp[i - 1], dp[i - W], dp[i - W - 1]) : 1;
      dp[i] = v;
      if (v > best.size) best = { x: x - v + 1, y: y - v + 1, size: v };
    }
  }
  return best;
}

/** sRGB 0..255 -> lineal 0..1 */
export const srgbToLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
/** lineal 0..1 -> sRGB 0..255 */
export const linearToSrgb = (v) => {
  const x = Math.max(0, Math.min(1, v));
  return Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
};
/** Luminancia lineal (Rec. 709) de un color lineal. */
export const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Mediana por canal de una lista de colores [r, g, b] (0..255): color representativo de una zona sin que lo muevan las
 * costuras, sombras horneadas o bordes de isla.
 * @param {number[][]} colors
 */
export function medianColor(colors) {
  if (!colors.length) return [0, 0, 0];
  return [0, 1, 2].map((k) => {
    const v = colors.map((c) => c[k]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  });
}

/** '#rrggbb' de un color [r, g, b] 0..255 */
export const toHex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/**
 * Distancia (m) de un punto a la muñeca a lo largo del brazo: positiva hacia el codo (sobre el eje del antebrazo),
 * negativa hacia los dedos (sobre el eje de la mano); entre las dos según el peso del punto en huesos de la mano
 * (suave entre 0.3 y 0.7), así la muñeca doblada no saca el dorso de la mano hacia el antebrazo.
 * @param {number[]} p punto @param {number[]} wrist articulación de la muñeca
 * @param {number[]} armDir unitario de la muñeca al codo @param {number[]} handDir unitario de la muñeca a los nudillos
 * @param {number} handWeight 0..1
 */
export function wristDistance(p, wrist, armDir, handDir, handWeight) {
  const v = [p[0] - wrist[0], p[1] - wrist[1], p[2] - wrist[2]];
  const dArm = v[0] * armDir[0] + v[1] * armDir[1] + v[2] * armDir[2];
  const dHand = -(v[0] * handDir[0] + v[1] * handDir[1] + v[2] * handDir[2]);
  const t = Math.max(0, Math.min(1, (handWeight - 0.3) / 0.4));
  const k = t * t * (3 - 2 * t);
  return dArm + (dHand - dArm) * k;
}

/** Rango de la distancia a la muñeca en el canal R de la máscara: R = 0.5 + d / WRIST_RANGE_M (d de -0.2 a 0.2 m). */
export const WRIST_RANGE_M = 0.4;
