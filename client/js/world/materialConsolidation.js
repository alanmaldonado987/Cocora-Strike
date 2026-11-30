// client/js/world/materialConsolidation.js
// Consolidación de materiales para la fusión estática: los materiales que solo difieren en el color (y, en los PBR,
// en la rugosidad y la metalicidad) se reemplazan por uno solo y esos valores pasan a atributos de vértice.
// La imagen es la misma: three multiplica el color difuso por el atributo `color` (en el mismo espacio lineal en que
// guarda material.color) y el parche de shader solo cambia de dónde salen roughness y metalness.

import * as THREE from 'three';

/** Tipos que se consolidan; el resto de materiales se funden como antes (uno por material). */
const COLOR_ONLY_TYPES = new Set(['MeshToonMaterial', 'MeshLambertMaterial']);
const PBR_TYPES = new Set(['MeshStandardMaterial']);

/** Propiedades que no entran en la firma: las que pasan a atributos y las que no cambian el shader ni el aspecto. */
const SKIP_PROPS = new Set(['uuid', 'name', 'id', 'version', 'userData', 'color', 'roughness', 'metalness', 'onBeforeCompile', 'customProgramCacheKey']);

const defaultOnBeforeCompile = THREE.Material.prototype.onBeforeCompile;

/** Atributo de vértice con (rugosidad, metalicidad) para los materiales PBR consolidados. */
export const PBR_ATTRIBUTE = 'pbrRM';

const ROUGHNESS_CHUNK = THREE.ShaderChunk.roughnessmap_fragment.replace('float roughnessFactor = roughness;', 'float roughnessFactor = vPbrRM.x;');
const METALNESS_CHUNK = THREE.ShaderChunk.metalnessmap_fragment.replace('float metalnessFactor = metalness;', 'float metalnessFactor = vPbrRM.y;');

function patchPbrFromAttribute(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nattribute vec2 ${PBR_ATTRIBUTE};\nvarying vec2 vPbrRM;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvPbrRM = ${PBR_ATTRIBUTE};`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vPbrRM;')
    // Los #include aún no están expandidos en onBeforeCompile: se reemplaza el include por su texto modificado
    .replace('#include <roughnessmap_fragment>', ROUGHNESS_CHUNK)
    .replace('#include <metalnessmap_fragment>', METALNESS_CHUNK);
}

function propSignature(v) {
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'function') return null;
  if (v.isColor) return `c${v.r},${v.g},${v.b}`;
  if (v.isTexture) return `t${v.uuid}`;
  if (v.isVector2 || v.isVector3 || v.isVector4 || v.isEuler) return `v${v.toArray().join(',')}`;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/**
 * Clave de consolidación del material, o null si se funde por separado (como siempre).
 * Dos materiales con la misma clave dan la misma imagen salvo por color/rugosidad/metalicidad.
 * @param {THREE.Material} mat
 * @returns {string | null}
 */
export function consolidationKey(mat) {
  const pbr = PBR_TYPES.has(mat.type);
  if (!pbr && !COLOR_ONLY_TYPES.has(mat.type)) return null;
  if (mat.vertexColors || mat.transparent) return null;
  // Un shader propio solo se admite si es el contorno cel-shaded (mismo texto para la misma intensidad)
  const celRim = mat.userData?.celRim;
  if (mat.onBeforeCompile !== defaultOnBeforeCompile && celRim === undefined) return null;
  const parts = [mat.type, `rim:${celRim ?? '-'}`];
  for (const k of Object.keys(mat).sort()) {
    if (SKIP_PROPS.has(k) || k.startsWith('_')) continue;
    const s = propSignature(mat[k]);
    if (s === null) continue;
    parts.push(`${k}=${s}`);
  }
  return parts.join('|');
}

/**
 * Material compartido para una clave (se crea a partir del primero que aparece).
 * @param {THREE.Material} mat
 * @param {string} key
 * @param {Map<string, THREE.Material>} cache
 */
export function getConsolidatedMaterial(mat, key, cache) {
  let out = cache.get(key);
  if (out) return out;
  out = mat.clone();
  out.name = `consolidado:${mat.type}`;
  out.color.setRGB(1, 1, 1);
  out.vertexColors = true;
  if (PBR_TYPES.has(mat.type)) {
    out.roughness = 1;
    out.metalness = 1;
    out.onBeforeCompile = patchPbrFromAttribute;
    out.customProgramCacheKey = () => 'consolidated-pbr-rm';
    out.userData.pbrFromAttribute = true; // equivalente TSL para WebGPURenderer (nodePatches.js)
  } else if (mat.userData?.celRim !== undefined) {
    // El cierre del contorno ya trae su intensidad; reutilizarlo deja el mismo shader
    out.onBeforeCompile = mat.onBeforeCompile;
    out.customProgramCacheKey = mat.customProgramCacheKey;
  }
  cache.set(key, out);
  return out;
}

function toUnorm16(v) {
  return Math.round(Math.min(1, Math.max(0, v)) * 65535);
}

/** Atributos que se agregan a cada pieza de un grupo consolidado. */
export function consolidatedAttributeNames(mat) {
  return PBR_TYPES.has(mat.type) ? ['color', PBR_ATTRIBUTE] : ['color'];
}

/**
 * Escribe en `geo` (no indexada) el color del material y, si es PBR, su rugosidad/metalicidad por vértice.
 * @param {THREE.BufferGeometry} geo
 * @param {THREE.Material} mat el material original de la pieza
 */
export function bakeMaterialAttributes(geo, mat) {
  // Uint16 normalizado: el valor es constante por pieza y el error (< 1/65535) no se ve; la mitad que Float32
  const n = geo.attributes.position.count;
  const color = new Uint16Array(n * 3);
  const c = /** @type {any} */ (mat).color;
  const r = toUnorm16(c.r);
  const g = toUnorm16(c.g);
  const b = toUnorm16(c.b);
  for (let i = 0; i < n; i++) {
    color[i * 3] = r;
    color[i * 3 + 1] = g;
    color[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3, true));
  if (PBR_TYPES.has(mat.type)) {
    const rm = new Uint16Array(n * 2);
    const m = /** @type {any} */ (mat);
    const rough = toUnorm16(m.roughness);
    const metal = toUnorm16(m.metalness);
    for (let i = 0; i < n; i++) {
      rm[i * 2] = rough;
      rm[i * 2 + 1] = metal;
    }
    geo.setAttribute(PBR_ATTRIBUTE, new THREE.BufferAttribute(rm, 2, true));
  }
}
