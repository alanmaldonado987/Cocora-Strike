// test/fpInteract.test.js
// Gestos de la tecla E y del dron en primera persona (client/js/player/fpInteract.js) con los brazos de verdad (arms.glb):
// el arma baja antes de que salgan las manos, la mano va adonde está lo que se toca en pantalla, la que no se usa queda
// fuera de la vista, el mando del dron va en las dos manos, y al cortar (disparar, morir, vehículo, cambiar de arma,
// partida nueva) no queda nada en pantalla y el arma vuelve.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { setOutfitTextureLoader } = await import('../client/js/player/fpArmsOutfit.js');
setOutfitTextureLoader(() => new THREE.Texture());
const { FpArms } = await import('../client/js/player/fpArms.js');
const { fpInteractMethods } = await import('../client/js/player/fpInteract.js');
const { INTERACT_SPECS, interactSwitchAt } = await import('../client/js/player/interactTimeline.js');
const { CONTROLLER_GRIPS } = await import('../client/js/player/interactProps.js');

const FP_DIR = new URL('../client/assets/models/fp/', import.meta.url);
const meta = JSON.parse(fs.readFileSync(new URL('packs.json', FP_DIR), 'utf8')).arms;
async function loadArms() {
  const buf = fs.readFileSync(new URL(meta.file, FP_DIR));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  return new FpArms(meta, gltf);
}
const arms = await loadArms();

/** La cámara del juego: en (0, 1.62, 0) mirando a −Z (como el arnés). */
const gameCam = new THREE.PerspectiveCamera(78, 16 / 9, 0.05, 500);
gameCam.position.set(0, 1.62, 0);
gameCam.updateMatrixWorld();

/** Lo mínimo del viewmodel que usa fpInteract: su escena con la cámara en el origen y los brazos del pack. */
function fakeRig(extra = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.01, 6);
  scene.add(camera);
  return Object.assign(Object.create(fpInteractMethods), {
    packArms: arms, arms: null, camera, scene, bobTime: 0, _dt: 1 / 60, currentWeapon: 'assault_rifle', healHide: false,
    _driveArmsShown: false, armsStatus: () => 'ready', ensurePackArms() {}, hideHealProps() {}, ...extra
  });
}
const info = (extra = {}) => ({ visible: true, alive: true, state: 'ground', isHealing: false, reloading: false, aimingZoom: false, moving: false, onGround: true, driveCamera: gameCam, ...extra });
/** Un fotograma del viewmodel: estado del gesto y, si se ven, las manos. */
function frame(rig, inf = info()) {
  rig.stepInteract(1 / 60, inf);
  if (rig.interactHide) rig.solveInteractView(inf);
  else rig.hideInteractProps();
}
/** Arranca un gesto con el viewmodel ya en marcha (playInteract necesita un fotograma visto). */
function play(rig, kind, target = null) {
  frame(rig);
  return rig.playInteract(kind, target);
}
function runTo(rig, t, inf = info()) {
  const n = Math.round(t * 60);
  for (let i = 0; i < n; i++) frame(rig, inf);
}
/** Punto de la cámara del arma en pantalla (NDC). */
const ndc = (rig, world) => world.clone().project(rig.camera);
/** Centro de la palma (mundo) de una mano. */
const palmOf = (side) => (side === 'L' ? arms.leftHand.localToWorld(arms.palmL.clone()) : arms.rightHand.localToWorld(arms.palmR.clone()));

