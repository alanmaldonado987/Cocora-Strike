// client/js/world/water.js
// Agua: textura procedural de corriente del río y material de espuma animada por el viento.
// La malla del cauce se construye junto al terreno (terrain.js) porque comparte la misma rejilla de alturas.

import * as THREE from 'three';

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

export function createRiverFlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  // Tonos claros casi neutros: el color del agua lo pone la profundidad (colores por vértice de la malla del río)
  grad.addColorStop(0, '#d7ecea');
  grad.addColorStop(0.2, '#e6f3f1');
  grad.addColorStop(0.5, '#f2f8f7');
  grad.addColorStop(0.8, '#e6f3f1');
  grad.addColorStop(1, '#d7ecea');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Espuma blanca en orillas y vetas dinámicas en el cauce
  ctx.fillStyle = 'rgba(240, 249, 255, 0.55)';
  ctx.fillRect(0, 0, 10, 256);
  ctx.fillRect(246, 0, 10, 256);

  let s = 7719;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 310; i++) {
    ctx.fillStyle = rand() > 0.30 ? 'rgba(240, 253, 255, 0.38)' : 'rgba(8, 51, 68, 0.20)';
    ctx.fillRect(rand() * 256, rand() * 256, 2 + rand() * 4, 18 + rand() * 56);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 28);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFoamShaderMaterial(windUniform) {
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.86,
    depthWrite: false
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader =
      `uniform float uWindTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          float fPhase = instanceMatrix[3][0] * 0.15 + instanceMatrix[3][2] * 0.17;
        #else
          float fPhase = 0.0;
        #endif
        float pulse = 1.0 + sin(uWindTime * 4.2 + fPhase) * 0.14;
        transformed.x *= pulse;
        transformed.z *= pulse;
        `
      );
  };
  return mat;
}
