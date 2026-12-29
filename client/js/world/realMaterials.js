// client/js/world/realMaterials.js
// Materiales realistas (etapa 2 del aspecto de cine): el interruptor de todos los mapas y los del Valle del Cocora. Los del
// Gran Malecón van en realMalecon.js y los del Pueblo atómico y el Carguero en realScenarios.js. Reusa las texturas del terreno (terrainPbr.js):
// no descarga ni sube nada más. Un solo interruptor (REAL.value) los enciende para el mapa y la calidad del momento, sin
// recompilar: apagado, cada material se ve como antes.
// - Roca: proyección por los tres lados en coordenadas de mundo, así el grano mide lo mismo en una piedra chica y en una cueva.
// - Follaje: sin contorno oscuro ni luz por escalones.
// - Fondo: bosque y roca en las montañas de afuera, y nubes de borde suave.
// - Terreno: lo lee terrainPbr.js (bordes de pasto irregulares, sin repetición a lo lejos y orillas mojadas).

import { WATER_LEVEL } from '../../../shared/mapData.js';
import { terrainPbrTextures } from './terrainPbr.js';

/** 1: materiales realistas. Compartido por todos los shaders. */
export const REAL = { value: 0 };

/** Mapas con materiales realistas. */
export const REAL_MAPS = new Set(['cocora', 'malecon_rio', 'pueblo_atomico', 'carguero', 'castillo_san_felipe']);

/** Calidades que pagan las lecturas de más por píxel. */
const REAL_QUALITIES = new Set(['media', 'alta']);

/**
 * ¿Van en este mapa y calidad? `?sinmateriales` los apaga, para comparar.
 * @param {string | undefined} mapId
 * @param {string} qualityId
 */
export function wantsRealMaterials(mapId, qualityId, search = globalThis.location?.search ?? '') {
  return REAL_MAPS.has(mapId) && REAL_QUALITIES.has(qualityId) && !new URLSearchParams(search).has('sinmateriales');
}

/** Se llama en cada fotograma: solo cambia un número. */
export function syncRealMaterials(mapId, qualityId) {
  REAL.value = wantsRealMaterials(mapId, qualityId) ? 1 : 0;
}

/** Capas de los arreglos del terreno (TERRAIN_PBR_LAYERS). */
const ROCK_LAYER = 4;
const MOSS_LAYER = 6;

const ROCK_PARS = `
uniform float uReal;
uniform float uRockTile;
uniform float uRockMoss;
uniform float uRockJoints;
uniform sampler2DArray tPbrAlbedo;
uniform sampler2DArray tPbrNormal;
uniform sampler2DArray tPbrOrm;
varying vec3 vRockWorld;
vec3 rockBump = vec3(0.0);
vec2 rockOrm = vec2(1.0);
float rockHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rockNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(rockHash(i), rockHash(i + vec2(1.0, 0.0)), u.x), mix(rockHash(i + vec2(0.0, 1.0)), rockHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Una cara de la proyección: suma color y ORM y devuelve la inclinación (X e Y de la normal)
vec2 rockFace(vec2 uv, vec2 dx, vec2 dy, float w, inout vec3 col, inout vec2 orm) {
  vec3 at = vec3(uv, ${ROCK_LAYER}.0);
  col += textureGrad(tPbrAlbedo, at, dx, dy).rgb * w;
  orm += textureGrad(tPbrOrm, at, dx, dy).rg * w;
  return (textureGrad(tPbrNormal, at, dx, dy).rg * 2.0 - 1.0) * w;
}
`;

