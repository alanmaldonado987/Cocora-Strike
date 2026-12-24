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
  const viewReady = { ok: true };
  const dc = Object.create(DroneControl.prototype);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
  camera.position.set(0, 1.6, 0);
  const gestures = [];
  const sent = [];
  const fired = [];
  const holds = [];
  const parks = [];
  const droneRoot = new THREE.Object3D();
  droneRoot.position.set(5, 20, 5);
  Object.assign(dc, {
    net: { droneInput: (m) => sent.push(m), droneFire: (w, d) => fired.push([w, d]), droneUse() {} },
    camera,
    localPlayer: {
      yaw: 0,
      avatar: null,
      clearActiveInputs() {},
      fpRig: { setInteractHold: (on) => holds.push(on), parkInteract: () => parks.push(1) },
      playInteractGesture(kind) {
        gestures.push(kind);
        return kind === 'drone_return' ? 0.56 : gestureS;
      }
    },
    world: { getDroneView: () => (viewReady.ok ? { root: droneRoot, yaw: 0, state: { type: 'halcon', hp: 50, maxHp: 50, ammo: { missile: 2 } } } : null) },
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
  return { dc, camera, gestures, sent, fired, holds, parks, viewReady };
}

test('Atlas recién desplegado: se lanza con las manos y la vista pasa al dron al acabar el gesto', () => {
  const { dc, camera, gestures, sent, holds, parks } = setup();
  dc.onItems({ items: { atlas: 0, halcon: 1 }, active: { atlas: 'd1' }, control: 'd1' });
  assert.deepEqual(gestures, ['drone_launch']);
  assert.ok(dc.isControlling(), 'las teclas ya van al dron');
  assert.equal(dc.viewOnDrone(), false, 'la vista aún en el personaje');
  assert.ok(dc.ui.root.classList.contains('hidden'), 'panel del dron aún oculto');
  assert.deepEqual(holds, [true], 'las manos se quedan con el mando hasta que pase la vista');
  for (let i = 0; i < 30; i++) dc.update(1 / 60);
  assert.ok(camera.position.distanceTo(new THREE.Vector3(0, 1.6, 0)) < 1e-6, 'cámara quieta en el personaje');
  assert.equal(sent.length, 0, 'sin mando al dron mientras la vista sigue en el personaje');
  for (let i = 0; i < 25; i++) dc.update(1 / 60);
  assert.ok(dc.viewOnDrone(), 'vista en el dron');
  assert.ok(camera.position.y > 15, 'cámara en el dron');
  assert.equal(dc.ui.root.classList.contains('hidden'), false, 'panel a la vista');
  assert.deepEqual(holds, [true]);
  assert.equal(parks.length, 1, 'al pasar la vista el gesto se acaba (sin volver solo ni sonar mientras se vuela)');
  for (let i = 0; i < 5; i++) dc.update(1 / 60);
  assert.ok(sent.length > 0, 'ya en el dron, el mando le llega');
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

test('durante el gesto el clic no dispara (Halcón), ni el ratón ni las teclas mueven el dron a ciegas', () => {
  const { dc, fired, sent } = setup({ gestureS: 0.5 });
  dc.items = { atlas: 0, halcon: 1 };
  dc.onItems({ items: { atlas: 0, halcon: 0 }, active: { halcon: 'h1' }, control: 'h1' });
  assert.equal(dc.controlType, 'halcon');
  const yaw = dc.yaw;
  const pitch = dc.pitch;
  const zoom = dc.zoom;
  assert.equal(dc.onMouseDown(0), true, 'el clic se consume');
  dc.fire();
  assert.equal(fired.length, 0, 'sin disparo durante el gesto');
  assert.equal(dc.onMouseMove(200, 120), true);
  assert.equal(dc.yaw, yaw);
  assert.equal(dc.pitch, pitch);
  assert.equal(dc.onKeyDown('KeyW', { repeat: false }), true);
  assert.equal(dc.keys.KeyW, undefined, 'la tecla no queda pulsada para el dron');
  assert.equal(dc.onWheel(-100), true);
  assert.equal(dc.zoom, zoom);
  for (let i = 0; i < 20; i++) dc.update(1 / 60);
  assert.equal(sent.length, 0);
  for (let i = 0; i < 20; i++) dc.update(1 / 60);
  assert.ok(dc.viewOnDrone());
  dc.onMouseDown(0);
  assert.equal(fired.length, 1, 'con la vista en el dron, dispara');
});

test('de un dron a otro (Halcón → J): sin gesto ni vuelta al personaje', () => {
  const { dc, gestures } = setup({ gestureS: 0.5 });
  dc.items = { atlas: 0, halcon: 0 };
  dc.onItems({ items: { atlas: 0, halcon: 0 }, active: { atlas: 'd1', halcon: 'h1' }, control: 'h1' });
  for (let i = 0; i < 40; i++) dc.update(1 / 60);
  assert.ok(dc.viewOnDrone());
  dc.onItems({ items: { atlas: 0, halcon: 0 }, active: { atlas: 'd1', halcon: 'h1' }, control: 'd1' });
  assert.deepEqual(gestures, ['drone_link'], 'sin otro gesto');
  assert.equal(dc.handoff, 0);
  assert.ok(dc.viewOnDrone(), 'la vista sigue en un dron');
});

test('el dron aún no se ve al acabar el gesto: la vista espera (con el mando en las manos) y pasa cuando aparece', () => {
  const { dc, holds, parks, viewReady, camera } = setup({ gestureS: 0.3 });
  viewReady.ok = false;
  dc.onItems({ items: { atlas: 0 }, active: { atlas: 'd1' }, control: 'd1' });
  for (let i = 0; i < 60; i++) dc.update(1 / 60);
  assert.equal(dc.viewOnDrone(), false);
  assert.deepEqual(holds, [true], 'el gesto sigue esperando');
  viewReady.ok = true;
  dc.update(1 / 60);
  assert.ok(dc.viewOnDrone());
  assert.ok(camera.position.y > 15);
  assert.deepEqual(holds, [true]);
  assert.equal(parks.length, 1);
});

test('un gesto que falla no deja el control a medias: la vista pasa en el acto y la salida limpia igual', () => {
  const { dc, camera } = setup();
  dc.localPlayer.playInteractGesture = () => {
    throw new Error('roto');
  };
  const warn = console.warn;
  console.warn = () => {};
  try {
    dc.onItems({ items: { atlas: 0 }, active: { atlas: 'd1' }, control: 'd1' });
    assert.equal(dc.handoff, 0);
    assert.ok(dc.viewOnDrone());
    dc.update(1 / 60);
    assert.ok(camera.position.y > 15);
    dc.onItems({ items: { atlas: 0 }, active: { atlas: 'd1' }, control: null });
    assert.equal(dc.viewOnDrone(), false);
    assert.ok(dc.ui.root.classList.contains('hidden'), 'panel oculto al salir');
  } finally {
    console.warn = warn;
  }
});

test('mientras la vista no está en el dron, nada lo maneja (aunque el gesto ya hubiera acabado)', () => {
  const { dc, fired, viewReady } = setup({ gestureS: 0.2 });
  viewReady.ok = false;
  dc.items = { atlas: 0, halcon: 1 };
  dc.onItems({ items: { atlas: 0, halcon: 0 }, active: { halcon: 'h1' }, control: 'h1' });
  for (let i = 0; i < 30; i++) dc.update(1 / 60);
  assert.ok(dc.handoff <= 0 && !dc.viewOnDrone());
  dc.onMouseDown(0);
  dc.fire();
  assert.equal(fired.length, 0);
  assert.equal(dc.onKeyDown('KeyW', { repeat: false }), true);
  assert.equal(dc.keys.KeyW, undefined);
});

test('Halcón: la mira es un punto del suelo que el ratón corre y la cámara sigue; clic derecho fija; Shift, vista cenital', () => {
  const { dc, camera, sent, fired } = setup({ gestureS: 0 });
  dc.items = { atlas: 0, halcon: 1 };
  dc.onItems({ items: { atlas: 0, halcon: 0 }, active: { halcon: 'h1' }, control: 'h1' });
  assert.ok(dc.viewOnDrone(), 'sin gesto, la vista pasa en el acto');
  // El setup devuelve un dron nuevo en cada consulta: aquí hace falta uno estable para cambiarle el estado
  const view = dc.world.getDroneView('h1');
  dc.world = { getDroneView: () => view };
  const drone = { x: 5, z: 5 }; // el dron del setup está en (5, 20, 5)
  const dist = () => Math.hypot(dc.aim.x - drone.x, dc.aim.z - drone.z);
  const d0 = dist();
  // Ratón hacia arriba: la mira se aleja del dron; hacia un lado: se corre de lado (misma distancia, otro rumbo)
  dc.onMouseMove(0, -100);
  assert.ok(dist() > d0 + 1, 'arriba = más lejos del dron');
  const yawBefore = Math.atan2(dc.aim.x - drone.x, dc.aim.z - drone.z);
  dc.onMouseMove(100, 0);
  assert.ok(Math.abs(Math.atan2(dc.aim.x - drone.x, dc.aim.z - drone.z) - yawBefore) > 0.05, 'de lado = cambia el rumbo');
  // La cámara mira la mira (en el suelo, y = aimY del servidor) desde la torreta
  view.state.aimY = 2;
  dc.update(1 / 60);
  const dir = camera.getWorldDirection(new THREE.Vector3());
  const want = new THREE.Vector3(dc.aim.x, 2, dc.aim.z).sub(camera.position).normalize();
  assert.ok(dir.distanceTo(want) < 0.01, 'la cámara apunta a la mira');
  assert.ok(camera.position.x === 5 && camera.position.z === 5, 'desde el dron');
  // Mando al servidor: la mira y el fijado
  dc.update(0.1);
  const last = sent[sent.length - 1];
  assert.ok(Math.abs(last.ax - dc.aim.x) < 1e-9 && Math.abs(last.az - dc.aim.z) < 1e-9 && last.lock === false);
  // Clic derecho: fija; el servidor devuelve el punto y la cámara lo mira aunque la mira se mueva
  dc.onMouseDown(2);
  assert.ok(dc.locked && sent[sent.length - 1].lock === true, 'pide fijar');
  const fixed = [dc.aim.x, 1, dc.aim.z];
  view.state.lock = fixed;
  dc.onMouseMove(300, -300);
  dc.update(1 / 60);
  camera.getWorldDirection(dir);
  want.set(fixed[0], fixed[1], fixed[2]).sub(camera.position).normalize();
  assert.ok(dir.distanceTo(want) < 0.01, 'la cámara sigue el punto fijado, no la mira');
  assert.ok(dc.ui.root.classList.contains('locked'), 'la mira se marca como fijada');
  // Clic con el punto fijado: la ráfaga (el blanco lo tiene el servidor)
  dc.onMouseDown(0);
  assert.equal(fired[fired.length - 1][0], 'missile');
  assert.equal(fired[fired.length - 1][1]?.salvo, true);
  // Shift: vista cenital desde encima del punto, mirando hacia abajo
  dc.onKeyDown('ShiftLeft', { repeat: false });
  dc.update(1 / 60);
  camera.getWorldDirection(dir);
  assert.ok(dir.y < -0.99, 'mira hacia abajo');
  assert.ok(Math.abs(camera.position.x - fixed[0]) < 1e-6 && Math.abs(camera.position.z - fixed[2]) < 1e-6, 'encima del punto');
  dc.onKeyUp('ShiftLeft');
  // Soltar
  dc.onMouseDown(2);
  assert.equal(dc.locked, false);
  assert.equal(sent[sent.length - 1].lock, false);
  // Sin punto fijado el clic lanza uno solo: nada más que el arma
  dc.onMouseDown(0);
  assert.deepEqual(fired[fired.length - 1], ['missile', undefined]);
  // Salir deja la mira sin fijar y el panel sin la marca
  dc.onItems({ items: { atlas: 0, halcon: 0 }, active: { halcon: 'h1' }, control: null });
  assert.ok(!dc.ui.root.classList.contains('locked'));
});

test('Halcón: F lanza la ráfaga solo con un punto fijado, en la dirección del punto hacia la mira', () => {
  const { dc, fired } = setup({ gestureS: 0 });
  dc.items = { atlas: 0, halcon: 1 };
  dc.onItems({ items: { atlas: 0, halcon: 0 }, active: { halcon: 'h1' }, control: 'h1' });
  const view = dc.world.getDroneView('h1');
  dc.world = { getDroneView: () => view };
  dc.onKeyDown('KeyF', { repeat: false });
  assert.equal(fired.length, 0, 'sin punto fijado no hay ráfaga');
  dc.onMouseDown(2);
  view.state.lock = [10, 0, 10];
  dc.aim = { x: 10, z: 40 }; // la mira, 30 m más allá en +Z
  dc.onKeyDown('KeyF', { repeat: false });
  assert.equal(fired.length, 1);
  const [weapon, extra] = fired[0];
  assert.equal(weapon, 'missile');
  assert.ok(extra.salvo && Math.abs(extra.dx) < 1e-9 && Math.abs(extra.dz - 1) < 1e-9, 'dirección del punto a la mira');
  // Repetir la tecla no vuelve a disparar
  dc.onKeyDown('KeyF', { repeat: true });
  assert.equal(fired.length, 1);
  // Recién fijado (el punto del servidor aún no llega) el clic ya lanza la ráfaga; la dirección la pone el servidor
  view.state.lock = null;
  dc.onMouseDown(0);
  assert.deepEqual(fired[1], ['missile', { salvo: true, dx: 0, dz: 0 }]);
});

test('Halcón: con la torreta (4) el clic apretado va en el mando y al soltarlo se apaga', () => {
  const { dc, sent, fired } = setup({ gestureS: 0 });
  dc.items = { atlas: 0, halcon: 1 };
  dc.onItems({ items: { atlas: 0, halcon: 0 }, active: { halcon: 'h1' }, control: 'h1' });
  const view = dc.world.getDroneView('h1');
  view.state.ammo.gun = 500;
  dc.world = { getDroneView: () => view };
  dc.onKeyDown('Digit4', { repeat: false });
  assert.equal(dc.weapon, 'gun');
  dc.onMouseDown(0);
  assert.equal(sent[sent.length - 1].trigger, true);
  assert.equal(fired.length, 0, 'la torreta no usa DRONE_FIRE');
  dc.onMouseUp(0);
  assert.equal(sent[sent.length - 1].trigger, false);
  // Cambiar de arma con el clic apretado también suelta el disparador
  dc.onMouseDown(0);
  dc.onKeyDown('Digit1', { repeat: false });
  assert.equal(sent[sent.length - 1].trigger, false);
});
