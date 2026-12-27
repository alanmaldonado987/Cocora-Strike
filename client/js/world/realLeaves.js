// client/js/world/realLeaves.js
// Copas y matas del Cocora con el aspecto de cine (interruptor REAL de realMaterials.js). Las hojas de dibujo de cada
// tarjeta se cambian por muchas más pequeñas, en capas, y las matas lisas se cubren de hojas con el borde deshilachado.
// No cambia la geometría ni las colisiones: todo sale de la misma textura de hojas de los árboles.
import * as THREE from 'three';
import { REAL } from './realMaterials.js';

/**
 * Cómo se ve cada especie. `mode`: card = árbol con hojas de tarjeta; blob = mata cerrada; tone = solo color y luz.
 * `leaf`: color de la hoja al sol (lineal). `size`: hojas por tarjeta (card) o por metro del modelo (blob).
 */
export const REAL_LEAVES = Object.freeze({
  jungleTrees: { mode: 'card', leaf: [0.22, 0.33, 0.075], size: 2.4 },
  cloudTrees: { mode: 'card', leaf: [0.16, 0.275, 0.06], size: 2.2 },
  stealthBushes: { mode: 'blob', leaf: [0.15, 0.25, 0.06], size: 2.1 },
  coffeeBushes: { mode: 'blob', leaf: [0.125, 0.2, 0.062], size: 2.8 },
  waxPalms: { mode: 'tone', leaf: [0.95, 0.86, 0.8], size: 1 },
  junglePalms: { mode: 'tone', leaf: [0.85, 0.86, 0.8], size: 1 },
  guadua: { mode: 'tone', leaf: [1.3, 1.26, 1.2], size: 1 },
  plantains: { mode: 'tone', leaf: [0.85, 0.84, 0.85], size: 1 },
  tallGrass: { mode: 'tone', leaf: [0.85, 0.85, 0.8], size: 1 }
});

/** Textura de hojas (mitad de abajo del atlas de los árboles) y brillo medio de sus hojas, para sacar solo el detalle. */
const leafAtlas = { value: null };
const LEAF_MEAN = 0.0927;

/** @param {THREE.Texture | null} tex la de `cloudTrees` */
export function setLeafAtlas(tex) {
  leafAtlas.value = tex;
}

/**
 * Funciones de los ramilletes. La textura tiene un solo ramillete, que ocupa toda la imagen o su mitad de arriba en V.
 * @param {boolean} halfAtlas
 * @param {string} mean brillo medio de la hoja (GLSL)
 */
export const leafPars = (halfAtlas, mean) => `
uniform sampler2D tLeaves;
uniform vec3 uLeafTone;
uniform float uLeafSize;
varying vec3 vLeafAt;
varying vec3 vLeafUp;
varying float vLeafSeed;
float lfHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 13.7); }
float lfNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(lfHash(i), lfHash(i + vec2(1.0, 0.0)), u.x), mix(lfHash(i + vec2(0.0, 1.0)), lfHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Un ramillete por casilla, girado al azar. x: brillo relativo, y: recorte
vec2 lfCell(vec2 p, vec2 dx, vec2 dy, float salt) {
  vec2 id = floor(p);
  float a = lfHash(id + salt) * 6.2832;
  mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 q = turn * (fract(p) - 0.5) * 0.92 + 0.5;
  vec2 inside = step(vec2(0.01), q) * step(q, vec2(0.99));
  vec2 half1 = vec2(1.0, ${halfAtlas ? '0.5' : '1.0'});
  vec4 s = textureGrad(tLeaves, vec2(q.x, ${halfAtlas ? '0.5 + q.y * 0.5' : 'q.y'}), turn * dx * half1, turn * dy * half1);
  float lum = dot(s.rgb, vec3(0.2126, 0.7152, 0.0722)) / ${mean};
  return vec2(mix(1.0, lum, 0.62) * (0.8 + 0.4 * lfHash(id + salt + 5.3)), s.a * inside.x * inside.y);
}
// ¿El centro del ramillete de p cae a menos de r del centro de la tarjeta? Se quita entero: el borde queda de hojas
float lfNear(vec2 p, vec2 mid, float r) { return step(length(floor(p) + 0.5 - mid), r); }
// Tres capas de ramilletes: la de arriba tapa a la de abajo, que va más oscura. x: brillo, y: cubierto
vec2 lfLayers(vec2 p, vec2 mid, float r) {
  vec2 dx = dFdx(p);
  vec2 dy = dFdy(p);
  vec2 a = lfCell(p, dx, dy, 0.0);
  a.y *= lfNear(p, mid, r);
  if (a.y > 0.5) return a;
  vec2 b = lfCell(p * 1.13 + 0.47, dx * 1.13, dy * 1.13, 17.0);
  b.y *= lfNear(p * 1.13 + 0.47, mid * 1.13 + 0.47, r * 0.95);
  if (b.y > 0.5) return vec2(b.x * 0.74, b.y);
  vec2 c = lfCell(p * 1.31 + vec2(0.21, 0.83), dx * 1.31, dy * 1.31, 41.0);
  c.y *= lfNear(p * 1.31 + vec2(0.21, 0.83), mid * 1.31 + vec2(0.21, 0.83), r * 0.8);
  return vec2(c.x * 0.5, max(max(a.y, b.y), c.y));
}
`;
const LEAF_PARS = leafPars(true, String(LEAF_MEAN));

