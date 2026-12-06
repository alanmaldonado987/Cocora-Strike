// client/js/player/fpWeaponMaterial.js
// Material del arma EN LA MANO (primera persona): PBR con relieve, metal/rugosidad y un mapa de entorno de cielo y
// cajas de luz, para que el metal tenga brillo de aceite y la madera y el polímero se lean con su textura; el color se
// aviva un poco (saturación y contraste). Solo lo usa la escena del viewmodel: las mismas armas en tercera persona, en
// otros jugadores, en el suelo y en la armería siguen con el material toon del juego (cocoraAssets.js).
//
// Cada material de la plantilla tiene UN material de primera persona (caché): las copias del arma lo comparten, no se
// crea nada por fotograma y el número de draw calls no cambia (se cambia material por material).

import * as THREE from 'three';
import { pbrSourceOf, markSharedCocoraResource } from '../world/cocoraAssets.js';

/** Ajuste del color del arma en mano (1 = sin cambio): un poco más de saturación y de contraste (curva de potencia alrededor del gris medio, que conserva el detalle de las sombras). */
export const FP_COLOR_GRADE = Object.freeze({ saturation: 1.15, contrast: 1.1 });
/** Rugosidad de las partes METÁLICAS respecto a la del modelo (< 1 = más brillo, como metal aceitado). */
export const FP_GLOSS = 0.7;
/**
 * Rugosidad mínima de lo NO metálico (madera, polímero): algunos modelos traen la madera casi espejo (rugosidad 0.2) y,
 * con el mapa de entorno, el reflejo del cielo la dejaba como plástico rosado; así queda satinada.
 */
export const FP_MIN_DIELECTRIC_ROUGHNESS = 0.38;
/** Cuánto refleja el mapa de entorno. */
export const FP_ENV_INTENSITY = 1;
/**
 * Metal máximo en calidad baja (sin mapa de entorno): sin nada que reflejar, el metal 1 se ve negro; así conserva el
 * color y el brillo de la luz principal.
 */
export const FP_LOW_METALNESS = 0.55;
/** Parte difusa del entorno (0..1): la escena del arma ya tiene su luz hemisférica. */
export const FP_ENV_DIFFUSE = 0.35;
/** Reflejo del entorno en lo NO metálico (0..1): el cielo velaba de gris la madera; su brillo lo da la luz principal. */
export const FP_ENV_DIELECTRIC = 0.3;
/**
 * Acabado en mano de las piezas de las miras y del silenciador GLB (`userData.fpLook` del material compartido con el
 * suelo, ver GLB_FINISH en opticModels.js): ese es más claro a propósito (sin mapa de entorno el negro anodizado se veía
 * como una mancha); con el entorno ya se leen sus piezas: `tone` multiplica el color, `metalness`/`roughness`
 * sustituyen y `env` multiplica el reflejo del entorno (un negro anodizado brilla por su capa de óxido, no por su
 * color: sin más reflejo quedaría mate). Los materiales por código no lo traen y conservan su color.
 * @param {THREE.MeshStandardMaterial} m copia de primera persona
 * @param {{ tone?: number, metalness?: number, roughness?: number, env?: number } | undefined} look
 */
function applyFpLook(m, look) {
  if (!look) return;
  if (look.tone !== undefined) m.color.multiplyScalar(look.tone);
  if (look.metalness !== undefined) m.metalness = look.metalness;
  if (look.roughness !== undefined) m.roughness = look.roughness;
  if (look.env !== undefined) m.envMapIntensity = FP_ENV_INTENSITY * look.env;
}

/** Tamaño del mapa de entorno equirectangular (el PMREM del renderer lo difumina: no hace falta más). */
const ENV_W = 128;
const ENV_H = 64;

// Cielo del entorno (lineal): cénit azulado, horizonte cálido y suelo oscuro; y tres cajas de luz que dejan las vetas
// de brillo sobre el metal. Direcciones en el espacio de la cámara del arma (mira hacia -Z, +Y arriba).
const ZENITH = [0.45, 0.5, 0.58];
const HORIZON = [0.72, 0.68, 0.6];
const GROUND = [0.07, 0.065, 0.055];
const SOFTBOXES = [
  // [dirección, color, intensidad, tamaño (coseno mínimo)]
  [[0.35, 0.8, 0.45], [1, 0.97, 0.9], 4, 0.93], // principal: arriba a la derecha, por detrás del hombro
  [[0, 1, -0.25], [0.95, 0.98, 1], 2.5, 0.9], // tira cenital: veta larga sobre el lomo del cañón
  [[-0.85, 0.3, -0.4], [0.85, 0.92, 1], 1.2, 0.95] // contraluz por la izquierda: borde del cajón
];

/**
 * Píxeles del mapa de entorno (RGBA lineal, equirectangular como lo lee three: fila 0 = abajo).
 * @param {number} w @param {number} h
 * @returns {Float32Array}
 */