const ROCK_COLOR = `
if (uReal > 0.5) {
  vec3 rN = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
  // Hacia dónde mira de verdad la cara (la normal suavizada de una piedra de pocas caras miente, y la textura se estiraba)
  vec3 rW = pow(abs(normalize(cross(dFdx(vRockWorld), dFdy(vRockWorld)))) + 0.001, vec3(5.0));
  rW /= rW.x + rW.y + rW.z;
  vec3 rP = vRockWorld / uRockTile;
  vec3 rDx = dFdx(rP);
  vec3 rDy = dFdy(rP);
  vec3 rCol = vec3(0.0);
  vec2 rOrm = vec2(0.0);
  float rSum = 0.0;
  // Casi todos los píxeles miran a un solo lado: las caras sin peso no se leen
  if (rW.x > 0.06) { vec2 t = rockFace(rP.zy, rDx.zy, rDy.zy, rW.x, rCol, rOrm); rockBump += vec3(0.0, t.y, t.x); rSum += rW.x; }
  if (rW.y > 0.06) { vec2 t = rockFace(rP.xz, rDx.xz, rDy.xz, rW.y, rCol, rOrm); rockBump += vec3(t.x, 0.0, t.y); rSum += rW.y; }
  if (rW.z > 0.06) { vec2 t = rockFace(rP.xy, rDx.xy, rDy.xy, rW.z, rCol, rOrm); rockBump += vec3(t.x, t.y, 0.0); rSum += rW.z; }
  rCol /= rSum;
  rockOrm = rOrm / rSum;
  rockBump /= rSum;
  // La textura da el detalle (dividida por su color medio); el tono, un gris cálido con algo del matiz de cada piedra
  vec3 rTone = vec3(0.36, 0.325, 0.275);
  #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR )
    rTone *= mix(vec3(1.0), clamp(vColor.rgb / max(dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.02), 0.6, 1.5), 0.45);
  #endif
  float rBig = rockNoise(vRockWorld.xz * 0.55 + vRockWorld.y * 0.4) * 0.6 + rockNoise(vRockWorld.xz * 1.9 - vRockWorld.y * 1.3) * 0.4;
  vec3 rock = rTone * clamp(rCol / vec3(0.080, 0.092, 0.106), 0.0, 3.0) * (0.72 + rBig * 0.56);
  // Muro de piedra: las juntas salen del dibujo de sus piedras
  if (uRockJoints > 0.5) {
    float stone = smoothstep(0.03, 0.3, dot(texture2D(map, vMapUv).rgb, vec3(0.3333)));
    rock *= mix(0.3, 1.0, stone);
    rockOrm.x *= mix(0.45, 1.0, stone);
  }
  // Musgo: arriba y en las grietas, a parches
  float moss = uRockMoss * smoothstep(0.35, 0.8, rN.y + (rBig - 0.5) * 0.9 + (0.75 - rockOrm.x) * 0.5);
  if (moss > 0.01) {
    vec3 mTex = textureGrad(tPbrAlbedo, vec3(rP.xz * 1.7, ${MOSS_LAYER}.0), rDx.xz * 1.7, rDy.xz * 1.7).rgb / vec3(0.1246, 0.1587, 0.0349);
    rock = mix(rock, vec3(0.085, 0.105, 0.032) * clamp(mTex, 0.25, 2.2), moss * 0.85);
    rockOrm.y = mix(rockOrm.y, 1.0, moss);
  }
  // Franja mojada junto al agua: más oscura y con brillo
  float wet = 1.0 - smoothstep(${WATER_LEVEL.toFixed(2)} + 0.12, ${WATER_LEVEL.toFixed(2)} + 0.5, vRockWorld.y + (rBig - 0.5) * 0.3);
  rock *= mix(1.0, 0.5, wet);
  rockOrm.y = mix(rockOrm.y, 0.35, wet);
  diffuseColor.rgb = rock * mix(1.0, rockOrm.x, 0.6);
}
`;

/**
 * Roca realista sobre un MeshStandardMaterial (instanciado o no). Sin las texturas del terreno (calidad mínima, teléfonos)
 * el material queda igual.
 * @param {import('three').MeshStandardMaterial} mat
 * @param {{ tile?: number, moss?: number, joints?: boolean }} [opts] tile: metros que mide la textura; moss: cuánto musgo (0..1);
 *   joints: conserva las juntas y el relieve del dibujo del material (muros)
 */
