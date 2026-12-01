// Consolidación de materiales en la fusión estática de estructuras: misma imagen, menos materiales
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import {
  consolidationKey,
  getConsolidatedMaterial,
  PBR_ATTRIBUTE
} from '../client/js/world/materialConsolidation.js';

register(pathToFileURL(new URL('../tools/perf/loader.mjs', import.meta.url).pathname).href);

test('consolidationKey: solo el color, la rugosidad y la metalicidad pueden diferir', () => {
  const a = new THREE.MeshStandardMaterial({ color: 0xff0000, roughness: 0.3, metalness: 0.1 });
  const b = new THREE.MeshStandardMaterial({ color: 0x00ff00, roughness: 0.9, metalness: 0.0 });
  assert.ok(consolidationKey(a));
  assert.equal(consolidationKey(a), consolidationKey(b));
  for (const other of [
    new THREE.MeshStandardMaterial({ emissive: 0x111111 }),
    new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ flatShading: true }),
    new THREE.MeshStandardMaterial({ map: new THREE.Texture() })
  ]) assert.notEqual(consolidationKey(other), consolidationKey(a));
  assert.notEqual(consolidationKey(new THREE.MeshToonMaterial()), consolidationKey(a));
});

test('consolidationKey: excluye transparentes, colores por vértice y shaders propios', () => {
  assert.equal(consolidationKey(new THREE.MeshStandardMaterial({ transparent: true })), null);
  assert.equal(consolidationKey(new THREE.MeshStandardMaterial({ vertexColors: true })), null);
  assert.equal(consolidationKey(new THREE.MeshPhysicalMaterial()), null);
  const custom = new THREE.MeshStandardMaterial();
  custom.onBeforeCompile = () => {};
  assert.equal(consolidationKey(custom), null);
  // El contorno cel-shaded sí: misma intensidad, misma clave
  const t1 = new THREE.MeshToonMaterial({ color: 0x123456 });
  const t2 = new THREE.MeshToonMaterial({ color: 0x654321 });
  const t3 = new THREE.MeshToonMaterial();
  for (const [m, rim] of [[t1, 0.58], [t2, 0.58], [t3, 0.3]]) {
    m.onBeforeCompile = () => {};
    m.userData.celRim = rim;
  }
  assert.ok(consolidationKey(t1));
  assert.equal(consolidationKey(t1), consolidationKey(t2));
  assert.notEqual(consolidationKey(t1), consolidationKey(t3));
});

test('getConsolidatedMaterial: el shader toma rugosidad y metalicidad del atributo', () => {
  const src = new THREE.MeshStandardMaterial({ color: 0xff0000, roughness: 0.4 });
  const key = consolidationKey(src);
  const cache = new Map();
  const m = getConsolidatedMaterial(src, key, cache);
  assert.equal(getConsolidatedMaterial(new THREE.MeshStandardMaterial({ color: 0x0000ff }), key, cache), m);
  assert.equal(m.vertexColors, true);
  assert.deepEqual(m.color.toArray(), [1, 1, 1]);
  const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
  m.onBeforeCompile(shader, /** @type {any} */ (null));
  assert.match(shader.vertexShader, new RegExp(`attribute vec2 ${PBR_ATTRIBUTE};`));
  assert.match(shader.vertexShader, /vPbrRM = pbrRM;/);
  assert.match(shader.fragmentShader, /float roughnessFactor = vPbrRM\.x;/);
  assert.match(shader.fragmentShader, /float metalnessFactor = vPbrRM\.y;/);
  assert.doesNotMatch(shader.fragmentShader, /#include <roughnessmap_fragment>|#include <metalnessmap_fragment>/);
  assert.equal(src.color.getHex(), 0xff0000, 'el original no cambia');
});

test('mergeStaticStructures: piezas con materiales de distinto color quedan en una malla con su color por vértice', async () => {
  const noop = () => {};
  const ctx = new Proxy({}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : k === 'getImageData' || k === 'createImageData' ? (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : k === 'measureText' ? () => ({ width: 10 }) : noop), set: () => true });
  const mkCanvas = () => ({ width: 64, height: 64, style: {}, getContext: () => ctx, addEventListener: noop, toDataURL: () => '' });
  globalThis.window ??= /** @type {any} */ ({ location: { search: '' }, devicePixelRatio: 1, innerWidth: 1920, innerHeight: 1080, localStorage: { getItem: () => null, setItem: noop }, addEventListener: noop });
  globalThis.document ??= /** @type {any} */ ({ createElement: (t) => (t === 'canvas' ? mkCanvas() : { style: {}, appendChild: noop, getContext: () => ctx }), createElementNS: () => mkCanvas(), body: { appendChild: noop } });
  const { structureMethods } = await import('../client/js/world/structures.js');

  const root = new THREE.Group();
  const colors = [0xff0000, 0x00ff00, 0x0000ff];
  const sources = colors.map((c, i) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.2 + i * 0.3, metalness: i * 0.1 }));
  sources.forEach((mat, i) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    mesh.position.set(i * 2, 0, 0);
    root.add(mesh);
  });
  const custom = new THREE.MeshStandardMaterial();
  custom.onBeforeCompile = () => {};
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), custom));
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), custom));

  const fake = { structuresGroup: root, doorVisuals: new Map(), lightAnchors: [], heliAnimState: null, sharedGeometries: new Set() };
  structureMethods.mergeStaticStructures.call(fake);

  const meshes = root.children.filter((o) => o.isMesh);
  assert.equal(meshes.length, 2, 'una malla consolidada y otra con el shader propio');
  const merged = meshes.find((m) => m.material.vertexColors);
  assert.ok(merged);
  const col = merged.geometry.attributes.color;
  const rm = merged.geometry.attributes[PBR_ATTRIBUTE];
  const pos = merged.geometry.attributes.position;
  const perBox = pos.count / 3;
  for (let i = 0; i < 3; i++) {
    const v = i * perBox;
    const x = pos.getX(v);
    const idx = Math.round(x / 2); // cada caja conserva su lugar
    // getX/Y/Z desnormalizan el Uint16: el error máximo es medio paso (1/131070)
    const want = sources[idx].color.toArray();
    [col.getX(v), col.getY(v), col.getZ(v)].forEach((got, k) => assert.ok(Math.abs(got - want[k]) < 1e-5));
    assert.ok(Math.abs(rm.getX(v) - sources[idx].roughness) < 1e-5 && Math.abs(rm.getY(v) - sources[idx].metalness) < 1e-5);
    assert.ok(col.normalized && col.array instanceof Uint16Array);
  }
});
