// client/js/core/cineLook.js
// Filtro de cine: la paleta de cada mapa. El cálculo del color se hace una vez en la CPU y queda en una tabla 3D (LUT) que
// la GPU consulta con una sola lectura por píxel (core/postFx.js, y core/upscaler.js cuando el gobernador apaga el
// posproceso: así el color no salta). Todo va en sRGB, que es como se ve en pantalla.
// Regla de juego: un rival en la sombra se tiene que seguir viendo. Las paletas no bajan lo oscuro (test/cineLook.test.js).

import * as THREE from 'three';
import { isMaleconMapId } from '../../../shared/maps.js';

/** Lado de la tabla: 32 es lo usual; con filtro lineal no se notan escalones. */
export const LUT_SIZE = 32;

/**
 * @typedef {object} CinePalette
 * @property {number} contrast fuerza de la curva en S (0: recta)
 * @property {number} pivot gris que la curva deja igual
 * @property {number} black a dónde sube el negro (neblina)
 * @property {number} white a dónde baja el blanco (el cielo no se quema)
 * @property {number} saturation color en general
 * @property {number} greens color de los verdes, además de lo anterior: el pasto vivo es lo que más parece de dibujo
 * @property {number} olive cuánto rojo se les suma a los verdes (menta → oliva)
 * @property {number} teals color de los turquesas y celestes, además de lo general (agua y cielo)
 * @property {readonly number[]} shadows tinte que se suma en lo oscuro
 * @property {readonly number[]} highlights tinte que se suma en lo claro
 */

/** @param {CinePalette} p */
const palette = (p) => Object.freeze(p);

/** Una paleta por mapa (ids de shared/maps.js; los sectores del Malecón comparten la suya) y la neutra, para el resto. */
export const CINE_PALETTES = Object.freeze({
  neutral: palette({ contrast: 0.26, pivot: 0.45, black: 0.028, white: 0.97, saturation: 0.82, greens: 0.76, olive: 0.05, teals: 0.8, shadows: [-0.014, 0, 0.02], highlights: [0.024, 0.008, -0.022] }),
  // Montaña fría y con neblina: pasto oliva, agua de río y no de piscina, sombras azuladas
  cocora: palette({ contrast: 0.26, pivot: 0.44, black: 0.045, white: 0.955, saturation: 0.78, greens: 0.7, olive: 0.07, teals: 0.62, shadows: [-0.02, 0.002, 0.034], highlights: [0.022, 0.01, -0.02] }),
  // Tarde caliente del Caribe: luces doradas y sombras verde azuladas
  malecon_rio: palette({ contrast: 0.32, pivot: 0.45, black: 0.03, white: 0.97, saturation: 0.86, greens: 0.74, olive: 0.07, teals: 0.72, shadows: [-0.026, 0.004, 0.024], highlights: [0.075, 0.024, -0.07] }),
  // Desierto de pruebas: polvo amarillento y color gastado
  pueblo_atomico: palette({ contrast: 0.3, pivot: 0.45, black: 0.04, white: 0.96, saturation: 0.72, greens: 0.7, olive: 0.085, teals: 0.7, shadows: [-0.002, 0.002, 0.006], highlights: [0.055, 0.026, -0.055] }),
  // Alta mar: acero, gris azulado
  carguero: palette({ contrast: 0.3, pivot: 0.45, black: 0.036, white: 0.96, saturation: 0.72, greens: 0.76, olive: 0.03, teals: 0.66, shadows: [-0.026, 0, 0.032], highlights: [-0.012, 0.004, 0.012] }),
  // Cartagena al sol: piedra coralina cálida y mar turquesa
  castillo_san_felipe: palette({ contrast: 0.3, pivot: 0.45, black: 0.032, white: 0.97, saturation: 0.84, greens: 0.76, olive: 0.06, teals: 0.74, shadows: [-0.02, 0.002, 0.022], highlights: [0.06, 0.022, -0.055] })
});

/** De noche la escena ya es oscura y azul: menos curva, menos tinte y el azul menos apagado (o queda gris). */
const NIGHT_STRENGTH = 0.45;
const nightPalettes = new Map();

/**
 * @param {string | undefined} mapId
 * @param {boolean} night
 * @returns {CinePalette}
 */
