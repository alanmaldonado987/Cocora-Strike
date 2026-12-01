// Pool fijo de luces puntuales (client/js/world/lights.js): los destellos de explosivos toman una luz al instante
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

register(pathToFileURL(new URL('../tools/perf/loader.mjs', import.meta.url).pathname).href);
const { lightMethods, MAX_ACTIVE_POINT_LIGHTS } = await import('../client/js/world/lights.js');

function makeWorld() {
  const scene = new THREE.Scene();
  const w = {
    ...lightMethods,
    lightAnchors: [],
    lightCandidates: [],
    pointLightSlots: [],
    compareLightCandidates: (a, b) => a.userData.lightScore - b.userData.lightScore,
    updateHorizonCulling() {},
    updateInstanceCulling() {}
  };
  for (let i = 0; i < MAX_ACTIVE_POINT_LIGHTS; i++) {
    const light = new THREE.PointLight('#ffffff', 0, 1, 2);
    scene.add(light);
    w.pointLightSlots.push({ light, anchor: null, weight: 0 });
  }
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 500);
  camera.position.set(0, 2, 0);
  camera.lookAt(0, 2, -10);
  return { w, scene, camera };
}

test('luces: con el pool lleno, un destello prioritario entra al instante a plena intensidad y se libera al apagarse', () => {
  const { w, scene, camera } = makeWorld();
  // Más lámparas visibles que luces: todas las ranuras ocupadas
  for (let i = 0; i < MAX_ACTIVE_POINT_LIGHTS + 3; i++) w.addLightAnchor(scene, '#ffcf75', 1.2, 14, 1.7, (i - 4) * 2, 2, -8 - i);
  for (let f = 0; f < 60; f++) w.updateRenderBudget(null, camera, 1 / 60);
  assert.equal(w.pointLightSlots.filter((s) => s.anchor).length, MAX_ACTIVE_POINT_LIGHTS);

  const flash = w.addLightAnchor(scene, '#ffb15c', 0, 30, 2, 0, 1, -30, true);
  flash.userData.light.priority = true;
  flash.userData.light.intensity = 12;
  w.updateRenderBudget(null, camera, 1 / 60);
  const slot = w.pointLightSlots.find((s) => s.anchor === flash);
  assert.ok(slot, 'tomó una ranura en el mismo fotograma');
  assert.equal(slot.light.intensity, 12, 'sin fundido');
  assert.equal(slot.light.color.getHexString(), 'ffb15c');

  flash.visible = false;
  w.updateRenderBudget(null, camera, 1 / 60);
  assert.ok(!w.pointLightSlots.some((s) => s.anchor === flash), 'apagado, deja la ranura');
});

test('luces: el preset baja deja 2 luces en la escena y nunca usa más', () => {
  const { w, scene, camera } = makeWorld();
  w.applyPointLightBudget(2);
  let lights = 0;
  scene.traverse((o) => { if (o.isPointLight) lights++; });
  assert.equal(lights, 2);
  for (let i = 0; i < 5; i++) w.addLightAnchor(scene, '#ffcf75', 1.2, 14, 1.7, i * 2 - 4, 2, -8 - i);
  for (let f = 0; f < 30; f++) w.updateRenderBudget(null, camera, 1 / 60);
  assert.equal(w.pointLightSlots.filter((s) => s.anchor).length, 2);
});
