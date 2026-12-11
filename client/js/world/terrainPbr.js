// client/js/world/terrainPbr.js
// Piloto de terreno realista (activar con ?pbr en la URL): el terreno pasa de material toon a PBR
// (MeshStandardMaterial) con color, relieve (normal), rugosidad y oclusión de cada capa del suelo.
//
// - Mismas capas, pesos por vértice (splatA/splatB) y coordenadas de mundo que terrainSplat.js, y la misma mezcla de
//   color (el pasto conserva el tono del mapa), para comparar solo el cambio de material.
// - 7 capas × 3 mapas = 21 texturas: más de las 16 que admite un shader de WebGL. Van en tres texturas en arreglo
//   (sampler2DArray, una capa por suelo): color, normal y ORM (R = oclusión, G = rugosidad).
// - Como en terrainSplat.js, cada píxel solo lee las capas con peso (casi siempre una o dos).
// Texturas: tools/build_terrain_pbr.py (sets CC0 de ambientCG) en client/assets/textures/terrain_pbr/.

import * as THREE from 'three';

const BASE = '/assets/textures/terrain_pbr/';
/** Orden = índice de capa en los arreglos (igual que en tools/build_terrain_pbr.py). Tamaño de la tesela en metros. */
export const TERRAIN_PBR_LAYERS = Object.freeze([
  { name: 'cobble', tile: 3.2 },
  { name: 'trail', tile: 4.5 },
  { name: 'sand', tile: 4.0 },
  { name: 'riverbed', tile: 3.0 },
  { name: 'rock', tile: 7.0 },
  { name: 'soil', tile: 4.0 },
  { name: 'grass', tile: 3.5 }
]);

/** ¿Piloto PBR activo? (?pbr en la URL) */
export function isTerrainPbrEnabled(search = globalThis.location?.search ?? '') {
  return new URLSearchParams(search).has('pbr');
}

let _arrays = null;

