// client/js/core/renderBackend.js
// Elección del renderer: WebGLRenderer (por defecto) o WebGPURenderer en modo experimental (?render=webgpu).
// WebGPURenderer usa WebGPU si el navegador lo tiene y, si no, su backend WebGL 2.

/** @returns {'webgl' | 'webgpu'} */
export function readRenderBackend() {
  if (typeof window === 'undefined' || !window.location) return 'webgl';
  return new URLSearchParams(window.location.search).get('render') === 'webgpu' ? 'webgpu' : 'webgl';
}
