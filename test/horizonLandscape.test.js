// Paisaje de fondo (client/js/world/horizonLandscape.js): arranca pegado al borde del suelo que se dibuja (todo el
// valle, o el llano de un escenario) y el bioma del mapa elige sus montañas y colores
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { horizonLandscapeMethods } = await import('../client/js/world/horizonLandscape.js');
const { WORLD_HALF } = await import('../shared/config.js');

function build(map) {
  const world = { scene: new THREE.Scene(), ...horizonLandscapeMethods };
  world.buildHorizonLandscape({ seed: 7, getTerrainHeightAt: () => 16, ...map });
  let minEdge = Infinity, maxH = -Infinity, nearMax = -Infinity;
  const colors = new Set();
  for (const mesh of world.horizonLandscape.children) {
    const p = mesh.geometry.attributes.position.array;
    const c = mesh.geometry.attributes.color.array;
    for (let i = 0; i < p.length; i += 3) {
      const edge = Math.max(Math.abs(p[i]), Math.abs(p[i + 2]));
      minEdge = Math.min(minEdge, edge);
      maxH = Math.max(maxH, p[i + 1]);
      if (Math.hypot(p[i], p[i + 2]) < 260) nearMax = Math.max(nearMax, p[i + 1]);
      if (i % 300 === 0) colors.add(`${(c[i] * 8) | 0},${(c[i + 1] * 8) | 0},${(c[i + 2] * 8) | 0}`);
    }
  }
  return { world, minEdge, maxH, nearMax, colors };
}

test('horizonLandscape: en el valle arranca en el borde del mapa', () => {
  const { minEdge } = build({});
  assert.ok(Math.abs(minEdge - WORLD_HALF) < 1, `borde ${minEdge}`);
});

test('horizonLandscape: en un escenario arranca donde se acaba su suelo y en el desierto hay montañas cerca', () => {
  const { minEdge, nearMax } = build({ groundHalf: 124, biome: 'desert' });
  assert.ok(Math.abs(minEdge - 124) < 1, `borde ${minEdge}`);
  assert.ok(nearMax > 16 + 35, `las montañas tapan el horizonte desde el pueblo (máx. cerca ${nearMax.toFixed(1)})`);
});

test('horizonLandscape: el desierto usa tonos de arena y roca, no los verdes del valle', () => {
  const g = (s) => [...s].filter((k) => { const [r, gr, b] = k.split(',').map(Number); return gr > r && gr > b; }).length / s.size;
  const valle = build({});
  const desierto = build({ groundHalf: 124, biome: 'desert' });
  assert.ok(g(valle.colors) > 0, `el valle tiene verde (${g(valle.colors).toFixed(2)})`);
  assert.equal(g(desierto.colors), 0, 'el desierto no tiene verde');
});

test('horizonLandscape: al cambiar de mapa el paisaje anterior se quita de la escena', () => {
  const { world } = build({});
  world.buildHorizonLandscape({ seed: 7, getTerrainHeightAt: () => 16, groundHalf: 124, biome: 'desert' });
  assert.equal(world.scene.children.filter((o) => o.name === 'horizonLandscape').length, 1);
});

test('horizonLandscape: en altamar no hay montañas (y se quita el paisaje del mapa anterior)', () => {
  const { world } = build({});
  world.buildHorizonLandscape({ seed: 7, getTerrainHeightAt: () => 21, groundHalf: 100, biome: 'ocean' });
  assert.equal(world.scene.children.filter((o) => o.name === 'horizonLandscape').length, 0);
});