async function loadBitmap(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  // Sin conversión de espacio de color (normales y ORM son datos) y con la fila de abajo primero, como flipY en three
  return createImageBitmap(await res.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

/**
 * Una textura en arreglo con una capa por suelo.
 * @param {string} suffix  albedo | normal | orm
 * @param {boolean} srgb
 */
async function loadArray(suffix, srgb) {
  const bitmaps = await Promise.all(TERRAIN_PBR_LAYERS.map((l) => loadBitmap(`${BASE}${l.name}_${suffix}.jpg`)));
  const size = bitmaps[0].width;
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  const layerBytes = size * size * 4;
  const data = new Uint8Array(layerBytes * bitmaps.length);
  bitmaps.forEach((bmp, i) => {
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(bmp, 0, 0, size, size);
    data.set(ctx.getImageData(0, 0, size, size).data, i * layerBytes);
    bmp.close();
  });
  const tex = new THREE.DataArrayTexture(data, size, size, bitmaps.length);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Carga los tres arreglos (una vez). Sin ?pbr o si algo falla, null: el terreno sigue con el material toon. */
export async function preloadTerrainPbr() {
  if (!isTerrainPbrEnabled()) return null;
  if (_arrays) return _arrays;
  try {
    const [albedo, normal, orm] = await Promise.all([loadArray('albedo', true), loadArray('normal', false), loadArray('orm', false)]);
    _arrays = { albedo, normal, orm };
  } catch (err) {
    console.warn('[terreno PBR] no se pudo cargar, sigue el terreno toon:', err?.message || err);
    _arrays = null;
  }
  return _arrays;
}

/** Ya cargado (para que terrain.js elija el material sin esperar). */
export function terrainPbrReady() {
  return Boolean(_arrays);
}

const FRAG_COMMON = `
uniform sampler2DArray tPbrAlbedo;
uniform sampler2DArray tPbrNormal;
uniform sampler2DArray tPbrOrm;
uniform float uPbrTile[7];
uniform float uPbrNormalScale;
uniform float uPbrAoStrength;
uniform float uPbrBrightness;
uniform vec2 uPbrNormalFade;
varying vec4 vSplatA;
varying vec4 vSplatB;
varying vec2 vSplatXZ;
float pbrHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pbrNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(pbrHash(i), pbrHash(i + vec2(1.0, 0.0)), u.x), mix(pbrHash(i + vec2(0.0, 1.0)), pbrHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Suma ponderada de una capa (color, normal en espacio tangente y ORM). Derivadas explícitas: saltar capas sin peso
// no rompe el mipmap.
void pbrLayer(int i, float w, vec2 dx, vec2 dy, inout vec3 col, inout vec3 nrm, inout vec2 orm) {
  float t = uPbrTile[i];
  vec3 uv = vec3(vSplatXZ * t, float(i));
  col += textureGrad(tPbrAlbedo, uv, dx * t, dy * t).rgb * w;
  nrm += (textureGrad(tPbrNormal, uv, dx * t, dy * t).rgb * 2.0 - 1.0) * w;
  orm += textureGrad(tPbrOrm, uv, dx * t, dy * t).rg * w;
}
`;

/**
 * Convierte un MeshStandardMaterial con colores por vértice en el material PBR del terreno.
 * @param {THREE.MeshStandardMaterial} material
 * @returns {boolean} false si las texturas no están cargadas
 */
export function applyTerrainPbr(material) {
  const t = _arrays;
  if (!t) return false;
  const uniforms = {
    tPbrAlbedo: { value: t.albedo },
    tPbrNormal: { value: t.normal },
    tPbrOrm: { value: t.orm },
    uPbrTile: { value: TERRAIN_PBR_LAYERS.map((l) => 1 / l.tile) },
    uPbrNormalScale: { value: 1.0 },
    uPbrAoStrength: { value: 1.0 },
    // Sin la rampa toon el suelo quedaba ~10 % más oscuro que el resto del mundo (medido en 7 vistas)
    uPbrBrightness: { value: 1.12 },
    // Relieve pleno hasta 12 m y 25 % desde 70 m: de lejos el mapa de normales solo parpadeaba (puntos blancos en el pasto)
    uPbrNormalFade: { value: new THREE.Vector2(12, 70) }
  };
  material.userData.terrainPbrUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 splatA;
attribute vec4 splatB;
varying vec4 vSplatA;
varying vec4 vSplatB;
varying vec2 vSplatXZ;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vSplatA = splatA;
vSplatB = splatB;
vSplatXZ = (modelMatrix * vec4(transformed, 1.0)).xz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_COMMON}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  // Capas con peso: color (sin el pasto), normal y ORM (con el pasto)
  vec2 pbrDx = dFdx(vSplatXZ);
  vec2 pbrDy = dFdy(vSplatXZ);
  const float PBR_MIN = 0.004;
  vec3 pbrCol = vec3(0.0);
  vec3 pbrN = vec3(0.0);
  vec2 pbrOrm = vec2(0.0);
  if (vSplatA.x > PBR_MIN) pbrLayer(0, vSplatA.x, pbrDx, pbrDy, pbrCol, pbrN, pbrOrm);
  if (vSplatA.y > PBR_MIN) pbrLayer(1, vSplatA.y, pbrDx, pbrDy, pbrCol, pbrN, pbrOrm);
  if (vSplatA.z > PBR_MIN) pbrLayer(2, vSplatA.z, pbrDx, pbrDy, pbrCol, pbrN, pbrOrm);
  if (vSplatA.w > PBR_MIN) pbrLayer(3, vSplatA.w, pbrDx, pbrDy, pbrCol, pbrN, pbrOrm);
  if (vSplatB.x > PBR_MIN) pbrLayer(4, vSplatB.x, pbrDx, pbrDy, pbrCol, pbrN, pbrOrm);
  if (vSplatB.y > PBR_MIN) pbrLayer(5, vSplatB.y, pbrDx, pbrDy, pbrCol, pbrN, pbrOrm);
  float pbrW = vSplatA.x + vSplatA.y + vSplatA.z + vSplatA.w + vSplatB.x + vSplatB.y;
  if (pbrW > 0.002) diffuseColor.rgb = mix(diffuseColor.rgb, pbrCol / pbrW * 1.08, clamp(pbrW, 0.0, 1.0) * 0.9);
  // Pasto: la textura aporta su variación sobre el tono del mapa (como en terrainSplat.js)
  if (vSplatB.z > PBR_MIN) {
    vec3 gCol = vec3(0.0);
    pbrLayer(6, vSplatB.z, pbrDx, pbrDy, gCol, pbrN, pbrOrm);
    vec3 g1 = gCol / vSplatB.z;
    vec3 base = diffuseColor.rgb;
    const vec3 GRASS_AVG = vec3(0.1246, 0.1587, 0.0349);
    vec3 col = base * mix(vec3(1.0), clamp(g1 / GRASS_AVG, 0.0, 2.5), 0.8);
    float patchN = pbrNoise(vSplatXZ * 0.045) * 0.65 + pbrNoise(vSplatXZ * 0.11 + 5.1) * 0.35;
    col *= 0.76 + patchN * 0.46;
    float dry = smoothstep(0.5, 0.8, pbrNoise(vSplatXZ * 0.012 + 17.3));
    col *= mix(vec3(1.0), vec3(1.22, 1.08, 0.66), dry * 0.7);
    col = mix(col, vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), 0.12);
    diffuseColor.rgb = mix(base, col, vSplatB.z);
  }
  // Pesos que suman más de 1: se normalizan. Menos de 1 (poca capa): el resto es suelo plano, rugoso y sin oclusión
  float pbrTot = pbrW + vSplatB.z;
  if (pbrTot > 1.0) {
    pbrN /= pbrTot;
    pbrOrm /= pbrTot;
  } else {
    pbrN += vec3(0.0, 0.0, 1.0) * (1.0 - pbrTot);
    pbrOrm += vec2(1.0, 0.95) * (1.0 - pbrTot);
  }
  // Un poco de la oclusión en el color: las grietas se leen también al sol
  diffuseColor.rgb *= mix(1.0, pbrOrm.x, 0.45 * uPbrAoStrength) * uPbrBrightness;`
      )
      // Suelo: nunca brillante (los JPEG de rugosidad bajan a ~0,3 en algunas piedras y daban destellos)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness * pbrOrm.y, 0.6, 1.0);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
  {
    // Tangentes de la proyección en XZ (u = x, v = z), en espacio de vista
    vec3 tv = (viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
    vec3 bv = (viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;
    vec3 T = normalize(tv - normal * dot(normal, tv));
    vec3 B = normalize(bv - normal * dot(normal, bv));
    float pbrFade = mix(1.0, 0.25, smoothstep(uPbrNormalFade.x, uPbrNormalFade.y, length(vViewPosition)));
    vec3 nTs = normalize(vec3(pbrN.xy * uPbrNormalScale * pbrFade, max(pbrN.z, 0.05)));
    normal = normalize(T * nTs.x + B * nTs.y + normal * nTs.z);
  }`
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
  {
    float pbrAo = mix(1.0, pbrOrm.x, uPbrAoStrength);
    reflectedLight.indirectDiffuse *= pbrAo;
    reflectedLight.indirectSpecular *= pbrAo;
  }`
      );
  };
  material.customProgramCacheKey = () => 'terrain-pbr-v2';
  material.needsUpdate = true;
  return true;
}
