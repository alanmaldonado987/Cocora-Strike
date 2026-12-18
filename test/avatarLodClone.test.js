// Nivel de detalle de los soldados (client/js/player/avatarLod.js) con mallas clonadas: three.js copia userData por
// JSON, así que la geometría base guardada en userData.lodBase llega al clon como un objeto plano (sin .index). Pasó
// en el Carguero el 2026-12-17: "Cannot read properties of undefined (reading 'count')" en canSimplify, cada fotograma.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { syncAvatarLod } = await import('../client/js/player/avatarLod.js');
const { markSharedCocoraResource } = await import('../client/js/world/cocoraAssets.js');

function soldier() {
  const geo = new THREE.SphereGeometry(1, 64, 48); // ~6000 triángulos, con índice
  markSharedCocoraResource(geo);
  const root = new THREE.Group();
  root.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial()));
  return { root, geo };
}

test('avatarLod: un soldado clonado después de ponerle nivel no rompe el fotograma', () => {
  const { root } = soldier();
  syncAvatarLod({ root }, 10); // lejos: guarda userData.lodBase
  const copy = root.clone(true); // userData pasa por JSON
  assert.doesNotThrow(() => syncAvatarLod({ root: copy }, 10));
  assert.doesNotThrow(() => syncAvatarLod({ root: copy }, 200));
  copy.traverse((o) => {
    if (o.isMesh) assert.ok(o.geometry?.isBufferGeometry && o.geometry.attributes.position, 'la malla sigue con geometría válida');
  });
});

test('avatarLod: el clon de un soldado ya simplificado vuelve a su geometría completa al acercarse', async () => {
  const { root, geo } = soldier();
  const mesh = root.children[0];
  const avatar = { root };
  for (let i = 0; i < 200 && mesh.geometry === geo; i++) {
    syncAvatarLod(avatar, 10);
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.notEqual(mesh.geometry, geo, 'lejos lleva la versión simplificada');
  const copy = root.clone(true);
  const twin = { root: copy };
  syncAvatarLod(twin, 10);
  syncAvatarLod(twin, 200);
  assert.ok(copy.children[0].geometry === geo, 'cerca, la geometría completa (la base de verdad, no el objeto copiado)');
});
