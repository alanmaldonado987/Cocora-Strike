// client/js/player/avatarOutline.js
// Contorno delgado de los demás soldados (casco invertido): una copia de cada malla con piel del cuerpo, que comparte
// geometría y esqueleto, dibujada por dentro (BackSide) y engordada en el shader a lo largo de la normal. Al ser una
// malla más del mundo, con prueba de profundidad, NO se ve a través de las paredes (no es un «wallhack»): solo
// remarca la silueta de quien ya se ve.
// - Grosor constante en pantalla (OUTLINE_PX) hasta OUTLINE_MAX_M en el mundo: de lejos se afina con el soldado y no
//   lo delata más que su propio cuerpo.
// - Solo la silueta exterior según la cámara (stencil, ver más abajo).
// - Color según la relación (Ajustes: outlineEnemyColor / outlineAllyColor). Fuera de Equipos todos son rivales.
// - Comparte geometría con el cuerpo, así que avatarLod.js también le pone el nivel simplificado.
// - Con WebGPURenderer (experimental) onBeforeCompile no corre: ahí no se dibuja contorno.

import * as THREE from 'three';
import { getSettings, onSettingsChange } from '../core/settings.js';
import { readRenderBackend } from '../core/renderBackend.js';

/** Grosor del contorno en píxeles CSS. */
export const OUTLINE_PX = 1.3;
/** Grosor máximo en el mundo (m): pasado eso (unos 40 m) se afina con la distancia. */
export const OUTLINE_MAX_M = 0.045;

// Uniformes comunes: metros de vista por píxel a 1 m de distancia (cambia con el campo de visión y el alto de la
// ventana) y el tope en metros
const _shared = { olScale: { value: 0.0013 }, olMax: { value: OUTLINE_MAX_M } };