const COLOR = {
  tone: `
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = mix(vec3(lum), diffuseColor.rgb, 0.72) * uLeafTone * (0.86 + 0.28 * vLeafSeed);`,
  card: `
  if (vMapUv.y > 0.5) {
    vec2 card = vec2(vMapUv.x, vMapUv.y * 2.0 - 1.0);
    vec2 off = vec2(vLeafSeed * 7.0);
    vec2 lf = lfLayers(card * uLeafSize + off, 0.5 * uLeafSize + off, uLeafSize * 0.44);
    // Una tarjeta vista de canto es una raya: se quita
    float flatOn = abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition)));
    diffuseColor.rgb = uLeafTone * lf.x;
    diffuseColor.a = lf.y * smoothstep(0.04, 0.2, flatOn);
    leafy = 1.0;
  } else {
    // Corteza: menos color, vetas a lo largo del tronco y musgo en la cara de arriba
    float around = (vLeafAt.x + vLeafAt.z) * 5.0;
    float grain = lfNoise(vec2(around, vLeafAt.y * 0.9)) * 0.6 + lfNoise(vec2(around * 2.7, vLeafAt.y * 2.6)) * 0.4;
    float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = mix(vec3(0.085, 0.07, 0.052) * 2.0 * clamp(lum * 9.0, 0.5, 1.9) * (0.35 + grain * 1.5), vec3(0.1, 0.125, 0.045), smoothstep(0.25, 0.8, vLeafUp.y) * 0.7);
  }`,
  blob: `
  {
    vec3 an = abs(normalize(cross(dFdx(vLeafAt), dFdy(vLeafAt))));
    vec2 p = an.y > max(an.x, an.z) ? vLeafAt.xz : (an.x > an.z ? vLeafAt.zy : vLeafAt.xy);
    vec2 lf = lfLayers(p * uLeafSize + vLeafSeed * 7.0, vec2(0.0), 1e5);
    diffuseColor.rgb = uLeafTone * (lf.y > 0.5 ? lf.x : 0.22);
    // De canto solo quedan las hojas sueltas: la silueta deja de ser una bola
    float canto = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    if (canto < 0.6 && (lf.y < 0.5 || lf.x < 0.95 - canto * 2.0)) discard;
    leafy = 1.0;
  }`
};

/**
 * Añade el aspecto realista a un material de follaje ya parchado con injectSoftFoliageLight (que declara `uReal`).
 * @param {THREE.Material & { userData: any }} mat
 * @param {string} key especie de REAL_LEAVES
 */
export function applyRealLeaves(mat, key) {
  const look = REAL_LEAVES[key];
  if (!look || mat.userData.realLeaves) return mat;
  mat.userData.realLeaves = key;
  const compile = mat.onBeforeCompile;
  const cacheKey = mat.customProgramCacheKey();
  // Sin la textura de hojas (no cargó) copas y matas quedan como antes
  const ready = () => look.mode === 'tone' || Boolean(leafAtlas.value);
  mat.customProgramCacheKey = () => (ready() ? `${cacheKey}-real-${look.mode}` : cacheKey);
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    if (!ready()) return;
    Object.assign(shader.uniforms, {
      uReal: REAL, tLeaves: leafAtlas, uLeafTone: { value: new THREE.Vector3(...look.leaf) }, uLeafSize: { value: look.size }
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeafAt;\nvarying vec3 vLeafUp;\nvarying float vLeafSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vLeafAt = position;
  vLeafUp = normal;
  #ifdef USE_INSTANCING
    vLeafSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
    vLeafAt *= length(instanceMatrix[1].xyz);
  #else
    vLeafSeed = 0.5;
  #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LEAF_PARS}\nfloat leafy = 0.0;`)
      .replace('#include <map_fragment>', `#include <map_fragment>\nif (uReal > 0.5) {${COLOR[look.mode]}
  // Cada árbol con su verde: unos más secos, otros más hondos
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(1.22, 1.02, 0.8), vec3(0.8, 0.95, 1.0), vLeafSeed), leafy);
}`);
  };
  return mat;
}