export function applyRockRealism(mat, { tile = 2.6, moss = 1, joints = false } = {}) {
  // Las texturas llegan después de crear los materiales compartidos: se miran al compilar
  mat.customProgramCacheKey = () => (terrainPbrTextures() ? 'rock-real-v1' : 'rock-plain');
  mat.onBeforeCompile = (shader) => {
    const t = terrainPbrTextures();
    if (!t) return;
    Object.assign(shader.uniforms, {
      uReal: REAL, uRockTile: { value: tile }, uRockMoss: { value: moss }, uRockJoints: { value: joints ? 1 : 0 },
      tPbrAlbedo: { value: t.albedo }, tPbrNormal: { value: t.normal }, tPbrOrm: { value: t.orm }
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  #ifdef USE_INSTANCING
    vRockWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  #else
    vRockWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROCK_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${ROCK_COLOR}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (uReal > 0.5) roughnessFactor = clamp(rockOrm.y, 0.3, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uReal > 0.5) {
  float rockFade = mix(1.5, 0.5, smoothstep(12.0, 70.0, length(vViewPosition)));
  normal = normalize(mix(nonPerturbedNormal, normal, uRockJoints) + (viewMatrix * vec4(rockBump * rockFade, 0.0)).xyz);
}`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nif (uReal > 0.5) reflectedLight.indirectDiffuse *= rockOrm.x;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (uReal > 0.5) totalEmissiveRadiance *= 0.35;');
  };
  return mat;
}

/**
 * Luz del follaje: con REAL, una rampa continua que envuelve la hoja en vez de los cuatro escalones del estilo de dibujo.
 * El contorno oscuro lo quita materials.js con `uReal`.
 * @param {{ uniforms: Record<string, unknown>, fragmentShader: string }} shader
 */
export function injectSoftFoliageLight(shader) {
  shader.uniforms.uReal = REAL;
  shader.fragmentShader = `uniform float uReal;\n${shader.fragmentShader}`.replace(
    // Las hojas de una lámina llevan la normal hacia arriba por las dos caras: three la voltea por detrás y salían negras
    '#include <normal_fragment_begin>',
    `#include <normal_fragment_begin>
#ifdef DOUBLE_SIDED
  if (uReal > 0.5) normal *= faceDirection;
#endif`
  ).replace(
    '#include <gradientmap_pars_fragment>',
    `uniform sampler2D gradientMap;
vec3 getGradientIrradiance(vec3 normal, vec3 lightDirection) {
  float dotNL = dot(normal, lightDirection);
  if (uReal > 0.5) return vec3(mix(0.24, 1.0, smoothstep(-0.55, 0.95, dotNL)));
  return vec3(texture2D(gradientMap, vec2(dotNL * 0.5 + 0.5, 0.0)).r);
}`
  );
}

/**
 * Pasto en tarjetas: la base se funde con el suelo (color y borde deshilachado) en vez de terminar en un corte recto.
 * @param {{ fragmentShader: string }} shader ya con injectSoftFoliageLight
 */
export function injectGrassRoots(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <alphatest_fragment>',
    `if (uReal > 0.5) {
    float root = 1.0 - smoothstep(0.0, 0.42, vMapUv.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.118, 0.032), root * 0.75);
    diffuseColor.a *= smoothstep(0.02, 0.2, vMapUv.y + 0.13 * fract(sin(floor(vMapUv.x * 46.0) * 91.7) * 437.5));
  }
  #include <alphatest_fragment>`
  );
}

/** Ruido y dosel de bosque visto de lejos: copas redondas con la luz arriba. */
export const FAR_PARS = `
uniform float uReal;
vec2 farHash(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float farNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(farHash(i).x, farHash(i + vec2(1.0, 0.0)).x, u.x), mix(farHash(i + vec2(0.0, 1.0)).x, farHash(i + vec2(1.0, 1.0)).x, u.x), u.y);
}
float farFbm(vec2 p) { return farNoise(p) * 0.55 + farNoise(p * 2.3 + 7.1) * 0.3 + farNoise(p * 5.1 + 3.7) * 0.15; }
// Relieve de ruido con la luz desde +y (donde sube, claro; donde baja, sombra): copas de tamaños mezclados, sin celdas
float farCanopy(vec2 p) {
  p += (farNoise(p * 0.7) - 0.5) * 1.6;
  float rise = farNoise(p) - farNoise(p + vec2(0.12, 0.38));
  float fine = farNoise(p * 2.7 + 11.3) - farNoise(p * 2.7 + vec2(11.4, 11.7));
  return clamp(0.5 + rise * 0.85 + fine * 0.5 + (farNoise(p * 6.3) - 0.5) * 0.25, 0.08, 1.15);
}
`;

/**
 * Laderas de fuera del mapa: bosque de copas y roca con textura, en vez del dibujo de manchas y rayas.
 * Va después de injectHillside (horizonLandscape.js), que declara vHillPos.
 */
export function injectRealHillside(shader) {
  const t = terrainPbrTextures();
  shader.uniforms.uReal = REAL;
  if (t) shader.uniforms.tPbrAlbedo = { value: t.albedo };
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FAR_PARS}\n${t ? 'uniform sampler2DArray tPbrAlbedo;' : ''}`)
    .replace('diffuseColor.rgb *= mix(0.38 + canopy * 1.45', `if (uReal > 0.5) {
      vec2 hp = vHillPos.xz;
      float woods = farCanopy(hp / 6.0) * 0.6 + farCanopy(hp / 19.0) * 0.4;
      float broad = farFbm(hp * 0.012);
      float cliff = 0.5;
      ${t ? `vec2 cp = vec2(vHillPos.x + vHillPos.z, vHillPos.y * 1.4);
      cliff = dot(texture(tPbrAlbedo, vec3(cp / 95.0, ${ROCK_LAYER}.0)).rgb + texture(tPbrAlbedo, vec3(cp.yx / 31.0, ${ROCK_LAYER}.0)).rgb, vec3(1.8));` : ''}
      vec3 forest = mix(vec3(0.045, 0.075, 0.028), vec3(0.1, 0.125, 0.045), broad) * (0.35 + woods * 1.3);
      vec3 stoneC = vec3(0.21, 0.205, 0.19) * (0.35 + cliff * 1.3) * (0.75 + broad * 0.5);
      // El bosque trepa por la roca a manchones
      diffuseColor.rgb = mix(forest, stoneC, smoothstep(0.35, 0.65, rocky + (broad - 0.5) * 0.9));
    } else diffuseColor.rgb *= mix(0.38 + canopy * 1.45`);
}

/** Anillo de cordilleras pintadas: conserva sus siluetas y sus tonos de lejanía, y cambia manchas y palmitas por bosque. */
export function injectRealPanorama(shader) {
  shader.uniforms.uReal = REAL;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FAR_PARS}`)
    .replace('#include <map_fragment>', `#include <map_fragment>
  if (uReal > 0.5) {
    vec4 wide = texture2D(map, vMapUv, 3.6);
    vec2 pm = vMapUv * vec2(1450.0, 350.0);
    float gully = farFbm(pm * vec2(0.03, 0.009) + farFbm(pm * 0.012) * 2.0);
    float woods = farCanopy(pm / 7.0) * 0.55 + farCanopy(pm / 26.0) * 0.45;
    vec3 tone = wide.rgb / max(wide.a, 0.2);
    // Más lejos (arriba) más bruma: menos detalle y menos color
    float haze = smoothstep(0.35, 0.85, vMapUv.y);
    tone = mix(tone, vec3(dot(tone, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.94, 1.0, 1.02), 0.3 + haze * 0.3);
    float shade = (0.42 + woods * 0.85) * (0.6 + gully * 0.8);
    diffuseColor.rgb = diffuse * tone * mix(shade, 0.8 + gully * 0.4, haze * 0.65);
    diffuseColor.a = texture2D(map, vMapUv, 1.5).a;
  }`);
}

