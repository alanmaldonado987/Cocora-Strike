// client/js/core/quality.js
// Calidad de render del cliente: configuración del WebGLRenderer (pixelRatio acotado, sRGB, sombras suaves) y
// precalentamiento progresivo de la GPU (shaders + subida de geometrías) para evitar congelones.

import * as THREE from 'three';
import { readRenderBackend } from './renderBackend.js';

/** Tope de pixelRatio: por encima de 1.5 el coste de fill-rate no compensa la nitidez. */
export const MAX_PIXEL_RATIO = 1.5;

/**
 * Presets de calidad (como los Quality Levels de la beta en Unity). Se eligen con ?calidad=baja|media|alta
 * (queda guardado en el navegador) o se usa el último elegido; por defecto "alta". La resolución dinámica
 * se mueve entre minPixelRatio y maxPixelRatio según el tiempo real de cada fotograma.
 */
// renderScale*: escala de la resolución INTERNA de la escena respecto del canvas (upscaler.js la reescala con
// nitidez); la resolución dinámica se mueve entre esos dos valores. msaaSamples: antialiasing de esa textura.
export const QUALITY_PRESETS = Object.freeze({
  baja: Object.freeze({ id: 'baja', maxPixelRatio: 1.0, minPixelRatio: 0.6, shadowMapSize: 1024, antialias: false, renderScaleMax: 0.6, renderScaleMin: 0.5, msaaSamples: 0 }),
  media: Object.freeze({ id: 'media', maxPixelRatio: 1.25, minPixelRatio: 0.7, shadowMapSize: 2048, antialias: true, renderScaleMax: 0.75, renderScaleMin: 0.55, msaaSamples: 4 }),
  alta: Object.freeze({ id: 'alta', maxPixelRatio: MAX_PIXEL_RATIO, minPixelRatio: 0.75, shadowMapSize: 2048, antialias: true, renderScaleMax: 0.85, renderScaleMin: 0.6, msaaSamples: 4 })
});

const QUALITY_STORAGE_KEY = 'cocora.calidad';

/** @returns {(typeof QUALITY_PRESETS)[keyof typeof QUALITY_PRESETS]} */
export function readQualityPreset() {
  let id = new URLSearchParams(window.location.search).get('calidad');
  try {
    if (id && QUALITY_PRESETS[id]) window.localStorage.setItem(QUALITY_STORAGE_KEY, id);
    else id = window.localStorage.getItem(QUALITY_STORAGE_KEY);
  } catch {
    // almacenamiento no disponible (modo privado): se usa el de la URL o el por defecto
  }
  return QUALITY_PRESETS[id] || QUALITY_PRESETS.alta;
}

/**
 * Crea el renderer principal y lo inserta en el contenedor. Con ?render=webgpu usa WebGPURenderer (experimental:
 * WebGPU si el navegador lo tiene, si no su backend WebGL 2), con los parches de shader portados a TSL.
 * @param {HTMLElement} container
 * @param {{ maxPixelRatio: number, antialias: boolean }} [preset]
 * @returns {Promise<any>} WebGLRenderer o WebGPURenderer
 */
