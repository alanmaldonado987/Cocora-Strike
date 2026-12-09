// test/droneHandoff.test.js
// Paso de la vista al dron (client/js/player/droneControl.js) con el gesto de las manos en primera persona
// (fpInteract.js): recién desplegado el Atlas se lanza (drone_launch), el Halcón o volver a un dron en el aire coge el
// mando (drone_link); la cámara sigue en el personaje hasta que acaba el gesto (el dron ya recibe el mando) y al volver
// el mando baja (drone_return). En tercera persona (sin gesto) la vista pasa en el acto.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { DroneControl } = await import('../client/js/player/droneControl.js');

function classes() {
  const set = new Set(['hidden']);
  return { add: (c) => set.add(c), remove: (c) => set.delete(c), toggle: (c, on) => (on ? set.add(c) : set.delete(c)), contains: (c) => set.has(c) };
}

/** DroneControl sin DOM: panel falso, red que anota, jugador que juega el gesto y un dron en (5, 20, 5). */
function setup({ gestureS = 0.8 } = {}) {
  const dc = Object.create(DroneControl.prototype);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
  camera.position.set(0, 1.6, 0);
  const gestures = [];
  const sent = [];
  const droneRoot = new THREE.Object3D();
  droneRoot.position.set(5, 20, 5);
  Object.assign(dc, {
    net: { droneInput: (m) => sent.push(m) },
    camera,
    localPlayer: {
      yaw: 0,
      avatar: null,
      clearActiveInputs() {},
      playInteractGesture(kind) {
        gestures.push(kind);
        return kind === 'drone_return' ? 0.56 : gestureS;
      }
    },
    world: { getDroneView: () => ({ root: droneRoot, yaw: 0, state: { type: 'atlas', hp: 50, maxHp: 50 } }) },
    hud: { showToast() {} },
    audio: null,
    items: { atlas: 1, halcon: 1 },
    active: {},
    controlId: null,
    controlType: null,
    keys: {},
    yaw: 0,
    pitch: -0.2,
    weapon: 'missile',
    zoom: 1,
    sendAccum: 0,
    spotAccum: 0,
    handoff: 0,
    spotted: new Map(),
    ui: { root: { classList: classes(), dataset: {} }, name: {}, hp: { style: {} }, weapons: {}, hint: {}, chips: { classList: classes() } }
  });
  dc.updatePanel = () => {};
  dc.updateSpotting = () => {};
  return { dc, camera, gestures, sent };
}

test('Atlas recién desplegado: se lanza con las manos y la vista pasa al dron al acabar el gesto', () => {
  const { dc, camera, gestures, sent } = setup();
  dc.onItems({ items: { atlas: 0, halcon: 1 }, active: { atlas: 'd1' }, control: 'd1' });
  assert.deepEqual(gestures, ['drone_launch']);
  assert.ok(dc.isControlling(), 'las teclas ya van al dron');
  assert.equal(dc.viewOnDrone(), false, 'la vista aún en el personaje');
  assert.ok(dc.ui.root.classList.contains('hidden'), 'panel del dron aún oculto');
  for (let i = 0; i < 30; i++) dc.update(1 / 60);
  assert.ok(camera.position.distanceTo(new THREE.Vector3(0, 1.6, 0)) < 1e-6, 'cámara quieta en el personaje');
  assert.ok(sent.length > 0, 'el dron recibe el mando durante el gesto');
  for (let i = 0; i < 25; i++) dc.update(1 / 60);
  assert.ok(dc.viewOnDrone(), 'vista en el dron');
  assert.ok(camera.position.y > 15, 'cámara en el dron');
  assert.equal(dc.ui.root.classList.contains('hidden'), false, 'panel a la vista');
  // Volver al personaje: el mando baja
  dc.onItems({ items: { atlas: 0, halcon: 1 }, active: { atlas: 'd1' }, control: null });
  assert.deepEqual(gestures, ['drone_launch', 'drone_return']);
  assert.equal(dc.viewOnDrone(), false);
});

test('volver a un dron en el aire o desplegar el Halcón: coger el mando (sin lanzar)', () => {
  const { dc, gestures } = setup({ gestureS: 0.5 });
  dc.items = { atlas: 0, halcon: 1 };
  dc.onItems({ items: { atlas: 0, halcon: 1 }, active: { atlas: 'd1' }, control: 'd1' });
  assert.deepEqual(gestures, ['drone_link'], 'el Atlas ya estaba en el aire');
  dc.onItems({ items: { atlas: 0, halcon: 1 }, active: { atlas: 'd1' }, control: null });
  dc.onItems({ items: { atlas: 0, halcon: 0 }, active: { atlas: 'd1', halcon: 'h1' }, control: 'h1' });
  assert.equal(gestures.at(-1), 'drone_link', 'Halcón: el mando, no se lanza con las manos');
});

test('tercera persona (sin gesto): la vista pasa en el acto; derribado durante el gesto, vuelve sin quedarse a medias', () => {
  const { dc, camera } = setup({ gestureS: 0 });
  dc.onItems({ items: { atlas: 0 }, active: { atlas: 'd1' }, control: 'd1' });
  assert.ok(dc.viewOnDrone());
  dc.update(1 / 60);
  assert.ok(camera.position.y > 15);
  const b = setup();
  b.dc.onItems({ items: { atlas: 0 }, active: { atlas: 'd1' }, control: 'd1' });
  b.dc.update(1 / 60);
  b.dc.onDestroyed({ droneId: 'd1', type: 'atlas' });
  assert.equal(b.dc.handoff, 0);
  assert.equal(b.dc.isControlling(), false);
  assert.equal(b.gestures.at(-1), 'drone_return');
});
