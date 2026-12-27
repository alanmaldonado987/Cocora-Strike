// client/js/world/realMalecon.js
// Materiales realistas del Gran Malecón, con el mismo interruptor REAL del Cocora (realMaterials.js). Al terminar de armar el
// mapa se recorren sus mallas y cada material recibe el parche de lo que es: pasto, asfalto, piso, muro, seto, hoja, árbol
// lejano o monte. No descarga nada: el grano y el relieve salen de las texturas del suelo del Cocora (terrainPbr.js), que ya
// están cargadas. Apagado, cada material se ve como antes. La malla y las colisiones no cambian.
import * as THREE from 'three';
import { FAR_PARS, REAL } from './realMaterials.js';
import { terrainPbrTextures } from './terrainPbr.js';
import { leafPars } from './realLeaves.js';

/** Capas de los arreglos del terreno (TERRAIN_PBR_LAYERS) y su color medio (lineal): dividiendo por él queda solo el detalle. */
export const LAYER = Object.freeze({
  sand: { id: 2, mean: [0.462, 0.343, 0.165] },
  riverbed: { id: 3, mean: [0.282, 0.272, 0.193] },
  rock: { id: 4, mean: [0.08, 0.092, 0.106] },
  soil: { id: 5, mean: [0.1, 0.058, 0.041] },
  grass: { id: 6, mean: [0.126, 0.16, 0.035] }
});

/** Color de la hoja al sol (lineal) de cada especie; el nombre es el comienzo del de su material en el GLB. */
export const MALECON_LEAVES = Object.freeze({
  roble: [0.115, 0.2, 0.048],
  mangrove: [0.1, 0.18, 0.05],
  grape: [0.125, 0.2, 0.05],
  palm: [0.125, 0.2, 0.045],
  shrub: [0.12, 0.2, 0.052]
});

/** Color de las flores (lineal): roble morado y trinitaria. */
const BLOSSOM = Object.freeze({ roble: [0.72, 0.33, 0.6], trinitaria: [0.62, 0.07, 0.25] });

const GRASS_RE = /grass|lawn|inland_terrain|NorthBackGround|PastureTerrain|Countryside|OutsideField|islands_and_tree_pits|mangrove_buffer_ground|playground_mound|planting_beds/i;
const HEDGE_RE = /hedge/i;
const SKIP_RE = /water|stall|counter|fascia|board|glass|glaz|window|steel|metal|galvan|graphite|railing|fenc|net|mesh|marking|line|stripe|sign|banner|flag|light|lamp|led|ferris|cabin|wheel|carousel|turf|painted|canopy|umbrella|rack|crate|cardboard|pallet|plant|tank|rust|zinc|wood|timber|cow/i;
const FLOOR_RE = /paver|paving|adoquin|riverwalk|plaza|floor|slab|sand|dirt|gravel|track|ciclorruta|pave|trim|ledge|losa|superficie|silts|deck_(1|4)|ramps_(1|4)|court/i;
const WALL_RE = /wall|concrete|curb|coping|plinth|shell|roof|border|spine|footing|edge|abutment|hormigon/i;

/**
 * Qué parche le toca a un material. Pura, para poder probarla.
 * @param {{ names: string, type: string, matName?: string, kind?: string, color?: number[], hasMap?: boolean, alphaTest?: number,
 *   transparent?: boolean, metalness?: number, flat?: number }} m color: medio, lineal (textura × color); flat: parte de su
 *   área que mira hacia arriba (0..1)
 * @returns {'grass' | 'asphalt' | 'floor' | 'wall' | 'hedge' | 'leaf' | 'frond' | 'blossom' | 'core' | 'farTree' | 'woods' | null}
 */