export async function createRenderer(container, preset = QUALITY_PRESETS.alta) {
  let renderer;
  if (readRenderBackend() === 'webgpu') {
    const { WebGPURenderer } = await import('three/webgpu');
    const { installNodePatches } = await import('../world/nodePatches.js');
    renderer = new WebGPURenderer({ antialias: preset.antialias, powerPreference: 'high-performance' });
    await renderer.init();
    installNodePatches(renderer);
    renderer.userData = { backend: renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGPURenderer/WebGL2' };
  } else {
    renderer = new THREE.WebGLRenderer({ antialias: preset.antialias, powerPreference: 'high-performance' });
    renderer.userData = { backend: 'WebGL' };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  // PCF (no PCFSoft): menos muestras por píxel; con la sombra acotada a ~56 m la diferencia casi no se ve
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  return renderer;
}

/**
 * @param {object} deps
 * @param {THREE.WebGLRenderer} deps.renderer
 * @param {THREE.Scene} deps.scene
 * @param {THREE.Camera} deps.camera
 * @param {object} deps.localPlayer LocalPlayerController (escena/cámara del arma en primera persona)
 * @param {object} deps.world VoxelWorld (grupos de terreno, estructuras, vegetación, botín y fauna)
 */
export function createGpuWarmUp({ renderer, scene, camera, localPlayer, world }) {
  // Prepara la GPU antes de que algo se vea, para que no se congele el juego la primera vez que se
  // dibuja algo (al saltar del avión se congelaba ~0.8-1 s y al abrir el paracaídas ~0.2 s):
  //  1) warmUpGpu(): compila los shaders de todos los objetos, también de los ocultos (paracaídas,
  //     armas en primera persona). renderer.compile no sube geometría y tarda ~0.1-0.3 s.
  //  2) queueMapWarmUp(): las geometrías del mapa (terreno, estructuras, vegetación), el botín y la
  //     fauna, que desde la cabina del avión no se ven (o están ocultos por distancia), se suben a la
  //     GPU de a pocas por fotograma: en cada fotograma unas cuantas piezas se dibujan aunque estén
  //     fuera de cámara o lejos (quedan recortadas, no se ven). El ritmo se adapta al tiempo de cada
  //     fotograma; en el avión suele terminar en ~1-2 s, en vez de un congelón al saltar.
  // Ritmo adaptativo: si el fotograma va holgado se suben más piezas, si va justo menos
  const WARM_MIN_PER_FRAME = 6;
  const WARM_MAX_PER_FRAME = 48;
  const WARM_TARGET_FRAME_MS = 14;
  let warmPerFrame = 12;
  let warmQueue = [];
  const warmBatch = [];
  const warmForcedVisible = [];

  /** @returns {Promise<void>} se resuelve cuando los programas están compilados (en paralelo si se puede) */
  function warmUpGpu() {
    const pending = [];
    for (const [s, cam] of [[scene, camera], [localPlayer.fpRig?.scene, localPlayer.fpRig?.camera]]) {
      // compileAsync (WebGL: KHR_parallel_shader_compile) compila sin bloquear el hilo principal
      if (s && cam) pending.push(renderer.compileAsync ? renderer.compileAsync(s, cam) : Promise.resolve(renderer.compile(s, cam)));
    }
    // Respaldo: si algún driver no avisa que terminó, a los 8 s se dibuja igual (nunca pantalla en negro)
    const timeout = new Promise((resolve) => setTimeout(resolve, 8000));
    return Promise.race([Promise.all(pending), timeout]).then(() => {});
  }

  const isDrawable = (o) => o.isMesh || o.isLine || o.isPoints || o.isSprite;

  function queueMapWarmUp() {
    warmQueue = [];
    // Primero (al final de la cola) botín y fauna: son lo que aparece de golpe cerca del aterrizaje
    for (const group of [world.lootGroup, world.wildlifeGroup]) {
      group.traverse((o) => {
        if (isDrawable(o) && o.visible) warmQueue.push(o);
      });
    }
    for (const group of [world.terrainGroup, world.structuresGroup]) {
      group.traverseVisible((o) => {
        if (isDrawable(o) && o.frustumCulled) warmQueue.push(o);
      });
    }
    // Vegetación: también los bloques que el streaming tiene apagados y los modelos LOD, para que no haya
    // tirones cuando aparezcan al moverse o al saltar del avión
    for (const t of world.foliageTiles || []) {
      warmQueue.push(t.hi);
      if (t.lo) warmQueue.push(t.lo);
    }
  }

  function beginWarmBatch() {
    warmBatch.length = 0;
    warmForcedVisible.length = 0;
    // warmBatch guarda pares [objeto, frustumCulled previo]
    while (warmBatch.length < warmPerFrame * 2 && warmQueue.length > 0) {
      const o = warmQueue.pop();
      if (!o.parent) continue; // ya no está en la escena
      // Dibujarlo este fotograma aunque esté oculto por distancia (p. ej. botín lejano)
      for (let a = o.parent; a && !a.isScene; a = a.parent) {
        if (!a.visible) {
          a.visible = true;
          warmForcedVisible.push(a);
        }
      }
      // ...y el objeto mismo si está apagado (bloques de vegetación lejanos, modelos LOD)
      if (!o.visible) {
        o.visible = true;
        warmForcedVisible.push(o);
      }
      warmBatch.push(o, o.frustumCulled);
      o.frustumCulled = false;
    }
  }

  function adaptWarmRate(frameMs) {
    if (frameMs < WARM_TARGET_FRAME_MS * 0.75) warmPerFrame = Math.min(WARM_MAX_PER_FRAME, Math.ceil(warmPerFrame * 1.4));
    else if (frameMs > WARM_TARGET_FRAME_MS) warmPerFrame = Math.max(WARM_MIN_PER_FRAME, Math.floor(warmPerFrame * 0.7));
  }

  function endWarmBatch() {
    for (let i = 0; i < warmBatch.length; i += 2) warmBatch[i].frustumCulled = warmBatch[i + 1];
    for (let i = 0; i < warmForcedVisible.length; i++) warmForcedVisible[i].visible = false;
    warmBatch.length = 0;
    warmForcedVisible.length = 0;
  }

  return {
    warmUpGpu,
    queueMapWarmUp,
    beginWarmBatch,
    adaptWarmRate,
    endWarmBatch,
    /** true mientras quedan piezas del mapa por subir a la GPU */
    isPending: () => warmQueue.length > 0
  };
}