test('puerta: el arma baja primero; la izquierda va a la puerta (empuja) y la derecha queda fuera de la vista', () => {
  const rig = fakeRig();
  const target = { x: -0.25, y: 1.05, z: -1.2, push: true };
  const d = play(rig, 'door', target);
  assert.ok(d > 0.3 && d < 1);
  frame(rig);
  assert.ok(rig.interactLower > 0 && !rig.interactHide, 'el arma bajando, sin manos aún');
  const sp = INTERACT_SPECS.door;
  runTo(rig, (sp.act[0] + sp.act[1]) / 2 - 2 / 60);
  assert.ok(rig.interactHide && arms.root.visible, 'manos del gesto');
  rig.camera.updateMatrixWorld(true);
  const l = ndc(rig, palmOf('L'));
  const r = ndc(rig, palmOf('R'));
  assert.ok(Math.abs(l.x) < 1 && Math.abs(l.y) < 1, `palma izquierda a la vista (${l.x.toFixed(2)}, ${l.y.toFixed(2)})`);
  assert.ok(r.y < -1, `mano derecha fuera de la vista (${r.y.toFixed(2)})`);
  // La palma cae en pantalla cerca de donde está la hoja sobre la manija (empujar: a la altura del pecho)
  const p = new THREE.Vector3(target.x, target.y + 0.3, target.z).project(gameCam);
  assert.ok(Math.hypot(l.x - p.x, l.y - p.y) < 0.35, `palma sobre la hoja (${l.x.toFixed(2)},${l.y.toFixed(2)} frente a ${p.x.toFixed(2)},${p.y.toFixed(2)})`);
  // Palma hacia delante (empuja)
  const palm = arms.palmDir('Left', new THREE.Vector3()).applyQuaternion(rig.camera.getWorldQuaternion(new THREE.Quaternion()).invert());
  assert.ok(palm.z < -0.5, `palma hacia la puerta (${palm.z.toFixed(2)})`);
  runTo(rig, 1);
  assert.equal(rig.interactLower, 0, 'el arma arriba al final');
  assert.equal(rig.interactHide, false);
  assert.equal(arms.root.visible, false, 'sin manos del gesto');
});

test('puerta: tirar cierra el puño en la manija y la mano vuelve hacia el cuerpo', () => {
  const rig = fakeRig();
  play(rig, 'door', { x: -0.25, y: 1.05, z: -0.8, push: false });
  const sp = INTERACT_SPECS.door;
  runTo(rig, sp.act[0]);
  const z0 = rig.camera.worldToLocal(palmOf('L')).z;
  runTo(rig, sp.act[1] - sp.act[0] - 1 / 60);
  const z1 = rig.camera.worldToLocal(palmOf('L')).z;
  assert.ok(z1 > z0 + 0.05, `la mano tira hacia atrás (${z0.toFixed(2)} → ${z1.toFixed(2)})`);
});

test('recoger: la izquierda baja al objeto (abajo en pantalla), lo agarra y se lo lleva', () => {
  const rig = fakeRig();
  play(rig, 'loot', { x: 0.05, y: 0.1, z: -0.9 });
  const sp = INTERACT_SPECS.loot;
  runTo(rig, sp.act[1]);
  const l = ndc(rig, palmOf('L'));
  assert.ok(l.y < -0.3 && l.y > -1.1, `mano abajo, hacia el suelo (${l.y.toFixed(2)})`);
  // Los dedos cerrados (agarre fist): el índice doblado respecto a la mano abierta
  runTo(rig, 0.1);
  const closed = arms.fingers.L[4].quaternion.clone();
  arms.setGrip('open', 'open');
  assert.ok(closed.angleTo(arms.fingers.L[4].quaternion) > 0.3, 'dedos cerrados sobre el objeto');
  runTo(rig, 1);
  assert.equal(rig.interactHide, false);
});

test('regalo y caja militar: las dos manos, a los lados de lo que se abre', () => {
  for (const kind of ['gift', 'crate']) {
    const rig = fakeRig();
    play(rig, kind, { x: 0, y: 0.3, z: -0.9 });
    const sp = INTERACT_SPECS[kind];
    runTo(rig, sp.act[1]);
    const l = ndc(rig, palmOf('L'));
    const r = ndc(rig, palmOf('R'));
    assert.ok(Math.abs(l.x) < 1 && Math.abs(r.x) < 1 && l.y > -1 && r.y > -1, `${kind}: las dos manos a la vista`);
    assert.ok(l.x < r.x - 0.2, `${kind}: izquierda a la izquierda`);
    assert.ok(Math.abs(l.x + r.x) < 0.3, `${kind}: simétricas alrededor del objeto (${l.x.toFixed(2)}, ${r.x.toFixed(2)})`);
  }
});