export function maleconMaterialKind({ names, type, matName = '', kind, color = [1, 1, 1], hasMap = false, alphaTest = 0, transparent = false, metalness = 0, flat = 0 }) {
  // Las vías se reconocen por el nombre, que comparten bordillos, andenes y pintura: el asfalto además es oscuro y gris
  if (kind === 'asphalt') {
    const hi = Math.max(...color);
    if (hi < 0.14 && Math.min(...color) > hi * 0.5) return kind;
  } else if (kind) return kind;
  if (type === 'MeshLambertMaterial') {
    if (/^arbol_lejano/.test(matName)) return 'farTree';
    if (/_leaflet_mat$/.test(matName)) return 'frond';
    if (/_leaf_mat$/.test(matName) && !/^taruya/.test(matName)) return 'leaf';
    if (/_(blossom|bracts)_mat$/.test(matName)) return 'blossom';
    if (/_core_mat$|^palm_crown_mat$/.test(matName)) return 'core';
    return null;
  }
  if (type !== 'MeshStandardMaterial' || transparent || alphaTest > 0 || metalness > 0.35) return null;
  if (HEDGE_RE.test(names)) return 'hedge';
  if (GRASS_RE.test(names)) return 'grass';
  if (SKIP_RE.test(`${names} ${matName}`)) return null;
  if (FLOOR_RE.test(`${names} ${matName}`)) return 'floor';
  if (WALL_RE.test(`${names} ${matName}`)) return 'wall';
  const [r, g, b] = color;
  if (g > r * 1.25 && g > b * 1.6) return hasMap && flat > 0.6 ? 'grass' : g < 0.35 ? 'hedge' : null;
  if (hasMap) return flat > 0.85 ? 'floor' : null;
  // Paredes y losas sin nombre, hechas por código: claras y sin color
  const hi = Math.max(r, g, b);
  return hi > 0.2 && Math.min(r, g, b) > hi * 0.55 && metalness < 0.1 ? 'wall' : null;
}

// En el marco del corredor (el mapa va girado 45°): en el del mundo, los muros quedan justo en diagonal y el lado al que miran
// cambiaba de un píxel al otro
const WORLD_VERTEX = `
  #ifdef USE_INSTANCING
    vRealAt = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  #else
    vRealAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif
  vRealAt = vec3((vRealAt.x + vRealAt.z) * 0.70710678, vRealAt.y, (vRealAt.z - vRealAt.x) * 0.70710678);`;

