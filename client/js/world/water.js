// client/js/world/water.js
// Agua: textura procedural de corriente del río y material de espuma animada por el viento.
// La malla del cauce se construye junto al terreno (terrain.js) porque comparte la misma rejilla de alturas.

import * as THREE from 'three';
import { injectRealFoam } from './realWater.js';
import { getCocoraFoamTexture, getCocoraRiverPbr, getOpenWaterTexture } from './cocoraVisuals.js';

/**
 * Normales de ondas del río (procedural, 128 px y teselable): suma de ondas sinusoidales en varias direcciones
 * convertida a normal. Se desplaza con la corriente en world.update junto a la textura de flujo.
 */
export function createRiverNormalTexture() {
  const N = 128;
  const height = new Float32Array(N * N);
  const waves = [
    [1, 2, 0.5], [3, -1, 0.35], [-2, 5, 0.22], [5, 3, 0.15], [-6, -4, 0.1]
  ];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let h = 0;
      for (const [kx, ky, a] of waves) h += Math.sin(((x * kx + y * ky) / N) * Math.PI * 2) * a;
      height[y * N + x] = h;
    }
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const hL = height[y * N + ((x - 1 + N) % N)];
      const hR = height[y * N + ((x + 1) % N)];
      const hD = height[((y - 1 + N) % N) * N + x];
      const hU = height[((y + 1) % N) * N + x];
      let nx = (hL - hR) * 2.2;
      let ny = (hD - hU) * 2.2;
      const len = Math.hypot(nx, ny, 1);
      nx /= len;
      ny /= len;
      const i = (y * N + x) * 4;
      data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 40);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Mar abierto de los escenarios (seaPlane.js). */
export function createOpenWaterTexture() {
  return getOpenWaterTexture();
}

export function createRiverFlowTexture() {
  return getCocoraRiverPbr().map;
}

export function createRiverBumpRoughTexture() {
  return getCocoraRiverPbr().bumpRough;
}

/** Espuma de las rocas del río: un plano con corona de espuma; la textura se lee dos veces girando a la inversa. */
export function createFoamShaderMaterial(windUniform) {
  const mat = new THREE.MeshLambertMaterial({ map: getCocoraFoamTexture(), transparent: true, opacity: 0.95, depthWrite: false });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader =
      `uniform float uWindTime;\nvarying float vFoamPhase;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          vFoamPhase = instanceMatrix[3][0] * 0.15 + instanceMatrix[3][2] * 0.17;
        #else
          vFoamPhase = 0.0;
        #endif
        float pulse = 1.0 + sin(uWindTime * 1.7 + vFoamPhase) * 0.07;
        transformed.xz *= pulse;
        `
      );
    shader.fragmentShader =
      `uniform float uWindTime;\nvarying float vFoamPhase;\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        vec2 foamC = vMapUv - 0.5;
        float fa = uWindTime * 0.16 + vFoamPhase;
        vec2 f1 = mat2(cos(fa), -sin(fa), sin(fa), cos(fa)) * foamC + 0.5;
        vec2 f2 = mat2(cos(fa * 0.7), sin(fa * 0.7), -sin(fa * 0.7), cos(fa * 0.7)) * foamC * 0.9 + 0.5;
        float foamA = texture2D(map, f1).a * (0.45 + 0.9 * texture2D(map, f2).a);
        diffuseColor.a *= min(1.0, foamA * 1.5);
        `
      );
    injectRealFoam(shader);
  };
  return mat;
}