test('enderezar: las palmas empujan mientras se mantiene y al soltar vuelve el arma', () => {
  const rig = fakeRig();
  play(rig, 'flip', { x: 0, y: 1, z: -1 });
  runTo(rig, 1.2);
  assert.ok(rig.interactHide && arms.root.visible, 'sigue empujando');
  assert.equal(play(rig, 'flip'), 0, 'otra E mientras se mantiene no lo reinicia');
  rig.releaseInteractHold('flip');
  runTo(rig, 0.5);
  assert.equal(rig.interactHide, false);
  assert.equal(rig.interactLower, 0);
});

test('dron: el mando sube y las palmas en sus empuñaduras cuando pasa la vista; al volver baja y se libera', () => {
  const rig = fakeRig();
  const sw = play(rig, 'drone_launch');
  assert.equal(sw, interactSwitchAt('drone_launch'));
  runTo(rig, sw);
  const g = rig._intProp;
  assert.ok(g?.visible, 'mando a la vista');
  for (const side of ['L', 'R']) {
    const grip = g.localToWorld(new THREE.Vector3().fromArray(CONTROLLER_GRIPS[side]));
    const d = palmOf(side).distanceTo(grip);
    assert.ok(d < 0.04, `palma ${side} en su empuñadura (${(d * 100).toFixed(1)} cm)`);
  }
  // De vuelta al personaje: empieza con el mando arriba y acaba sin él y con el arma
  rig.playInteract('drone_return');
  frame(rig);
  assert.ok(rig.interactHide && g.visible);
  runTo(rig, 1);
  assert.equal(g.visible, false);
  assert.equal(rig.interactLower, 0);
  const geo = g.children[0].geometry;
  let disposed = false;
  geo.addEventListener('dispose', () => (disposed = true));
  rig.resetInteract(true);
  assert.ok(disposed && !rig._intProp && !g.parent, 'mando liberado en la partida nueva');
});

test('cortes: disparar sube el arma ya; morir, el vehículo o la M2 lo quitan en el acto', () => {
  const sp = INTERACT_SPECS.gift;
  const mid = (sp.act[0] + sp.act2[1]) / 2;
  // Disparar: sin manos en el siguiente fotograma y el arma arriba en < 0.2 s
  let rig = fakeRig();
  play(rig, 'gift', { x: 0, y: 0.3, z: -0.9 });
  runTo(rig, mid);
  rig.interruptInteract();
  frame(rig);
  assert.equal(rig.interactHide, false);
  assert.equal(arms.root.visible, false);
  runTo(rig, 0.2);
  assert.equal(rig.interactLower, 0);
  // Apuntar, recargar o curarse: igual
  for (const extra of [{ aimingZoom: true }, { reloading: true }, { isHealing: true }]) {
    rig = fakeRig();
    play(rig, 'gift', { x: 0, y: 0.3, z: -0.9 });
    runTo(rig, mid);
    frame(rig, info(extra));
    assert.equal(rig.interactHide, false, JSON.stringify(extra));
  }
  // En seco
  for (const extra of [{ alive: false }, { driving: 'hummer' }, { mount: {} }, { visible: false }]) {
    rig = fakeRig();
    play(rig, 'gift', { x: 0, y: 0.3, z: -0.9 });
    runTo(rig, mid);
    frame(rig, info(extra));
    assert.equal(rig.interactLower, 0, JSON.stringify(extra));
    assert.equal(rig.interactHide, false);
    assert.equal(rig.interactBusy(), false);
  }
  // Cambio de arma (viewmodel.setWeapon → resetInteract)
  rig = fakeRig();
  play(rig, 'door');
  runTo(rig, 0.25);
  rig.resetInteract();
  assert.equal(rig.interactBusy(), false);
  assert.equal(arms.root.visible, false);
});

test('no se juega si no se ve o las manos están ocupadas', () => {
  let rig = fakeRig();
  frame(rig, info({ visible: false }));
  assert.equal(rig.playInteract('door'), 0, 'tercera persona');
  rig = fakeRig();
  frame(rig, info({ isHealing: true }));
  assert.equal(rig.playInteract('loot'), 0, 'curándose');
  rig = fakeRig({ currentWeapon: 'throwable', cooking: true });
  frame(rig);
  assert.equal(rig.playInteract('door'), 0, 'granada preparada');
  rig = fakeRig();
  assert.equal(play(rig, 'nada'), 0, 'gesto desconocido');
});