export const GROUND_PARS = `
${FAR_PARS}
uniform sampler2DArray tPbrAlbedo;
uniform sampler2DArray tPbrNormal;
uniform sampler2DArray tPbrOrm;
varying vec3 vRealAt;
vec3 realBump = vec3(0.0);
vec2 realOrm = vec2(1.0);
// Lee una capa: color sobre su medio, y deja el relieve (en el plano leído) y la rugosidad
vec3 realLayer(vec2 uv, vec2 dx, vec2 dy, float id, vec3 mean, out vec2 tilt) {
  vec3 at = vec3(uv, id);
  tilt = textureGrad(tPbrNormal, at, dx, dy).rg * 2.0 - 1.0;
  realOrm = textureGrad(tPbrOrm, at, dx, dy).rg;
  return clamp(textureGrad(tPbrAlbedo, at, dx, dy).rgb / mean, 0.0, 3.0);
}
float realLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

const vec = (a) => `vec3(${a.map((n) => n.toFixed(4)).join(', ')})`;
export const layer = (l, scale) => `realLayer(rp * ${scale.toFixed(4)}, rdx * ${scale.toFixed(4)}, rdy * ${scale.toFixed(4)}, ${l.id}.0, ${vec(l.mean)}, tilt)`;

/** Cuerpo de cada parche de suelo y muro. Entran `rp` (metros), `rdx`, `rdy`; cambian diffuseColor, tilt, realOrm. */
const GROUND = {
  // Césped: hoja de la textura, manchas de verde y seco, y calvas de tierra. A lo lejos cambia de tamaño para que no se repita
  grass: `
    float far = smoothstep(25.0, 110.0, length(vViewPosition));
    vec3 near = ${layer(LAYER.grass, 1 / 2.3)};
    vec2 nearTilt = tilt; vec2 nearOrm = realOrm;
    vec3 wide = ${layer(LAYER.grass, 1 / 11)};
    vec3 blade = mix(near, wide, 0.25 + far * 0.5);
    tilt = nearTilt * (1.0 - far * 0.7);
    realOrm = nearOrm;
    float dry = farFbm(rp * 0.045);
    float patchy = farFbm(rp * 0.31 + 40.0);
    vec3 tone = mix(vec3(0.125, 0.195, 0.045), vec3(0.235, 0.24, 0.085), smoothstep(0.38, 0.72, dry * 0.65 + patchy * 0.35));
    vec3 lawn = tone * mix(vec3(1.0), blade, 0.7) * (0.85 + patchy * 0.4);
    float bare = smoothstep(0.7, 0.86, patchy * 0.6 + farNoise(rp * 1.7) * 0.25 + dry * 0.25);
    if (bare > 0.01) {
      vec2 lawnTilt = tilt; vec2 lawnOrm = realOrm;
      vec3 soil = ${layer(LAYER.soil, 1 / 2.6)};
      lawn = mix(lawn, vec3(0.25, 0.2, 0.12) * mix(vec3(1.0), soil, 0.6), bare * 0.6);
      tilt = mix(lawnTilt, tilt, bare); realOrm = mix(lawnOrm, realOrm, bare);
    }
    diffuseColor.rgb = lawn;
    realOrm.y = max(realOrm.y, 0.8);`,
  // Asfalto: agregado, parches de distinta edad, grietas y las dos huellas pulidas por las llantas
  asphalt: `
    vec3 stone = ${layer(LAYER.riverbed, 1 / 1.15)};
    float fade = 1.0 - smoothstep(18.0, 80.0, length(vViewPosition));
    float age = farFbm(rp * 0.07);
    float stain = farFbm(rp * 0.42 + 9.0);
    float crackN = abs(farNoise(rp * 0.55 + farNoise(rp * 2.1) * 0.9) - 0.5);
    float crack = (1.0 - smoothstep(0.0, 0.012, crackN)) * smoothstep(0.5, 0.62, age) * fade;
    // La pintura de los carriles va en la misma textura: conserva su color
    float paint = smoothstep(0.12, 0.3, max(diffuseColor.r, diffuseColor.g));
    vec3 base = mix(mix(diffuseColor.rgb, vec3(0.088, 0.086, 0.082) * (realLum(diffuseColor.rgb) / 0.065), 0.55), diffuseColor.rgb * 0.85, paint);
    diffuseColor.rgb = base * (0.62 + age * 0.55 + stain * 0.35) * mix(1.0, 0.35 + 0.65 * realLum(stone), 0.75 * fade) * (1.0 - crack * 0.65);
    tilt *= 0.7 * fade;
    realOrm.y = 0.94 - 0.22 * smoothstep(0.55, 0.75, stain);`,
  // Pisos: conserva su dibujo (adoquín, losa, arena) y le suma grano, desgaste, juntas con mugre y manchas
  floor: `
    vec3 grit = ${layer(LAYER.sand, 1 / 1.7)};
    float fade = 1.0 - smoothstep(20.0, 90.0, length(vViewPosition));
    float wear = farFbm(rp * 0.12);
    float stain = farFbm(rp * 0.7 + 21.0);
    float speck = farNoise(rp * 23.0) * fade;
    vec3 dust = mix(vec3(realLum(diffuseColor.rgb)) * vec3(1.05, 1.0, 0.9), diffuseColor.rgb, 0.92);
    diffuseColor.rgb = dust * (0.66 + wear * 0.36 + stain * 0.26) * mix(1.0, min(realLum(grit), 1.35), 0.32 * fade) * (1.0 - 0.16 * speck);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.52, 0.5, 0.46), smoothstep(0.62, 0.8, stain) * 0.6);
    tilt *= 0.26 * fade;
    realOrm.x = mix(1.0, realOrm.x, 0.5);
    realOrm.y = 0.9 - 0.18 * smoothstep(0.6, 0.8, stain);`,
  // Muros, bordillos y techos: concreto con poros, chorreaduras de lluvia y el pie sucio
  wall: `
    vec3 grit = ${layer(LAYER.sand, 1 / 2.1)};
    float fade = 1.0 - smoothstep(20.0, 90.0, length(vViewPosition));
    float wear = farFbm(rp * 0.35 + 3.0);
    float drip = farFbm(vec2(rp.x * 1.9, rp.y * 0.13) + 17.0);
    float side = 1.0 - up;
    diffuseColor.rgb = mix(vec3(realLum(diffuseColor.rgb)) * vec3(1.03, 1.0, 0.94), diffuseColor.rgb, 0.8);
    diffuseColor.rgb *= (0.72 + wear * 0.42) * mix(1.0, min(realLum(grit), 1.3), 0.22 * fade);
    diffuseColor.rgb *= 1.0 - side * 0.34 * smoothstep(0.5, 0.75, drip);
    tilt *= 0.16 * fade;
    realOrm = vec2(1.0, 0.88);`,
  // Setos y arbustos de una sola pieza: matas de hoja menuda con sombra entre ellas
  hedge: `
    float leafA = farCanopy(rp * 7.0);
    float leafB = farCanopy(rp * 17.0 + 5.0);
    float clump = farFbm(rp * 1.1);
    diffuseColor.rgb = mix(vec3(0.055, 0.105, 0.026), vec3(0.13, 0.19, 0.05), clump) * (0.1 + leafA * 0.85 + leafB * 0.95);
    float rim = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    if (rim < 0.42 && leafB < 0.75 - rim * 1.2) discard;
    tilt = vec2(leafA - 0.5, leafB - 0.5) * 0.9;
    realOrm = vec2(1.0, 0.9);`,
  // Orilla de enfrente: copas de monte vistas de lejos, sin geometría
  woods: `
    float crowns = farCanopy(rp / 5.5) * 0.6 + farCanopy(rp / 16.0) * 0.4;
    diffuseColor.rgb = mix(vec3(0.04, 0.07, 0.026), vec3(0.095, 0.125, 0.045), farFbm(rp * 0.014)) * (0.35 + crowns * 1.25);
    tilt = vec2(0.0);
    realOrm = vec2(1.0, 1.0);`
};

/** Encadena un parche después de los que ya tenga el material (asfalto gastado, desvanecido del follaje…). */
export function chain(mat, key, patch) {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  // customProgramCacheKey de three devuelve el texto de onBeforeCompile: se fija antes de cambiarlo
  const own = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? prevKey : (() => { const k = prev.toString(); return () => k; })();
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    patch(shader);
  };
  mat.customProgramCacheKey = () => `${own()}|${key}`;
  mat.needsUpdate = true;
  return mat;
}

/**
 * Suelo o muro realista en metros del mundo. Sin las texturas del terreno (calidad mínima) queda igual.
 * @param {THREE.MeshStandardMaterial} mat
 * @param {keyof typeof GROUND} kind
 */
export function applyRealGround(mat, kind) {
  if (mat.userData.realMalecon || !terrainPbrTextures()) return mat;
  mat.userData.realMalecon = kind;
  return chain(mat, `malecon-real-${kind}-v1`, (shader) => {
    const t = terrainPbrTextures();
    Object.assign(shader.uniforms, { uReal: REAL, tPbrAlbedo: { value: t.albedo }, tPbrNormal: { value: t.normal }, tPbrOrm: { value: t.orm } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRealAt;')
      .replace('#include <project_vertex>', `#include <project_vertex>${WORLD_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_PARS}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