export function paletteFor(mapId, night) {
  const day = (isMaleconMapId(mapId) ? CINE_PALETTES.malecon_rio : CINE_PALETTES[mapId]) ?? CINE_PALETTES.neutral;
  if (!night) return day;
  let p = nightPalettes.get(day);
  if (!p) {
    const soft = (v) => v * NIGHT_STRENGTH;
    const mute = (v) => 1 - soft(1 - v);
    p = palette({
      ...day, contrast: soft(day.contrast), black: day.black * 0.7, saturation: mute(day.saturation),
      teals: mute(day.teals), olive: soft(day.olive), shadows: day.shadows.map(soft), highlights: day.highlights.map(soft)
    });
    nightPalettes.set(day, p);
  }
  return p;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lumaOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Un color por la paleta.
 * @param {readonly number[]} rgb sRGB 0..1
 * @param {CinePalette} p
 * @returns {number[]}
 */
export function gradeColor(rgb, p) {
  const gamma = 1 + p.contrast;
  const [r, g, b] = rgb.map((v) => {
    const s = v < p.pivot ? p.pivot * (v / p.pivot) ** gamma : 1 - (1 - p.pivot) * ((1 - v) / (1 - p.pivot)) ** gamma;
    return p.black + s * (p.white - p.black);
  });
  const y = lumaOf(r, g, b);
  // Cuánto manda el verde sobre los otros dos (0..1): solo esos colores se apagan de más
  const greenness = clamp01((rgb[1] - Math.max(rgb[0], rgb[2])) * 4);
  const tealness = clamp01((Math.min(rgb[1], rgb[2]) - rgb[0]) * 4);
  // Un rojo encendido conserva su color: el contorno de los enemigos, la sangre y los avisos
  const redness = clamp01((rgb[0] - Math.max(rgb[1], rgb[2]) - 0.35) * 3);
  const muted = p.saturation * (1 + (p.greens - 1) * greenness) * (1 + (p.teals - 1) * tealness);
  const saturation = muted + (1 - muted) * redness;
  const dark = (1 - y) ** 2;
  const light = y * y;
  // Lo que gana el rojo lo pierde el azul: el verde cambia de tono y no de brillo
  const olive = p.olive * greenness;
  const tint = [olive, 0, -olive];
  return [r, g, b].map((v, i) => clamp01(y + (v - y) * saturation + tint[i] + p.shadows[i] * dark + p.highlights[i] * light));
}

/**
 * La tabla de una paleta: RGBA de 8 bits, con el rojo en x, el verde en y y el azul en z.
 * @param {CinePalette} p
 */
export function buildLut(p) {
  const n = LUT_SIZE;
  const data = new Uint8Array(n ** 3 * 4);
  let at = 0;
  for (let b = 0; b < n; b++) {
    for (let g = 0; g < n; g++) {
      for (let r = 0; r < n; r++) {
        const c = gradeColor([r / (n - 1), g / (n - 1), b / (n - 1)], p);
        for (const v of c) data[at++] = Math.round(v * 255);
        data[at++] = 255;
      }
    }
  }
  return data;
}

const textures = new Map();

/**
 * Textura 3D del mapa, calculada la primera vez que se pide. No se libera: son 128 KB por mapa jugado.
 * @param {string | undefined} mapId
 * @param {boolean} night
 * @returns {THREE.Data3DTexture}
 */
export function cineLut(mapId, night) {
  const p = paletteFor(mapId, night);
  let tex = textures.get(p);
  if (!tex) {
    tex = new THREE.Data3DTexture(buildLut(p), LUT_SIZE, LUT_SIZE, LUT_SIZE);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    textures.set(p, tex);
  }
  return tex;
}

/** GLSL: `cineGrade(tabla, colorSRGB)`. Lee el centro de cada celda, para que el negro y el blanco caigan justo. */
export const CINE_LUT_GLSL = /* glsl */ `
  vec3 cineGrade(highp sampler3D lut, vec3 c) {
    return texture(lut, clamp(c, 0.0, 1.0) * ${((LUT_SIZE - 1) / LUT_SIZE).toFixed(6)} + ${(0.5 / LUT_SIZE).toFixed(6)}).rgb;
  }
`;
