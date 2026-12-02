// client/js/core/renderBackend.js
// Elección del renderer: WebGLRenderer (por defecto) o WebGPURenderer en modo experimental. WebGPURenderer usa
// WebGPU si el navegador lo tiene y, si no, su backend WebGL 2.
// Se elige en Ajustes → Gráficos ("Usar WebGL", activado por defecto; queda guardado en el navegador) o con
// ?render=webgl|webgpu en la dirección, que manda sobre lo guardado. Se aplica al cargar la página.

export const RENDER_BACKEND_KEY = 'cocora.render';

/** @returns {'webgl' | 'webgpu'} lo guardado en Ajustes (sin mirar la dirección) */
export function readSavedRenderBackend() {
  try {
    return globalThis.localStorage?.getItem(RENDER_BACKEND_KEY) === 'webgpu' ? 'webgpu' : 'webgl';
  } catch {
    return 'webgl';
  }
}

/** @param {'webgl' | 'webgpu'} backend */
export function saveRenderBackend(backend) {
  try {
    if (backend === 'webgpu') globalThis.localStorage?.setItem(RENDER_BACKEND_KEY, 'webgpu');
    else globalThis.localStorage?.removeItem(RENDER_BACKEND_KEY);
  } catch {
    // almacenamiento no disponible (modo privado): queda el de por defecto
  }
}

/** @returns {'webgl' | 'webgpu'} el renderer que usará esta carga de la página */
export function readRenderBackend() {
  if (typeof window === 'undefined' || !window.location) return 'webgl';
  const param = new URLSearchParams(window.location.search).get('render');
  if (param === 'webgpu' || param === 'webgl') return param;
  return readSavedRenderBackend();
}
