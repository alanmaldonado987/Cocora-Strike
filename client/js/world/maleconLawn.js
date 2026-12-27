// client/js/world/maleconLawn.js
// Dónde hay césped a la vista en el Gran Malecón, para sembrar pasto con volumen cerca del jugador (groundCover.js). El mapa
// viene de modelos y no trae una rejilla de superficies: se dibuja una vez desde arriba con el pasto en blanco y todo lo
// demás en negro, así andenes, vías, edificios y losas lo tapan solos. Cada celda guarda la altura del pasto o NaN.
import * as THREE from 'three';

/** Metros por celda. */
const CELL = 0.45;
/** Alturas que caben en la textura (m): 16 bits repartidos en este rango. */
const Y_MIN = -8;
const Y_RANGE = 32;
const CAMERA_Y = 90;

/** Corredor (cx a lo largo del río, cz hacia la ciudad) ↔ mundo. */
const toCorridor = (x, z) => [(x + z) * Math.SQRT1_2, (z - x) * Math.SQRT1_2];

export class LawnField {
  /**
   * @param {{ cx0: number, cz0: number, w: number, h: number, cell: number }} grid
   * @param {Float32Array} heights altura del césped por celda (fila = cz), NaN donde no hay
   */
  constructor(grid, heights) {
    this.grid = grid;
    this.heights = heights;
  }

  /** Altura del césped en el mundo, o -Infinity. Pide césped también alrededor: el pasto no asoma sobre el andén. */
  heightAt(x, z) {
    const { cx0, cz0, w, h, cell } = this.grid;
    const [cx, cz] = toCorridor(x, z);
    const i = Math.floor((cx - cx0) / cell);
    const j = Math.floor((cz - cz0) / cell);
    if (i < 1 || j < 1 || i >= w - 1 || j >= h - 1) return -Infinity;
    const at = j * w + i;
    const y = this.heights[at];
    // NaN no es menor que nada: basta una vecina sin césped para descartar la celda
    for (const k of [at, at - 1, at + 1, at - w, at + w]) if (!(Math.abs(this.heights[k] - y) < 0.35)) return -Infinity;
    return y;
  }
}

/** Material plano que escribe «es césped» y la altura. */
function maskMaterial(isLawn, clippingPlanes) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    clipping: Boolean(clippingPlanes?.length),
    clippingPlanes: clippingPlanes ?? null,
    vertexShader: `#include <common>
#include <clipping_planes_pars_vertex>
varying float vY;
void main() {
  #include <begin_vertex>
  #include <project_vertex>
  #include <clipping_planes_vertex>
  vec4 at = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    at = instanceMatrix * at;
  #endif
  vY = (modelMatrix * at).y;
}`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
varying float vY;
void main() {
  #include <clipping_planes_fragment>
  float v = clamp((vY - (${Y_MIN.toFixed(1)})) / ${Y_RANGE.toFixed(1)}, 0.0, 1.0) * 255.0;
  gl_FragColor = vec4(${isLawn ? '1.0' : '0.0'}, floor(v) / 255.0, fract(v), 1.0);
}`
  });
}

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Object3D} root mapa ya armado, con sus materiales clasificados (realMalecon.js)
 * @param {{ cx0: number, cx1: number, czCity: number }} bounds límites del mapa unido
 * @returns {LawnField | null}
 */
export function buildLawnField(renderer, root, bounds) {
  if (!renderer?.isWebGLRenderer || !bounds) return null;
  const cz0 = -140;
  const w = Math.min(4096, Math.ceil((bounds.cx1 - bounds.cx0) / CELL));
  const cell = (bounds.cx1 - bounds.cx0) / w;
  const h = Math.min(4096, Math.ceil((bounds.czCity - cz0) / cell));
  const spanZ = h * cell;

  const swapped = [];
  const hidden = [];
  const cache = new Map();
  root.traverse((o) => {
    if (!o.isMesh && !o.isLine && !o.isPoints && !o.isSprite) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    // Copas, manchas de raíz, vidrios y rejas no tapan el suelo
    if (!o.isMesh || mats.some((m) => !m || m.isMeshLambertMaterial || m.transparent || m.alphaTest > 0)) {
      if (o.visible) hidden.push(o);
      return;
    }
    const mask = mats.map((m) => {
      const lawn = m.userData.realMalecon === 'grass';
      const planes = m.clippingPlanes;
      const key = `${lawn}|${(planes ?? []).map((p) => `${p.normal.toArray()},${p.constant}`)}`;
      if (!cache.has(key)) cache.set(key, maskMaterial(lawn, planes));
      return cache.get(key);
    });
    swapped.push([o, o.material]);
    o.material = Array.isArray(o.material) ? mask : mask[0];
  });

  const cam = new THREE.OrthographicCamera(-(w * cell) / 2, (w * cell) / 2, spanZ / 2, -spanZ / 2, 0.5, CAMERA_Y + 20);
  const cx = (bounds.cx0 + bounds.cx1) / 2;
  const cz = cz0 + spanZ / 2;
  // Mira hacia abajo con la derecha a lo largo del río; arriba en la imagen es −cz (el lado del río)
  cam.position.set((cx - cz) * Math.SQRT1_2, CAMERA_Y, (cx + cz) * Math.SQRT1_2);
  cam.up.set(Math.SQRT1_2, 0, -Math.SQRT1_2);
  cam.lookAt(cam.position.x, 0, cam.position.z);
  cam.layers.enableAll();
  cam.updateMatrixWorld(true);

  const target = new THREE.WebGLRenderTarget(w, h, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, generateMipmaps: false });
  const before = { target: renderer.getRenderTarget(), shadows: renderer.shadowMap.autoUpdate, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
  const pixels = new Uint8Array(w * h * 4);
  for (const o of hidden) o.visible = false;
  try {
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(root, cam);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
  } finally {
    for (const o of hidden) o.visible = true;
    for (const [o, m] of swapped) o.material = m;
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.color, before.alpha);
    renderer.shadowMap.autoUpdate = before.shadows;
    target.dispose();
    for (const m of cache.values()) m.dispose();
  }
  const heights = new Float32Array(w * h).fill(NaN);
  for (let row = 0; row < h; row++) for (let i = 0; i < w; i++) {
    const p = (row * w + i) * 4;
    if (pixels[p] < 128) continue;
    // La fila 0 leída es la de abajo de la imagen: el cz más alto
    heights[(h - 1 - row) * w + i] = Y_MIN + ((pixels[p + 1] + pixels[p + 2] / 255) / 255) * Y_RANGE;
  }
  return new LawnField({ cx0: bounds.cx0, cz0, w, h, cell }, heights);
}
