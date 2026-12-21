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

/** Jugador eliminado que mira desde los ojos de otro (vista 'pov'), con el cuerpo de ese otro. */
function watching() {
  const root = new THREE.Group();
  const body = new THREE.Mesh();
  root.add(body);
  const avatar = { root, lod: { level: 2, retry: 0, gloves: false } };
  const target = { id: 'b', name: 'B', alive: true, avatar, position: new THREE.Vector3(), yaw: 0, pitch: 0 };
  const ctl = {
    ...spectatorMethods,
    camera: new THREE.PerspectiveCamera(),
    keys: {},
    yaw: 0,
    pitch: 0,
    spectatorTargets: () => [target],
    updateSpectatorViewmodel() {}
  };
  ctl.updateSpectator(0.016, null);
  return { ctl, body, root, avatar };
}

test('spectator: al reaparecer se vuelve a ver a quien se miraba desde sus ojos', () => {
  const { ctl, body, root, avatar } = watching();
  const cam = ctl.camera.layers;
  assert.equal(body.layers.test(cam), false, 'desde sus ojos no se dibuja su cuerpo');
  ctl.resetSpectator(); // respawn.js (Resurgimiento), ronda nueva de Equipos y partida nueva
  assert.ok(body.layers.test(cam) && root.layers.test(cam), 'quedó invisible para quien reapareció');
  assert.equal(avatar.lod.retry, 1, 'su nivel de detalle se vuelve a aplicar');
});