test('dos E seguidas: el arma no asoma entre un gesto y el siguiente', () => {
  const rig = fakeRig();
  play(rig, 'door', { x: -0.25, y: 1.05, z: -1.2 });
  runTo(rig, 0.3);
  rig.playInteract('loot', { x: 0, y: 0.1, z: -0.9 });
  for (let i = 0; i < 20; i++) {
    frame(rig);
    assert.ok(rig.interactLower > 0.95, `arma abajo (${rig.interactLower.toFixed(2)})`);
  }
});

test('sin brazos del pack (arms.glb falló) y sin los del soldado: el mando igual y sin errores', () => {
  const rig = fakeRig({ packArms: null, armsStatus: () => 'failed' });
  play(rig, 'drone_link');
  runTo(rig, interactSwitchAt('drone_link'));
  assert.ok(rig._intProp?.visible);
  runTo(rig, 0.2);
  rig.resetInteract(true);
});

// ---------------------------------------------------------------- ronda 2

const { CONTROLLER_STICKS } = await import('../client/js/player/interactProps.js');
const { LOOT_DIP_M } = await import('../client/js/player/fpInteract.js');

test('mando: la yema de cada pulgar sobre el capuchón de su palanca y los dedos cerrados', () => {
  const rig = fakeRig();
  play(rig, 'drone_link');
  runTo(rig, interactSwitchAt('drone_link') + 0.05);
  const g = rig._intProp;
  for (const p of ['L', 'R']) {
    const stick = g.localToWorld(new THREE.Vector3().fromArray(CONTROLLER_STICKS[p]));
    const t3 = arms.scene.getObjectByName(`${p}_thumb3`);
    const tip = (t3.children.find((c) => c.isBone) || t3).getWorldPosition(new THREE.Vector3());
    const d = tip.distanceTo(stick);
    assert.ok(d < 0.03, `pulgar ${p} en su palanca (${(d * 100).toFixed(1)} cm)`);
  }
});

test('Atlas: en las manos hasta lo alto del impulso; después sube solo y se pierde, y sube el mando', () => {
  const rig = fakeRig();
  play(rig, 'drone_launch');
  const rel = INTERACT_SPECS.drone_launch.releaseAt;
  runTo(rig, rel - 0.05);
  const d = rig._intAtlas;
  assert.ok(d?.visible, 'el Atlas en las manos');
  const mid = palmOf('L').add(palmOf('R')).multiplyScalar(0.5);
  const at = d.getWorldPosition(new THREE.Vector3());
  assert.ok(at.distanceTo(mid) < 0.12, `sobre las palmas (${at.distanceTo(mid).toFixed(2)} m)`);
  const y0 = rig.camera.worldToLocal(at.clone()).y;
  runTo(rig, 0.2);
  assert.ok(d.visible && rig.camera.worldToLocal(d.getWorldPosition(new THREE.Vector3())).y > y0 + 0.15, 'sube suelto');
  runTo(rig, 0.4);
  assert.equal(d.visible, false, 'se pierde');
  assert.ok(rig._intProp.visible, 'y el mando en las manos');
  rig.resetInteract(true);
  assert.equal(rig._intAtlas, null);
});

test('puerta a 0.75 m: la palma llega a la hoja (el cuerpo se inclina); a 2.5 m, empujón corto sin estirar', () => {
  const near = fakeRig();
  // Manija a 0.75 m delante y a la izquierda (la palma va 30 cm más arriba)
  const target = { x: -0.15, y: 1.32 - 0.3, z: -0.72, push: true };
  play(near, 'door', target);
  const sp = INTERACT_SPECS.door;
  runTo(near, sp.act[1] - 0.02);
  const palm = palmOf('L');
  const want = new THREE.Vector3(target.x, target.y + 0.3, target.z).applyMatrix4(gameCam.matrixWorldInverse);
  const got = near.camera.worldToLocal(palm.clone());
  assert.ok(got.length() > want.length() - 0.1, `llega a la hoja (${got.length().toFixed(2)} de ${want.length().toFixed(2)} m)`);
  const far = fakeRig();
  play(far, 'door', { x: -0.3, y: 1.05, z: -2.5, push: true });
  runTo(far, sp.act[1] - 0.02);
  const fl = far.camera.worldToLocal(palmOf('L')).length();
  assert.ok(fl < 0.56, `fuera del alcance, el brazo sin estirar del todo (${fl.toFixed(2)} m)`);
});

