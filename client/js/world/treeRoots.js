// client/js/world/treeRoots.js
// Raíces que siguen el terreno. El árbol de selva se planta a la altura del suelo bajo su tronco (props.js trunkBaseY),
// pero sus raíces llegan a ~6 m: en pendiente quedaban al aire. El material baja o sube los vértices de abajo hasta el
// terreno de su sitio, leído de una textura de alturas (1 muestra por metro, solo alrededor de los árboles). Es solo
// dibujo: la colisión sigue siendo el cilindro del tronco.
import * as THREE from 'three';

/** Alto de las raíces (m del modelo sin escalar): por encima el árbol no se mueve. */
const ROOT_HEIGHT = 3.2;
/** Radio (m) alrededor de cada árbol del que se muestrea el terreno (raíces de ~6 m por su escala). */
const ROOT_REACH = 10;

/**
 * Textura de alturas del terreno alrededor de los árboles.
 * @param {(x: number, z: number) => number} heightAt
 * @param {number} half media anchura del mapa (m)
 * @param {Array<{ x: number, z: number }>} trees
 */
export function groundTexture(heightAt, half, trees) {
  const size = half * 2 + 1;
  const data = new Uint16Array(size * size);
  const done = new Uint8Array(size * size);
  for (const t of trees) {
    const cx = Math.round(t.x + half);
    const cz = Math.round(t.z + half);
    for (let j = Math.max(0, cz - ROOT_REACH); j <= Math.min(size - 1, cz + ROOT_REACH); j++) {
      for (let i = Math.max(0, cx - ROOT_REACH); i <= Math.min(size - 1, cx + ROOT_REACH); i++) {
        const k = j * size + i;
        if (done[k]) continue;
        done[k] = 1;
        data[k] = THREE.DataUtils.toHalfFloat(heightAt(i - half, j - half));
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RedFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Añade al material (una sola vez) el ajuste de las raíces. Devuelve sus uniformes, para cambiar de terreno.
 * @param {THREE.Material} mat
 * @param {number} baseOffset cuánto se hunde la instancia respecto a su y (yOffset del lote)
 */
export function drapeRoots(mat, baseOffset) {
  if (mat.userData.roots) return mat.userData.roots;
  const uniforms = { uGroundTex: { value: null }, uGroundHalf: { value: 0 }, uRootHeight: { value: ROOT_HEIGHT }, uBaseOffset: { value: baseOffset } };
  const compile = mat.onBeforeCompile;
  const cacheKey = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => `${cacheKey}-roots`;
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      'uniform sampler2D uGroundTex;\nuniform float uGroundHalf;\nuniform float uRootHeight;\nuniform float uBaseOffset;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
        #ifdef USE_INSTANCING
          float rootK = 1.0 - smoothstep(0.3, uRootHeight, position.y);
          if (rootK > 0.0 && uGroundHalf > 0.0) {
            vec4 atVertex = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
            float baseY = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y - uBaseOffset;
            float ground = texture2D(uGroundTex, (atVertex.xz + uGroundHalf + 0.5) / (uGroundHalf * 2.0 + 1.0)).r;
            transformed.y += clamp(ground - baseY, -3.0, 4.0) * rootK / length(instanceMatrix[1].xyz);
          }
        #endif
        #include <project_vertex>
        `
      );
  };
  mat.needsUpdate = true;
  mat.userData.roots = uniforms;
  return uniforms;
}