if (uReal > 0.5) {
  // Se lee por el lado al que mira la cara: así el grano mide lo mismo en el piso y en un muro
  vec3 wdx = dFdx(vRealAt);
  vec3 wdy = dFdy(vRealAt);
  vec3 face = abs(normalize(cross(wdx, wdy)));
  float up = step(max(face.x, face.z), face.y);
  float sideX = (1.0 - up) * step(face.z, face.x);
  vec2 rp = up > 0.5 ? vRealAt.xz : (sideX > 0.5 ? vRealAt.zy : vRealAt.xy);
  vec2 rdx = up > 0.5 ? wdx.xz : (sideX > 0.5 ? wdx.zy : wdx.xy);
  vec2 rdy = up > 0.5 ? wdy.xz : (sideX > 0.5 ? wdy.zy : wdy.xy);
  vec2 tilt = vec2(0.0);
  ${GROUND[kind]}
  realBump = up > 0.5 ? vec3(tilt.x, 0.0, tilt.y) : (sideX > 0.5 ? vec3(0.0, tilt.y, tilt.x) : vec3(tilt.x, tilt.y, 0.0));
  realBump = vec3((realBump.x - realBump.z) * 0.70710678, realBump.y, (realBump.x + realBump.z) * 0.70710678);
  roughnessFactor = clamp(realOrm.y, 0.3, 1.0);
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uReal > 0.5) normal = normalize(normal + (viewMatrix * vec4(realBump, 0.0)).xyz);`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nif (uReal > 0.5) reflectedLight.indirectDiffuse *= mix(1.0, realOrm.x, 0.8);');
  });
}

const LEAF_PARS = `
${FAR_PARS}
uniform float uLeafMean;
${leafPars(false, 'uLeafMean')}
float leafy = 0.0;
`;

const LEAF_COLOR = {
  // Un ramillete por tarjeta, de más de un metro: se cambia por muchos pequeños en capas, como en el Cocora
  leaf: `
    vec2 off = vec2(vLeafSeed * 7.0);
    vec2 lf = lfLayers(vMapUv * 2.3 + off, vec2(1.15) + off, 1.02);
    float old = smoothstep(0.72, 0.88, farNoise(vLeafAt.xz * 1.6 + vLeafAt.y * 1.1 + vLeafSeed * 31.0));
    float flatOn = abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition)));
    diffuseColor.rgb = mix(uLeafTone, uLeafTone * vec3(1.7, 1.12, 0.7), old * 0.6) * lf.x;
    diffuseColor.a = lf.y * smoothstep(0.04, 0.2, flatOn);
    leafy = 1.0;`,
  // Flores: racimos pequeños, entre rosado y lila
  blossom: `
    vec2 off = vec2(vLeafSeed * 7.0);
    vec2 lf = lfLayers(vMapUv * 2.6 + off, vec2(1.3) + off, 1.1);
    float hue = lfHash(floor(vMapUv * 2.6 + off) + 3.0);
    diffuseColor.rgb = mix(uLeafTone, uLeafTone.zyx, hue * 0.5) * lf.x;
    diffuseColor.a = lf.y;`,
  // Hojas de palma: el dibujo de la textura con el verde de la especie; alguna rama vieja, amarillenta
  frond: `
    float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / uLeafMean;
    float old = smoothstep(0.7, 0.86, farNoise(vLeafAt.xz * 1.6 + vLeafAt.y * 1.1 + vLeafSeed * 31.0));
    diffuseColor.rgb = mix(uLeafTone, uLeafTone * vec3(1.7, 1.12, 0.7), old * 0.6) * clamp(0.15 + lum * 0.85, 0.2, 1.8);
    leafy = 1.0;`,
  // Relleno de la copa: queda como la sombra que se ve entre las hojas
  core: `
    float clump = farCanopy((vLeafAt.xz + vLeafAt.y * 0.7) * 5.0);
    diffuseColor.rgb = uLeafTone * (0.16 + clump * 0.42);
    leafy = 1.0;`,
  // Árbol lejano (color por vértice): la corteza y las flores se reconocen por su color y se dejan
  farTree: `
    float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    float flower = smoothstep(1.35, 1.9, diffuseColor.r / max(diffuseColor.g, 0.001)) * step(diffuseColor.g, diffuseColor.b);
    leafy = (1.0 - flower) * max(1.0 - smoothstep(0.09, 0.14, lum), step(diffuseColor.r * 1.08, diffuseColor.g));
    vec3 an = abs(normalize(cross(dFdx(vLeafAt), dFdy(vLeafAt))));
    vec2 p = an.y > max(an.x, an.z) ? vLeafAt.xz : (an.x > an.z ? vLeafAt.zy : vLeafAt.xy);
    float crown = farCanopy(p * 1.5 + vLeafSeed * 9.0) * 0.55 + farCanopy(p * 3.7 + 2.0) * 0.45;
    // El borde de la copa se deshilacha
    float rim = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    if (leafy > 0.5 && rim < 0.5 && crown < 0.62 - rim * 0.9) discard;
    diffuseColor.rgb = mix(diffuseColor.rgb, uLeafTone * (0.3 + crown * 1.15), leafy);
    diffuseColor.rgb *= mix(1.0, 0.55 + crown * 0.9, flower);`
};

/**
 * Hojas y copas de los árboles y palmas del Malecón (Lambert, con el desvanecido de foliageFade.js ya puesto).
 * @param {THREE.MeshLambertMaterial} mat
 * @param {keyof typeof LEAF_COLOR} kind
 * @param {number[]} mean color medio de la textura (lineal)
 */
export function applyMaleconLeaves(mat, kind, mean = [0.1, 0.1, 0.1]) {
  if (mat.userData.realMalecon) return mat;
  mat.userData.realMalecon = kind;
  const species = kind === 'blossom' ? mat.name.split('_')[0] : Object.keys(MALECON_LEAVES).find((s) => mat.name.includes(s));
  const tone = MALECON_LEAVES[species] ?? MALECON_LEAVES.roble;
  const mean3 = Math.max(0.02, mean[0] * 0.2126 + mean[1] * 0.7152 + mean[2] * 0.0722);
  return chain(mat, `malecon-real-${kind}-v1`, (shader) => {
    Object.assign(shader.uniforms, { uReal: REAL, tLeaves: { value: mat.map }, uLeafTone: { value: new THREE.Vector3(...(kind === 'blossom' ? BLOSSOM[species] ?? BLOSSOM.roble : tone)) }, uLeafSize: { value: 1 }, uLeafMean: { value: mean3 } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeafAt;\nvarying vec3 vLeafUp;\nvarying float vLeafSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vLeafAt = position;
  vLeafUp = normal;
  vLeafSeed = 0.5;
  #ifdef USE_INSTANCING
    vLeafSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
  #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LEAF_PARS}`)
      // Después del color por vértice, que en el árbol lejano es todo el color
      .replace('#include <color_fragment>', `#include <color_fragment>\nif (uReal > 0.5) {${LEAF_COLOR[kind]}
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(1.2, 1.04, 0.85), vec3(0.82, 0.95, 1.0), vLeafSeed), leafy);
}`)
      // Luz que envuelve la copa: la normal de cada hoja se acerca a la vertical y la cara de atrás no queda negra
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uReal > 0.5 && leafy > 0.5) {
  #ifdef DOUBLE_SIDED
    normal *= faceDirection;
  #endif
  normal = normalize(normal + (viewMatrix * vec4(0.0, 0.9, 0.0, 0.0)).xyz);
}`);
  });
}

/**
 * Horizonte pintado (maleconPanorama.js): el monte de círculos pasa a copas con sombra y bruma, y se quitan las palmas de
 * dibujo. La ciudad se conserva.
 * @param {{ uniforms: Record<string, unknown>, fragmentShader: string }} shader
 * @param {number} height alto de la banda (m)
 */
export function injectRealBand(shader, height) {
  shader.uniforms.uReal = REAL;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FAR_PARS}`)
    .replace('#include <map_fragment>', `#include <map_fragment>
  if (uReal > 0.5) {
    vec2 at = vMapUv * vec2(620.0, ${height.toFixed(1)});
    vec4 soft = texture2D(map, vMapUv, 3.0);
    // Lo delgado (palmas de dibujo) desaparece y el borde de las copas queda irregular
    float crowns = farCanopy(at / 2.6) * 0.5 + farCanopy(at / 7.5) * 0.5;
    diffuseColor.a = min(diffuseColor.a, soft.a + (crowns - 0.5) * 0.7);
    vec3 paint = soft.rgb / max(soft.a, 0.3);
    float green = smoothstep(1.02, 1.2, paint.g / max(max(paint.r, paint.b), 0.001));
    float haze = 0.05 + 0.13 * (1.0 - vMapUv.y);
    vec3 forest = mix(vec3(0.045, 0.078, 0.03), vec3(0.1, 0.13, 0.05), farFbm(at * 0.02)) * (0.35 + crowns * 1.3);
    forest = mix(forest, vec3(0.3, 0.37, 0.4), haze);
    diffuseColor.rgb = diffuse * mix(texture2D(map, vMapUv).rgb * vec3(0.72, 0.75, 0.78), forest, green);
  }`);
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

