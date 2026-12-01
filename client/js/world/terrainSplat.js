// client/js/world/terrainSplat.js
// Texturas de suelo para el terreno (calles empedradas, senderos, arena y grava del río, roca, tierra y pasto).
// El terreno sigue siendo UNA malla con colores por vértice; aquí se añade a su material toon un muestreo de
// texturas CC0 (client/assets/textures/terrain) mezcladas por vértice según la superficie del mapa (pesos
// "splat"), con coordenadas de mundo. Las transiciones son suaves y no se añade ninguna draw call.

import * as THREE from 'three';

const BASE = '/assets/textures/terrain/';
/** Capas: nombre de archivo y tamaño de la tesela en metros. */
export const TERRAIN_LAYERS = Object.freeze({
  cobble: { file: 'cobble.jpg', tile: 3.2 },
  trail: { file: 'trail.jpg', tile: 4.5 },
  sand: { file: 'sand.jpg', tile: 4.0 },
  riverbed: { file: 'riverbed.jpg', tile: 3.0 },
  rock: { file: 'rock.jpg', tile: 7.0 },
  soil: { file: 'soil.jpg', tile: 4.0 },
  grass: { file: 'grass.jpg', tile: 3.5 }
});

let _textures = null;

/** Carga las 7 texturas (una vez). Si alguna falla, el terreno se queda con sus colores planos. */
export async function preloadTerrainTextures() {
  if (_textures) return _textures;
  const loader = new THREE.TextureLoader();
  const entries = await Promise.all(
    Object.entries(TERRAIN_LAYERS).map(async ([name, layer]) => {
      try {
        const tex = await loader.loadAsync(BASE + layer.file);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return [name, tex];
      } catch (err) {
        console.warn(`[terreno] textura ${layer.file} no disponible:`, err?.message || err);
        return [name, null];
      }
    })
  );
  _textures = Object.fromEntries(entries);
  return _textures;
}

/**
 * Pesos por vértice (dos vec4):
 *   splatA = (adoquín, sendero, arena, lecho del río)   splatB = (roca, tierra, pasto, —)
 * Se rellenan en terrain.js a partir de la superficie del mapa, la pendiente y la cercanía al río.
 */
export function createSplatAttributes(count) {
  return { a: new Float32Array(count * 4), b: new Float32Array(count * 4) };
}

/**
 * Inyecta el muestreo de texturas en el material del terreno (onBeforeCompile). No hace nada si no cargaron.
 * @param {THREE.Material} material
 */
export function applyTerrainSplat(material) {
  const t = _textures;
  if (!t || !t.cobble) return false;
  const uniforms = {};
  for (const [name, layer] of Object.entries(TERRAIN_LAYERS)) {
    uniforms[`tSplat_${name}`] = { value: t[name] };
    uniforms[`tSplatTile_${name}`] = { value: 1 / layer.tile };
  }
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
    const decl = Object.keys(TERRAIN_LAYERS)
      .map((n) => `uniform sampler2D tSplat_${n};\nuniform float tSplatTile_${n};`)
      .join('\n');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${decl}
varying vec4 vSplatA;
varying vec4 vSplatB;
varying vec2 vSplatXZ;
// Muestreo con derivadas explícitas: así se puede saltar cada capa cuando su peso es ~0 sin romper el mipmap
vec3 splatSample(sampler2D tex, float tile, vec2 dx, vec2 dy) { return textureGrad(tex, vSplatXZ * tile, dx * tile, dy * tile).rgb; }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  // Mezcla de capas según los pesos del vértice; el color plano del terreno queda debajo como base.
  // Solo se leen las capas con peso: casi todo el suelo tiene una o dos (antes se leían las 7 en cada píxel,
  // ~2,3 ms de GPU en el pueblo con la UHD 620)
  vec2 sdx = dFdx(vSplatXZ);
  vec2 sdy = dFdy(vSplatXZ);
  const float SPLAT_MIN = 0.004;
  float wSum = vSplatA.x + vSplatA.y + vSplatA.z + vSplatA.w + vSplatB.x + vSplatB.y;
  if (wSum > 0.002) {
    vec3 texCol = vec3(0.0);
    if (vSplatA.x > SPLAT_MIN) texCol += splatSample(tSplat_cobble, tSplatTile_cobble, sdx, sdy) * vSplatA.x;
    if (vSplatA.y > SPLAT_MIN) texCol += splatSample(tSplat_trail, tSplatTile_trail, sdx, sdy) * vSplatA.y;
    if (vSplatA.z > SPLAT_MIN) texCol += splatSample(tSplat_sand, tSplatTile_sand, sdx, sdy) * vSplatA.z;
    if (vSplatA.w > SPLAT_MIN) texCol += splatSample(tSplat_riverbed, tSplatTile_riverbed, sdx, sdy) * vSplatA.w;
    if (vSplatB.x > SPLAT_MIN) texCol += splatSample(tSplat_rock, tSplatTile_rock, sdx, sdy) * vSplatB.x;
    if (vSplatB.y > SPLAT_MIN) texCol += splatSample(tSplat_soil, tSplatTile_soil, sdx, sdy) * vSplatB.y;
    diffuseColor.rgb = mix(diffuseColor.rgb, texCol / wSum * 1.08, clamp(wSum, 0.0, 1.0) * 0.9);
  }
  // Pasto: se conserva su color estilizado y la textura solo aporta detalle de luminosidad
  if (vSplatB.z > SPLAT_MIN) {
    float gl = dot(splatSample(tSplat_grass, tSplatTile_grass, sdx, sdy), vec3(0.3333));
    diffuseColor.rgb *= mix(1.0, 0.7 + gl * 1.25, vSplatB.z * 0.55);
  }
}`
      );
  };
  material.customProgramCacheKey = () => 'terrain-splat-v2';
  material.needsUpdate = true;
  return true;
}