/**
 * Nubes: cada malla se dibuja como un elipsoide de vapor. La densidad sale de por dónde lo cruza la mirada, no de la
 * superficie, así que no se ven las caras ni el borde recortado.
 * @param {import('three').Material} mat material instanciado de una capa de la nube (posiciones normalizadas a -1..1)
 */
export function applySoftClouds(mat) {
  mat.customProgramCacheKey = () => 'real-cloud-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uReal = REAL;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCloudAt;\nvarying vec3 vCloudEye;\nvarying float vCloudSeed;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  {
    mat4 cloudM = modelMatrix * instanceMatrix;
    vec3 cloudR = vec3(1.0, 0.44, 0.46);
    vCloudAt = position / cloudR;
    vCloudEye = (inverse(cloudM) * vec4(cameraPosition, 1.0)).xyz / cloudR;
    vCloudSeed = float(gl_InstanceID) * 7.31;
  }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FAR_PARS}\nvarying vec3 vCloudAt;\nvarying vec3 vCloudEye;\nvarying float vCloudSeed;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if (uReal > 0.5) {
    vec3 cDir = normalize(vCloudAt - vCloudEye);
    vec3 cNear = vCloudEye - cDir * dot(vCloudEye, cDir); // punto de la mirada más cercano al centro
    vec2 cP = vec2(dot(cNear, normalize(vec3(-cDir.z, 0.0, cDir.x) + 1e-4)), cNear.y);
    float cN = farFbm(cP * vec2(3.2, 2.2) + vCloudSeed) + (farFbm(cP * 9.0 - vCloudSeed) - 0.5) * 0.35;
    float cDense = smoothstep(0.72, 0.0, length(cP) + (cN - 0.5) * 0.85);
    diffuseColor.rgb = diffuse * mix(vec3(0.7, 0.74, 0.8), vec3(1.0), smoothstep(-0.5, 0.45, cP.y + (cN - 0.5) * 0.9));
    diffuseColor.a = opacity * cDense;
    normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  }`);
  };
  return mat;
}