export function fpEnvironmentPixels(w = ENV_W, h = ENV_H) {
  const out = new Float32Array(w * h * 4);
  const boxes = SOFTBOXES.map(([d, c, k, size]) => {
    const l = Math.hypot(d[0], d[1], d[2]);
    return { d: [d[0] / l, d[1] / l, d[2] / l], c, k, size };
  });
  for (let j = 0; j < h; j++) {
    const theta = ((j + 0.5) / h - 0.5) * Math.PI; // latitud
    const y = Math.sin(theta);
    const r = Math.cos(theta);
    for (let i = 0; i < w; i++) {
      const phi = ((i + 0.5) / w - 0.5) * 2 * Math.PI;
      const x = r * Math.cos(phi);
      const z = r * Math.sin(phi);
      let c;
      if (y >= 0) {
        const t = Math.pow(y, 0.6);
        c = HORIZON.map((v, k) => v + (ZENITH[k] - v) * t);
      } else {
        const t = Math.min(1, -y * 6); // el horizonte se oscurece rápido hacia el suelo
        c = HORIZON.map((v, k) => v + (GROUND[k] - v) * t);
      }
      for (const b of boxes) {
        const dot = x * b.d[0] + y * b.d[1] + z * b.d[2];
        if (dot <= b.size) continue;
        const e = Math.min(1, (dot - b.size) / ((1 - b.size) * 0.35)); // borde suave
        for (let k = 0; k < 3; k++) c[k] += b.c[k] * b.k * e;
      }
      const o = (j * w + i) * 4;
      out[o] = c[0];
      out[o + 1] = c[1];
      out[o + 2] = c[2];
      out[o + 3] = 1;
    }
  }
  return out;
}

let _env = null;
/** Mapa de entorno compartido (se crea una vez; el renderer lo pasa a PMREM la primera vez que lo usa). */
function environment() {
  if (_env) return _env;
  const px = fpEnvironmentPixels();
  const half = new Uint16Array(px.length);
  for (let i = 0; i < px.length; i++) half[i] = THREE.DataUtils.toHalfFloat(px[i]);
  _env = new THREE.DataTexture(half, ENV_W, ENV_H, THREE.RGBAFormat, THREE.HalfFloatType);
  _env.mapping = THREE.EquirectangularReflectionMapping;
  _env.colorSpace = THREE.LinearSRGBColorSpace;
  _env.magFilter = THREE.LinearFilter;
  _env.minFilter = THREE.LinearFilter;
  _env.generateMipmaps = false;
  _env.needsUpdate = true;
  _env.name = 'fp_weapon_env';
  markSharedCocoraResource(_env);
  return _env;
}

const f3 = (x) => x.toFixed(3);
/**
 * Retoques del shader estándar (por inclusión de three, en orden):
 *  - color: saturación y contraste del albedo tras leer la textura;
 *  - rugosidad: lo METÁLICO se vuelve más liso (aceite); madera y polímero, como mínimo satinados;
 *  - entorno: su luz difusa se atenúa (la hemisférica de la escena ya ilumina) y sus reflejos son sobre todo del metal.
 */
const SHADER_PATCHES = [
  [
    '#include <map_fragment>',
    `#include <map_fragment>
{
  float fpLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = max(mix(vec3(fpLuma), diffuseColor.rgb, ${f3(FP_COLOR_GRADE.saturation)}), 0.0);
  diffuseColor.rgb = 0.18 * pow(max(diffuseColor.rgb, vec3(0.0)) / 0.18, vec3(${f3(FP_COLOR_GRADE.contrast)}));
}`
  ],
  [
    '#include <metalnessmap_fragment>',
    `#include <metalnessmap_fragment>
roughnessFactor = mix(max(roughnessFactor, ${f3(FP_MIN_DIELECTRIC_ROUGHNESS)}), max(0.15, roughnessFactor * ${f3(FP_GLOSS)}), metalnessFactor);`
  ],
  [
    '#include <lights_fragment_maps>',
    `#include <lights_fragment_maps>
iblIrradiance *= ${f3(FP_ENV_DIFFUSE)};
radiance *= mix(${f3(FP_ENV_DIELECTRIC)}, 1.0, metalnessFactor);`
  ]
];

/**
 * Aplica los retoques al shader estándar (WebGL). Con WebGPURenderer (experimental) onBeforeCompile no corre: el arma
 * queda PBR con entorno pero sin estos retoques.
 * @param {{ fragmentShader: string }} shader
 */
export function patchFirstPersonShader(shader) {
  for (const [anchor, code] of SHADER_PATCHES) shader.fragmentShader = shader.fragmentShader.replace(anchor, code);
}
const patchKey = () => 'fp_weapon_v1';

/** Todos los materiales de primera persona vivos (para cambiar la calidad en caliente). */
const _all = new Set();
let _lowDetail = false;

function finish(mat) {
  mat.envMapIntensity = FP_ENV_INTENSITY;
  mat.onBeforeCompile = patchFirstPersonShader;
  mat.customProgramCacheKey = patchKey; // todos comparten programa (misma función)
  markSharedCocoraResource(mat);
  _all.add(mat);
  return mat;
}

