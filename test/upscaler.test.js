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

// El precalentado de shaders (core/quality.js) compila cada programa para el destino que dice sceneTarget(): si render
// dibuja en otro, el primer fotograma compila de golpe la otra variante de todos (5 s congelado en la sala, medido con
// la caché de shaders vacía en una Intel UHD 620 y calidad alta).
test('SceneUpscaler: el destino de la escena es el mismo para el precalentado y para dibujar', () => {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera();
  const cases = [
    { opts: { scale: 1, samples: 0 }, target: false },
    { opts: { scale: 0.75, samples: 0 }, target: true },
    { opts: { scale: 1, samples: 2, filter: /** @type {'edge'} */ ('edge') }, target: true },
    { opts: { scale: 1, samples: 0, alwaysTarget: true }, target: true }
  ];
  for (const c of cases) {
    const r = fakeRenderer();
    const up = new SceneUpscaler(/** @type {any} */ (r), c.opts);
    assert.equal(up.usesTarget(), c.target, JSON.stringify(c.opts));
    assert.equal(up.sceneTarget(), c.target ? up.target : null);
    up.render(scene, cam);
    assert.equal(r.calls[0].target, up.sceneTarget(), 'la escena se dibuja donde dijo sceneTarget');
  }
});

test('SceneUpscaler: con postproceso (o en reserva) a escala 1 la escena va a la textura y no cambia de destino', () => {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera();
  const r = fakeRenderer();
  const up = new SceneUpscaler(/** @type {any} */ (r), { scale: 1, samples: 0 });
  const seen = [];
  const postFx = { render: (tex) => seen.push(tex) };
  up.setPostFx(postFx, true);
  assert.equal(up.sceneTarget(), up.target);
  up.render(scene, cam);
  assert.equal(r.calls.length, 1, 'solo la escena: el pase final lo hace el postproceso');
  assert.equal(r.calls[0].target, up.target);
  assert.equal(seen[0], up.target.texture);

  // El gobernador lo salta: sigue a la textura y el pase de reescalado de siempre la lleva al lienzo
  up.setPostFx(null, true);
  assert.equal(up.sceneTarget(), up.target, 'en reserva el destino no cambia');
  r.calls.length = 0;
  up.render(scene, cam);
  assert.deepEqual(r.calls.map((c) => c.scene), [scene, up.quadScene]);
  assert.equal(r.calls[0].target, up.target);
  assert.equal(seen.length, 1, 'saltado: no se llama');

  // Sin postproceso del todo (se apagó en Ajustes): directo al lienzo otra vez
  up.setPostFx(null);
  assert.equal(up.sceneTarget(), null);
});