/** Vértices engordados en espacio de vista, después de la piel (transformedNormal ya es la normal con huesos). */
export function patchOutlineShader(shader) {
  shader.uniforms.olScale = _shared.olScale;
  shader.uniforms.olMax = _shared.olMax;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform float olScale;\nuniform float olMax;')
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
	vec3 olN = normalize( transformedNormal );
	#ifdef FLIP_SIDED
		olN = - olN; // BackSide da la vuelta a la normal (defaultnormal_vertex): hacia fuera otra vez
	#endif
	mvPosition.xyz += olN * min( olScale * max( - mvPosition.z, 0.0 ), olMax );
	gl_Position = projectionMatrix * mvPosition;`
    );
}

// Solo la silueta exterior, vista desde la cámara: el cuerpo de cada soldado escribe en el stencil su número
// (1…255) y su contorno solo se pinta donde no está ese número. Sin eso, el casco asomaba por delante del cuerpo
// donde una parte tapa a otra (el brazo sobre el torso) y dibujaba líneas por dentro. Con número propio, el contorno
// de uno sí se ve sobre el cuerpo de otro que está detrás. (Sin búfer de stencil, la prueba pasa siempre: casco entero.)
let _nextRef = 0;
const nextStencilRef = () => (_nextRef = (_nextRef % 255) + 1);

/**
 * Pone el número de stencil del soldado en su material justo antes de dibujar cada malla. Los materiales se comparten
 * (el del cuerpo entre los soldados del mismo personaje; el del contorno entre todos): three aplica stencilRef en cada
 * dibujo (state.setMaterial), así que vale por malla sin un material por soldado.
 * @param {THREE.Object3D} mesh
 * @param {number} ref
 */
function stencilRefOnDraw(mesh, ref) {
  const prev = mesh.onBeforeRender;
  const own = Object.prototype.hasOwnProperty.call(mesh, 'onBeforeRender') ? prev : null;
  mesh.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    material.stencilRef = ref;
    if (own) own.call(this, renderer, scene, camera, geometry, material, group);
  };
}

/** Marca el material del cuerpo para que escriba su número en el stencil. */
export function markBodyStencil(material, ref) {
  material.stencilWrite = true;
  material.stencilRef = ref;
  material.stencilFunc = THREE.AlwaysStencilFunc;
  material.stencilZPass = THREE.ReplaceStencilOp;
  material.stencilFail = THREE.KeepStencilOp;
  material.stencilZFail = THREE.KeepStencilOp;
}

/**
 * Material de contorno. Hay UNO por relación (rival / aliado), compartido por todos los soldados: el número de stencil
 * de cada uno se pone al dibujar (stencilRefOnDraw). Con un material por soldado, three volvía a subir los uniformes
 * en cada contorno: en tercera persona, con unos 60 contornos a la vista, eran ~4 ms de CPU por fotograma.
 * @param {number} ref número de stencil inicial
 * @param {THREE.Color} [color]
 */
export function makeOutlineMaterial(ref, color = COLORS.enemy) {
  const m = new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: true });
  m.color = color; // el mismo objeto de COLORS: sigue el color elegido en Ajustes sin tocar el material
  m.onBeforeCompile = patchOutlineShader;
  m.customProgramCacheKey = () => 'avatar_outline_v1';
  m.userData.avatarOutline = true;
  m.stencilWrite = true; // activa la prueba (no escribe: todo Keep)
  m.stencilRef = ref;
  m.stencilFunc = THREE.NotEqualStencilFunc;
  m.stencilFail = THREE.KeepStencilOp;
  m.stencilZFail = THREE.KeepStencilOp;
  m.stencilZPass = THREE.KeepStencilOp;
  return m;
}

const COLORS = {
  enemy: new THREE.Color(getSettings().outlineEnemyColor),
  ally: new THREE.Color(getSettings().outlineAllyColor)
};
onSettingsChange((s) => {
  COLORS.enemy.set(s.outlineEnemyColor);
  COLORS.ally.set(s.outlineAllyColor);
});

/** Color del contorno para una relación ('ally' o cualquier otra: rival). */
export const outlineColorFor = (relation) => (relation === 'ally' ? COLORS.ally : COLORS.enemy);

/** Los dos materiales compartidos (se crean al primer soldado: comparten el objeto color de COLORS). */
let _materials = null;
const outlineMaterials = () => (_materials ??= { enemy: makeOutlineMaterial(1, COLORS.enemy), ally: makeOutlineMaterial(1, COLORS.ally) });
/** Material compartido de una relación ('ally' o cualquier otra: rival). */
export const outlineMaterialFor = (relation) => (relation === 'ally' ? outlineMaterials().ally : outlineMaterials().enemy);

/**
 * Una vez por fotograma: el grosor en píxeles a metros de vista según la cámara y el alto de la ventana.
 * @param {THREE.PerspectiveCamera} camera
 * @param {number} viewHeightPx alto de la vista en píxeles CSS
 */
export function updateOutlineScale(camera, viewHeightPx) {
  const h = Math.max(1, viewHeightPx || 1);
  _shared.olScale.value = (OUTLINE_PX * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / (h * (camera.zoom || 1));
}

/**
 * Agrega el contorno a un soldado: una copia por malla con piel del cuerpo (no armas ni guantes), con un material
 * propio del soldado. El cuerpo pasa a escribir su número en el stencil. Devuelve las copias.
 * @param {THREE.Object3D} body
 * @returns {THREE.SkinnedMesh[]}
 */
export function addAvatarOutline(body) {
  if (readRenderBackend() === 'webgpu') return [];
  const sources = [];
  body.traverse((o) => {
    if (o.isSkinnedMesh && o.name !== 'gloveHands' && !o.userData.avatarOutline && !Array.isArray(o.material)) sources.push(o);
  });
  if (!sources.length) return [];
  const ref = nextStencilRef();
  const mat = outlineMaterialFor('enemy');
  const outlines = [];
  for (const src of sources) {
    markBodyStencil(src.material, ref);
    stencilRefOnDraw(src, ref);
    const ol = /** @type {THREE.SkinnedMesh} */ (src.clone(false));
    ol.material = mat;
    stencilRefOnDraw(ol, ref);
    ol.name = `${src.name}_outline`;
    ol.userData = { avatarOutline: true };
    ol.castShadow = false;
    ol.receiveShadow = false;
    // Después del cuerpo en el orden: el cuerpo ya escribió profundidad y stencil, y el contorno solo pinta afuera
    ol.renderOrder = src.renderOrder + 1;
    if (src.boundingSphere) ol.boundingSphere = src.boundingSphere.clone();
    ol.frustumCulled = src.frustumCulled;
    src.parent.add(ol);
    outlines.push(ol);
  }
  return outlines;
}

/**
 * Color y visibilidad del contorno de un soldado.
 * @param {THREE.SkinnedMesh[]} outlines
 * @param {string | null} relation 'ally', 'enemy', 'down' o null (sin equipos: rival)
 * @param {boolean} [show] false lo oculta (Ajustes, muerto, cámara de primera persona del espectado…)
 */
export function setAvatarOutline(outlines, relation, show = true) {
  if (!outlines?.length) return;
  const visible = show && getSettings().outlines;
  const mat = outlineMaterialFor(relation === 'down' ? 'ally' : relation);
  for (const ol of outlines) {
    ol.visible = visible;
    if (ol.material !== mat) ol.material = mat;
  }
}
