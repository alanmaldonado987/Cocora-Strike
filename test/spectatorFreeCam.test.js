// Cámara libre del espectador (client/js/player/spectator.js): no sale del suelo del mapa (en un escenario, el llano
// alrededor del pueblo: más allá solo hay montañas de decorado, sin suelo)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { spectatorMethods } = await import('../client/js/player/spectator.js');
const { WORLD_HALF } = await import('../shared/config.js');

function freeCam(map, start) {
  const ctl = {
    ...spectatorMethods,
    camera: new THREE.PerspectiveCamera(),
    keys: {},
    yaw: 0,
    pitch: 0,
    spectatorTargets: () => [],
    updateSpectatorViewmodel() {}
  };
  ctl.camera.position.set(...start);
  ctl.updateSpectator(0.016, map);
  return ctl.camera.position;
}

test('spectator: en un escenario la cámara libre queda sobre su suelo', () => {
  const p = freeCam({ groundHalf: 124, getTerrainHeightAt: () => 16 }, [300, 40, -300]);
  assert.ok(Math.abs(p.x) <= 124 && Math.abs(p.z) <= 124, `en ${p.x},${p.z}`);
});

test('spectator: en el valle sigue pudiendo ir hasta el borde del mapa', () => {
  const p = freeCam({ getTerrainHeightAt: () => 16 }, [300, 40, -300]);
  assert.ok(p.x > 290 && p.x <= WORLD_HALF && p.z < -290, `en ${p.x},${p.z}`);
});
