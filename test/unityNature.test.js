import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

// unityNature.js importa módulos del cliente con rutas del navegador (/shared/...): se resuelven con el cargador de perf
register(pathToFileURL(new URL('../tools/perf/loader.mjs', import.meta.url).pathname).href);
const { fitToPrototype, relativeTint, splitVariant, UNITY_NATURE } = await import('../client/js/world/unityNature.js');

test('fitToPrototype iguala la altura del prototipo y apoya la base en y=0, centrada en XZ', () => {
  const src = new THREE.BoxGeometry(2, 4, 2).translate(5, 10, -3);
  const target = new THREE.BoxGeometry(1, 8, 1);
  const g = fitToPrototype(src, target, 'height');
  const s = g.boundingBox.getSize(new THREE.Vector3());
  assert.ok(Math.abs(s.y - 8) < 1e-6);
  assert.ok(Math.abs(g.boundingBox.min.y) < 1e-6);
  const c = g.boundingBox.getCenter(new THREE.Vector3());
  assert.ok(Math.abs(c.x) < 1e-6 && Math.abs(c.z) < 1e-6);
});

test("fitToPrototype con 'size' iguala el lado mayor (troncos tumbados)", () => {
  const g = fitToPrototype(new THREE.BoxGeometry(10, 1, 1), new THREE.BoxGeometry(4, 0.6, 0.6), 'size');
  assert.ok(Math.abs(g.boundingBox.getSize(new THREE.Vector3()).x - 4) < 1e-6);
});

test('relativeTint conserva el matiz pero no oscurece la textura', () => {
  const moss = relativeTint(new THREE.Color().setRGB(0.05, 0.09, 0.03));
  const lum = 0.2126 * moss.r + 0.7152 * moss.g + 0.0722 * moss.b;
  assert.ok(lum > 0.85 && lum < 1.15, `luminancia ${lum}`);
  assert.ok(moss.g > moss.r && moss.g > moss.b, 'sigue siendo verdoso');
  const grey = relativeTint(new THREE.Color().setRGB(0.2, 0.2, 0.2));
  assert.ok(Math.abs(grey.r - 1) < 1e-6 && Math.abs(grey.b - 1) < 1e-6);
});

test('cada especie de Unity tiene modelo, ajuste y aclarado', () => {
  for (const [key, spec] of Object.entries(UNITY_NATURE)) {
    assert.match(spec.url, /^nature\/.+\.glb$/, key);
    assert.ok(spec.fit === 'height' || spec.fit === 'size', key);
    assert.ok(spec.tint >= 1 && spec.tint <= 3, key);
  }
});

test('splitVariant reparte por posición: estable, completo y cerca de la proporción pedida', () => {
  const list = [];
  for (let i = 0; i < 400; i++) list.push({ x: (i * 37.1) % 500 - 250, z: (i * 91.7) % 500 - 250 });
  const [a, b] = splitVariant(list, 0.35);
  assert.equal(a.length + b.length, list.length);
  assert.ok(b.length > 100 && b.length < 180, `variante ${b.length}/400`);
  const [, b2] = splitVariant([...list].reverse(), 0.35);
  assert.deepEqual(new Set(b2), new Set(b), 'no depende del orden');
});
