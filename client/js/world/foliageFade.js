// client/js/world/foliageFade.js
// Árboles que no tapan al personaje en tercera persona: solo el follaje que queda entre la cámara y el personaje (un tubo
// alrededor de esa línea, más la copa en la que se mete la cámara) se desvanece con un tramado (discard punteado, sin
// transparencia ni orden de dibujo). Al acercarse a un árbol, al pasar al lado o en primera persona se ve completo.
import * as THREE from 'three';

/** Radio (m) del tubo cámara→personaje: dentro de `inner` no se dibuja; desde `outer`, completo. */
export const FOLIAGE_FADE = Object.freeze({ inner: 0.9, outer: 1.8 });

/** Uniformes compartidos por todos los materiales de follaje (los actualiza el mundo en cada cuadro). */
export const FOLIAGE_FADE_UNIFORMS = Object.freeze({
  uFoliageFadeTarget: { value: new THREE.Vector3() },
  uFoliageFadeOn: { value: 0 }
});

/**
 * Cada cuadro: hacia dónde mira la cámara en tercera persona (el pecho del personaje) o nada (primera persona, avión...).
 * @param {{ x: number, y: number, z: number } | null} target
 */
export function setFoliageFadeTarget(target) {
  if (target) {
    FOLIAGE_FADE_UNIFORMS.uFoliageFadeTarget.value.set(target.x, target.y, target.z);
    FOLIAGE_FADE_UNIFORMS.uFoliageFadeOn.value = 1;
  } else {
    FOLIAGE_FADE_UNIFORMS.uFoliageFadeOn.value = 0;
  }
}

const _faded = new WeakSet();

/**
 * Agrega el desvanecido a un material de follaje (instanciado o no). Idempotente.
 * @template {THREE.Material} M
 * @param {M} mat
 * @returns {M}
 */
export function applyCameraFade(mat) {
  if (!mat || _faded.has(mat)) return mat;
  _faded.add(mat);
  const prev = mat.onBeforeCompile;
  const inner = FOLIAGE_FADE.inner.toFixed(3);
  const outer = FOLIAGE_FADE.outer.toFixed(3);
  mat.onBeforeCompile = (shader, renderer) => {
    if (typeof prev === 'function') prev.call(mat, shader, renderer);
    shader.uniforms.uFoliageFadeTarget = FOLIAGE_FADE_UNIFORMS.uFoliageFadeTarget;
    shader.uniforms.uFoliageFadeOn = FOLIAGE_FADE_UNIFORMS.uFoliageFadeOn;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFoliageWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
  #ifdef USE_INSTANCING
    vFoliageWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  #else
    vFoliageWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFoliageWorld;\nuniform vec3 uFoliageFadeTarget;\nuniform float uFoliageFadeOn;')
      .replace(
        'void main() {',
        `void main() {
  if (uFoliageFadeOn > 0.5) {
    vec3 fadeAB = uFoliageFadeTarget - cameraPosition;
    float fadeT = clamp(dot(vFoliageWorld - cameraPosition, fadeAB) / max(dot(fadeAB, fadeAB), 1e-4), 0.0, 1.0);
    if (fadeT < 0.97) {
      float fadeD = length(vFoliageWorld - (cameraPosition + fadeAB * fadeT));
      float fadeK = smoothstep(${inner}, ${outer}, fadeD);
      if (fadeK < 1.0) {
        float fadeNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (fadeK <= fadeNoise) discard;
      }
    }
  }`
      );
  };
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `foliageFadeTube|${prevKey ? prevKey() : ''}`;
  mat.needsUpdate = true;
  return mat;
}