/**
 * Entorno y metal según la calidad: alta = mapa de entorno y el metal del modelo; baja = sin mapa de entorno (ni su
 * muestreo en el shader: es lo más caro del arma en mano en una gráfica integrada) y metal como mucho FP_LOW_METALNESS.
 * Se llama al crear el material (después de su retoque fpLook) y al cambiar la calidad.
 * @param {THREE.MeshStandardMaterial} m
 */
function applyDetail(m) {
  m.userData.fpMetal ??= m.metalness;
  m.envMap = _lowDetail ? null : environment();
  m.metalness = _lowDetail ? Math.min(m.userData.fpMetal, FP_LOW_METALNESS) : m.userData.fpMetal;
  m.needsUpdate = true;
  return m;
}

/**
 * Calidad baja del arma en mano (preset lowDetail): quita el mapa de entorno a todos los materiales de primera persona
 * (los que ya existen y los que se creen). Devuelve true si cambió (los shaders hay que recompilarlos).
 * @param {boolean} on
 */
export function setFirstPersonLowDetail(on) {
  const v = Boolean(on);
  if (v === _lowDetail) return false;
  _lowDetail = v;
  for (const m of _all) applyDetail(m);
  return true;
}

/** ¿Arma en mano en calidad baja? */
export const isFirstPersonLowDetail = () => _lowDetail;

/**
 * Olvida un material de primera persona que se va a liberar (rig de un pack descargado).
 * @param {THREE.Material} m
 */
export function releaseFirstPersonMaterial(m) {
  _all.delete(m);
}

/** ¿El material de origen trae datos PBR (relieve, metal o rugosidad)? Los que no, siguen toon (granadas, machete). */
function hasPbrData(src) {
  return Boolean(src.normalMap || src.metalnessMap || src.roughnessMap || (src.metalness ?? 0) > 0);
}

/**
 * Material PBR de primera persona a partir del material PBR original del GLB (o del que se pasó a toToonMaterial).
 * @param {THREE.MeshStandardMaterial} src
 */
export function fpMaterialFromSource(src) {
  const m = new THREE.MeshStandardMaterial({
    color: src.color.clone(),
    map: src.map || null,
    normalMap: src.normalMap || null,
    roughnessMap: src.roughnessMap || null,
    metalnessMap: src.metalnessMap || null,
    aoMap: src.aoMap || null,
    aoMapIntensity: src.aoMapIntensity ?? 1,
    metalness: src.metalness ?? 0,
    roughness: src.roughness ?? 1, // el brillo de lo metálico lo da el shader (SHADER_PATCHES)
    side: src.side ?? THREE.FrontSide,
    transparent: src.transparent,
    opacity: src.opacity ?? 1,
    alphaTest: src.alphaTest || 0,
    vertexColors: Boolean(src.vertexColors)
  });
  if (src.normalScale) m.normalScale.copy(src.normalScale);
  if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [m.normalMap, m.roughnessMap, m.aoMap]) if (t) t.anisotropy = 4;
  m.name = `fp_${src.name || 'arma'}`;
  return applyDetail(finish(m));
}

/** material PBR original (o MeshStandardMaterial de una mira/silenciador) -> material de primera persona */
const _fp = new Map();
const _fpSet = new WeakSet();

function cached(key, make) {
  let m = _fp.get(key);
  if (!m) {
    m = make();
    _fpSet.add(m);
    _fp.set(key, m);
  }
  return m;
}

/**
 * Material de primera persona para un material del arma, o null si se queda igual:
 *  - toon con material PBR de origen que trae datos PBR (GLB del arsenal, riel y miras de hierro) -> PBR desde el origen;
 *  - con `accessory`, MeshStandardMaterial opaco (miras y silenciador) -> copia con el mapa de entorno y el color;
 *  - lo demás (retícula, vidrios, básicos, toon sin datos PBR como granadas o el machete) se queda igual.
 * @param {THREE.Material} mat
 * @param {boolean} [accessory]
 * @returns {THREE.Material | null}
 */
export function firstPersonMaterial(mat, accessory = false) {
  if (!mat || _fpSet.has(mat)) return null;
  const src = mat.isMeshToonMaterial ? pbrSourceOf(mat) : null;
  if (src && hasPbrData(src)) return cached(src, () => fpMaterialFromSource(src));
  if (accessory && mat.type === 'MeshStandardMaterial' && !mat.transparent) {
    return cached(mat, () => {
      const m = finish(mat.clone());
      applyFpLook(m, mat.userData.fpLook);
      m.name = `fp_${mat.name}`;
      return applyDetail(m);
    });
  }
  return null;
}

/**
 * Pasa a material de primera persona las mallas de un arma en mano (y de su mira o silenciador: `accessory`, o las mallas
 * marcadas isOptic, como la telescópica de fábrica de la AWM). Se llama al construir el arma y al montar accesorios,
 * nunca por fotograma.
 * @param {THREE.Object3D | null} root
 * @param {boolean} [accessory]
 */
export function applyFirstPersonMaterials(root, accessory = false) {
  root?.traverse((o) => {
    if (!o.isMesh || o.userData.isReticle || Array.isArray(o.material)) return;
    const fp = firstPersonMaterial(o.material, accessory || Boolean(o.userData.isOptic));
    if (fp) o.material = fp;
  });
  return root;
}