test('recoger: la vista baja unos centímetros, salvo agachado', () => {
  const rig = fakeRig();
  play(rig, 'loot', { x: 0, y: 0.1, z: -0.9 });
  let max = 0;
  for (let i = 0; i < 60; i++) {
    frame(rig);
    max = Math.max(max, rig.interactDip);
  }
  assert.ok(Math.abs(max - LOOT_DIP_M) < 1e-3, `baja ${max}`);
  runTo(rig, 0.5);
  assert.equal(rig.interactDip, 0, 'vuelve');
  const low = fakeRig();
  play(low, 'loot', { x: 0, y: 0.1, z: -0.9 });
  for (let i = 0; i < 30; i++) frame(low, info({ crouching: true }));
  assert.equal(low.interactDip, 0, 'agachado no baja más');
});

test('soltar el arma: se va abajo y afuera sin manos del gesto; un cambio de arma lo acaba', () => {
  const rig = fakeRig();
  const d = play(rig, 'drop');
  assert.ok(d > 0);
  runTo(rig, 0.18);
  assert.ok(rig.interactFling > 0.8 && rig.interactLower > 0.8, 'fuera');
  assert.equal(rig._intSmp.present, 0, 'sin manos del gesto');
  rig.weaponChangedInteract(); // el servidor cambió de arma
  assert.equal(rig.interactBusy(), false);
  assert.equal(rig.interactFling, 0);
});

test('recoger un arma: el cambio de arma del servidor no corta el gesto; volver del dron antes del mando no lo enseña', () => {
  const rig = fakeRig();
  play(rig, 'loot', { x: 0, y: 0.1, z: -0.9 });
  runTo(rig, 0.3);
  rig.weaponChangedInteract();
  frame(rig);
  assert.ok(rig.interactHide, 'sigue');
  const dr = fakeRig();
  play(dr, 'drone_launch');
  runTo(dr, 0.2);
  assert.equal(dr.playInteract('drone_return'), 0);
  frame(dr);
  assert.equal(dr._intProp?.visible ?? false, false, 'el mando no aparece');
  runTo(dr, 0.25);
  assert.equal(dr.interactLower, 0, 'el arma vuelve');
});

test('curarse a mitad de un gesto: el arma no sube y vuelve a bajar (la curación sigue la bajada)', () => {
  const rig = fakeRig({ healLower: 0 });
  play(rig, 'gift', { x: 0, y: 0.3, z: -0.9 });
  runTo(rig, 0.4);
  for (let i = 0; i < 12; i++) {
    rig.healLower = Math.min(1, i / 11);
    frame(rig, info({ isHealing: true }));
    assert.ok(Math.max(rig.healLower, rig.interactLower) > 0.95, `el arma sigue abajo (${rig.interactLower.toFixed(2)})`);
  }
  assert.equal(rig.interactHide, false);
});

test('detonador del C4 en la mano: no hay gesto (el detonador no desaparece)', () => {
  const rig = fakeRig({ currentWeapon: 'throwable', _detShown: true });
  frame(rig);
  assert.equal(rig.playInteract('door'), 0);
});

test('lanzar el dron: espera con el mando en las manos mientras la vista no pase; sonidos en su momento', () => {
  const rig = fakeRig();
  const heard = [];
  rig.onInteractCue = (n) => heard.push(n);
  play(rig, 'drone_launch');
  rig.setInteractHold(true);
  runTo(rig, 1.5);
  assert.ok(rig.interactHide && rig._intProp.visible, 'sigue con el mando');
  assert.equal(rig._intSt.kind, 'drone_launch');
  rig.setInteractHold(false);
  runTo(rig, 1);
  assert.equal(rig.interactBusy(), false);
  // (la vista no pasó: el mando baja solo y suena al apagarlo)
  assert.deepEqual(heard, ['whoosh', 'ctrl_on', 'ctrl_off']);
});

