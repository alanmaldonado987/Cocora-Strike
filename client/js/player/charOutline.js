// client/js/player/charOutline.js
// Borde de silueta de los personajes (calidad alta): una segunda copia de la malla con piel, con las caras al revés y empujada
// un poco hacia fuera a lo largo de sus normales, de color casi negro (el «casco invertido» de los juegos cel-shaded). Comparte
// geometría y esqueleto con el cuerpo (no hay piel ni huesos de más), y el material es uno solo para todos los avatares.
// Solo con WebGL: el renderizador WebGPU no usa onBeforeCompile; allí la copia queda tapada por el propio cuerpo.
import * as THREE from 'three';

/** Grosor del borde en el espacio de la malla (m): 1 cm, que a unos 10 m son 1-2 píxeles. */
export const OUTLINE_WIDTH_M = 0.01;
export const OUTLINE_NAME = 'outline';

const _material = new THREE.MeshBasicMaterial({ color: 0x140f0c, side: THREE.BackSide, fog: false });
_material.name = 'charOutline';
_material.onBeforeCompile = (shader) => {
  shader.uniforms.uOutline = { value: OUTLINE_WIDTH_M };
  shader.vertexShader = `uniform float uOutline;\n${shader.vertexShader.replace('#include <skinning_vertex>', '#include <skinning_vertex>\n  transformed += normalize(objectNormal) * uOutline;')}`;
};
_material.customProgramCacheKey = () => 'charOutline';

/** Material compartido por todos los bordes (no se libera con el avatar). */
export const OUTLINE_MATERIAL = _material;

/**
 * Añade el borde junto a una malla con piel.
 * @param {THREE.SkinnedMesh} mesh
 * @returns {THREE.SkinnedMesh | null} la copia, o null si la malla no tiene padre o esqueleto
 */
export function addCharacterOutline(mesh) {
  if (!mesh.parent || !mesh.skeleton) return null;
  const copy = new THREE.SkinnedMesh(mesh.geometry, _material);
  copy.name = OUTLINE_NAME;
  copy.bind(mesh.skeleton, mesh.bindMatrix);
  copy.castShadow = false;
  copy.receiveShadow = false;
  copy.frustumCulled = mesh.frustumCulled;
  if (mesh.boundingSphere) copy.boundingSphere = mesh.boundingSphere.clone();
  copy.renderOrder = mesh.renderOrder;
  mesh.parent.add(copy);
  return copy;
}
