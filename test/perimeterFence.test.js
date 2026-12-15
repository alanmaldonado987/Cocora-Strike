// Reja del borde de un escenario (client/js/world/perimeterFence.js): malla metálica con postes sobre el borde del
// área de juego (map.playBounds), donde están las paredes invisibles
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildPerimeterFence, FENCE_HEIGHT } from '../client/js/world/perimeterFence.js';

const map = { playBounds: { minX: -80, maxX: 80, minZ: -80, maxZ: 80 }, getTerrainHeightAt: () => 16 };

test('perimeterFence: sigue el borde por los cuatro lados, desde el suelo hasta su altura', () => {
  const fence = buildPerimeterFence(map);
  const box = new THREE.Box3().setFromObject(fence);
  assert.ok(Math.abs(box.min.x + 80) < 0.3 && Math.abs(box.max.x - 80) < 0.3, `x ${box.min.x}..${box.max.x}`);
  assert.ok(Math.abs(box.min.z + 80) < 0.3 && Math.abs(box.max.z - 80) < 0.3, `z ${box.min.z}..${box.max.z}`);
  assert.ok(Math.abs(box.min.y - 16) < 0.05, `base ${box.min.y}`);
  assert.ok(box.max.y >= 16 + FENCE_HEIGHT - 0.01 && FENCE_HEIGHT >= 2.5, `alto ${box.max.y}`);
});

test('perimeterFence: pocas mallas (postes y travesaños juntos, la malla aparte) y la malla calada', () => {
  const fence = buildPerimeterFence(map);
  const meshes = [];
  fence.traverse((o) => o.isMesh && meshes.push(o));
  assert.ok(meshes.length <= 3, `${meshes.length} mallas`);
  const mesh = meshes.find((m) => m.material.alphaTest > 0);
  assert.ok(mesh, 'la malla se ve a través (alphaTest)');
  assert.ok(mesh.material.map?.image?.data, 'textura de malla hecha en código (sin archivos)');
  assert.equal(mesh.material.side, THREE.DoubleSide);
  // La cámara en 3.ª persona no se acerca por una reja que deja ver (rebuildCameraOccluders)
  for (const m of meshes) assert.equal(m.userData.noCameraBlock, true);
});

test('perimeterFence: sin área de juego no hay reja (el valle)', () => {
  assert.equal(buildPerimeterFence({ getTerrainHeightAt: () => 0 }), null);
});

test('perimeterFence: baranda de barco por el contorno del casco (sin malla)', () => {
  const ship = {
    boundaryOutline: [[16, 70], [16, -44], [3, -70], [-3, -70], [-16, -44], [-16, 70]],
    fenceStyle: 'rail',
    getTerrainHeightAt: () => 21
  };
  const fence = buildPerimeterFence(ship);
  const box = new THREE.Box3().setFromObject(fence);
  assert.ok(Math.abs(box.min.x + 16) < 0.3 && Math.abs(box.max.x - 16) < 0.3 && Math.abs(box.min.z + 70) < 0.3 && Math.abs(box.max.z - 70) < 0.3);
  assert.ok(box.max.y - 21 < 1.6 && box.max.y - 21 > 0.9, `baranda de ${(box.max.y - 21).toFixed(2)} m`);
  const meshes = [];
  fence.traverse((o) => o.isMesh && meshes.push(o));
  assert.ok(meshes.every((m) => !(m.material.alphaTest > 0)), 'sin malla calada');
});