test('precarga: el mando y el Atlas se crean ocultos antes de usarlos y el gesto usa esos mismos', () => {
  const rig = fakeRig();
  const [ctrl, atlas] = rig.prepareInteractProps();
  assert.ok(ctrl.parent === rig.camera && atlas.parent === rig.camera);
  assert.equal(ctrl.visible, false);
  assert.equal(atlas.visible, false);
  play(rig, 'drone_launch');
  runTo(rig, 0.3);
  assert.equal(rig._intAtlas, atlas);
  runTo(rig, 0.6);
  assert.equal(rig._intProp, ctrl);
  rig.resetInteract(true);
});

// ---------------------------------------------------------------- ronda 3

test('con la vista ya en el dron el gesto se aparca: sin vuelta sola ni sonidos al volar; al salir, un solo apagado', () => {
  const rig = fakeRig();
  const heard = [];
  rig.onInteractCue = (n) => heard.push(n);
  play(rig, 'drone_launch');
  rig.setInteractHold(true);
  runTo(rig, interactSwitchAt('drone_launch') + 0.1);
  rig.parkInteract(); // droneControl: la vista pasó al dron
  runTo(rig, 3);
  assert.deepEqual(heard, ['whoosh', 'ctrl_on'], 'nada mientras se vuela');
  assert.equal(rig.interactBusy(), false);
  rig.playInteract('drone_return');
  runTo(rig, 1);
  assert.deepEqual(heard, ['whoosh', 'ctrl_on', 'ctrl_off'], 'un solo apagado al salir');
});

test('soltar el arma: interactActive dice si el gesto sigue (disparar lo corta)', () => {
  const rig = fakeRig();
  play(rig, 'drop');
  runTo(rig, 0.05);
  assert.ok(rig.interactActive('drop'));
  assert.equal(rig.interactActive('door'), false);
  rig.interruptInteract();
  frame(rig);
  assert.equal(rig.interactActive('drop'), false, 'cortado: no se avisa al servidor');
});

test('al cortar, la vista que bajó y el arma que se iba vuelven en ~0.1 s, no de golpe', () => {
  const rig = fakeRig();
  play(rig, 'drop');
  runTo(rig, 0.15);
  const f0 = rig.interactFling;
  assert.ok(f0 > 0.5);
  rig.interruptInteract();
  frame(rig);
  assert.ok(rig.interactFling > 0 && rig.interactFling < f0, `vuelve poco a poco (${rig.interactFling.toFixed(2)})`);
  runTo(rig, 0.12);
  assert.equal(rig.interactFling, 0);
  const lr = fakeRig();
  play(lr, 'loot', { x: 0, y: 0.1, z: -0.9 });
  runTo(lr, 0.33);
  const d0 = lr.interactDip;
  assert.ok(d0 > 0.05);
  lr.interruptInteract();
  frame(lr);
  assert.ok(lr.interactDip > 0 && lr.interactDip < d0);
  runTo(lr, 0.12);
  assert.equal(lr.interactDip, 0);
});

test('puerta: el punto se calcula una vez por fotograma', () => {
  const rig = fakeRig();
  play(rig, 'door', { x: -0.2, y: 1.05, z: -0.8 });
  runTo(rig, 0.25);
  let n = 0;
  const aim = rig.interactAim;
  rig.interactAim = function (...a) {
    n++;
    return aim.apply(this, a);
  };
  frame(rig);
  assert.equal(n, 1);
});

test('Atlas de respaldo: si el modelo aún no cargó se queda el cuadricóptero (y se cambia al cargar)', () => {
  const rig = fakeRig();
  const [, atlas] = rig.prepareInteractProps();
  assert.ok(atlas.userData.ownGeometry, 'en Node no hay modelo: respaldo');
  assert.equal(rig.refreshAtlasMini(), false);
  assert.equal(rig._intAtlas, atlas);
  rig.resetInteract(true);
});
