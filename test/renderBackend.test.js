// Renderer elegido en Ajustes → Gráficos ("Usar WebGL", activado por defecto) o con ?render= en la dirección.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRenderBackend, readSavedRenderBackend, saveRenderBackend, RENDER_BACKEND_KEY } from '../client/js/core/renderBackend.js';

function withBrowser(search, fn) {
  const store = new Map();
  const prev = { window: globalThis.window, localStorage: globalThis.localStorage };
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  globalThis.window = { location: { search } };
  try {
    fn(store);
  } finally {
    globalThis.window = prev.window;
    globalThis.localStorage = prev.localStorage;
  }
}

test('WebGL por defecto; desactivarlo en Ajustes usa WebGPU y se guarda', () => {
  withBrowser('', (store) => {
    assert.equal(readRenderBackend(), 'webgl');
    saveRenderBackend('webgpu');
    assert.equal(store.get(RENDER_BACKEND_KEY), 'webgpu');
    assert.equal(readRenderBackend(), 'webgpu');
    saveRenderBackend('webgl');
    assert.equal(store.has(RENDER_BACKEND_KEY), false, 'el valor por defecto no se guarda');
    assert.equal(readSavedRenderBackend(), 'webgl');
  });
});

test('?render= en la dirección manda sobre lo guardado', () => {
  withBrowser('?render=webgl', () => {
    saveRenderBackend('webgpu');
    assert.equal(readRenderBackend(), 'webgl');
    assert.equal(readSavedRenderBackend(), 'webgpu');
  });
  withBrowser('?render=webgpu', () => assert.equal(readRenderBackend(), 'webgpu'));
});
