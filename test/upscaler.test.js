// Resolución interna reducida + reescalado con nitidez
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SceneUpscaler, internalSize } from '../client/js/core/upscaler.js';

function fakeRenderer(w = 1920, h = 1080) {
  const calls = [];
  let target = null;
  return {
    calls,
    userData: { backend: 'WebGL' },
    getDrawingBufferSize: (v) => v.set(w, h),
    getRenderTarget: () => target,
    setRenderTarget: (t) => { target = t; },
    render: (scene) => calls.push({ scene, target })
  };
}

test('internalSize: escala por eje, redondeada y nunca 0', () => {
  assert.deepEqual(internalSize(1920, 1080, 0.85), { width: 1632, height: 918 });
  assert.deepEqual(internalSize(3, 2, 0.1), { width: 1, height: 1 });
});

test('SceneUpscaler: con escala < 1 dibuja la escena en la textura reducida y luego reescala al canvas', () => {
  const r = fakeRenderer();
  const up = new SceneUpscaler(/** @type {any} */ (r), { scale: 0.75, samples: 0 });
  const scene = new THREE.Scene();
  let measuredOn = null;
  up.render(scene, new THREE.PerspectiveCamera(), () => { measuredOn = r.calls.length; });
  assert.equal(r.calls.length, 2);
  assert.equal(r.calls[0].scene, scene);
  assert.equal(r.calls[0].target, up.target);
  assert.equal(up.target.width, 1440);
  assert.equal(up.target.height, 810);
  assert.equal(measuredOn, 1, 'la medición va entre la escena y el reescalado');
  assert.equal(r.calls[1].scene, up.quadScene);
  assert.equal(r.calls[1].target, null, 'el reescalado va al canvas');
  assert.deepEqual(up.material.uniforms.uTexel.value.toArray(), [1 / 1920, 1 / 1080]);
  assert.equal(r.userData.renderScale, 0.75);
  assert.equal(r.userData.backend, 'WebGL', 'conserva los demás datos del renderer');
});

test('SceneUpscaler: con escala 1 dibuja directo, sin pase extra', () => {
  const r = fakeRenderer();
  const up = new SceneUpscaler(/** @type {any} */ (r), { scale: 1 });
  up.render(new THREE.Scene(), new THREE.PerspectiveCamera());
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].target, null);
  up.setScale(5);
  assert.equal(up.scale, 1);
  up.setScale(0.1);
  assert.equal(up.scale, 0.3);
});