/** Parte del área de una malla que mira hacia arriba (0..1), con una muestra de sus caras. */
function flatShare(mesh) {
  const pos = mesh.geometry.attributes.position;
  const index = mesh.geometry.index;
  const total = index ? index.count : pos.count;
  const step = Math.max(3, Math.floor(total / 900) * 3);
  let up = 0;
  let all = 0;
  for (let i = 0; i + 2 < total; i += step) {
    const at = (k) => (index ? index.getX(i + k) : i + k);
    _a.fromBufferAttribute(pos, at(0)).applyMatrix4(mesh.matrixWorld);
    _b.fromBufferAttribute(pos, at(1)).applyMatrix4(mesh.matrixWorld).sub(_a);
    _c.fromBufferAttribute(pos, at(2)).applyMatrix4(mesh.matrixWorld).sub(_a);
    const area = _b.cross(_c).length();
    all += area;
    if (Math.abs(_b.y) > 0.8 * area) up += area;
  }
  return all ? up / all : 0;
}

/**
 * Pone el parche que le toca a cada material del mapa ya armado. Un material se clasifica por la primera malla que lo usa.
 * @param {THREE.Object3D[]} roots
 * @param {(mat: THREE.Material) => THREE.Color} averageColor color medio de su textura (lineal)
 * @returns {Record<string, number>} cuántos de cada clase
 */
export function applyRealMalecon(roots, averageColor) {
  const seen = new Set();
  const counts = {};
  for (const root of roots) root?.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!mat || seen.has(mat)) continue;
      seen.add(mat);
      const avg = averageColor(mat);
      if (mat.color) avg.multiply(mat.color);
      const kind = maleconMaterialKind({
        names: o.name, matName: mat.name, type: mat.type, kind: mat.userData.asphalt || mat.userData.asphaltDetail ? 'asphalt' : mat.userData.realKind,
        color: avg.toArray(), hasMap: Boolean(mat.map), alphaTest: mat.alphaTest, transparent: mat.transparent, metalness: mat.metalness ?? 0,
        flat: mat.type === 'MeshStandardMaterial' ? flatShare(o) : 0
      });
      if (!kind) continue;
      counts[kind] = (counts[kind] ?? 0) + 1;
      if (kind in LEAF_COLOR) applyMaleconLeaves(mat, kind, avg.toArray());
      else applyRealGround(mat, kind);
    }
  });
  return counts;
}
