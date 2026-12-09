// test/fpHeal.test.js
// Curarse en primera persona (client/js/player/fpHeal.js, tarea 20) con los brazos de verdad (arms.glb): el arma baja y
// luego salen las manos; el rollo, el estuche y el inyector van siempre en la mano (la mano llega a donde debe), la cara
// interna del antebrazo mira a la cámara, la venda crece y queda puesta al terminar, y al cancelar (o subir a un
// vehículo) no queda nada en pantalla y el arma vuelve a sacarse.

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
const { fpHealMethods } = await import('../client/js/player/fpHeal.js');
const { twistToForearm } = await import('../client/js/player/healProps.js');
const { HEAL_PHASES, HEAL_EXIT_S, BANDAGE_KEEP_S } = await import('../client/js/player/healTimeline.js');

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

/** Lo mínimo del viewmodel que usa fpHeal: su escena con la cámara en el origen, el resorte de sacar y el pack. */
function fakeRig() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 6);
  scene.add(camera);
  const pack = { equips: 0, equip() { this.equips++; } };
  return Object.assign(Object.create(fpHealMethods), {
    packArms: arms, arms: null, camera, scene, bobTime: 0, _dt: 1 / 60, equipBlend: 1, _equipS: { value: 1, vel: 0 },
    activePack: pack, _driveArmsShown: false, healLower: 0, healHide: false, armsStatus: () => 'ready'
  });
}

const DUR = 2;
/** Un fotograma del viewmodel: estado y, si toca, las manos. */
function frame(rig, info) {
  rig.stepHeal(1 / 60, info);
  if (rig.healHide) rig.solveHealView(info);
  else rig.hideHealProps();
}
const healing = (item, t, extra = {}) => ({ visible: true, alive: true, isHealing: true, healProgress: t / DUR, healItem: item, healDurationMs: DUR * 1000, moving: false, onGround: true, ...extra });
const idle = (extra = {}) => ({ visible: true, alive: true, isHealing: false, healProgress: 0, healItem: 'bandage', healDurationMs: DUR * 1000, ...extra });
const phase = (item, name) => HEAL_PHASES[item].find((p) => p.name === name);

test('venda: el arma baja primero, luego el rollo en los dedos da las vueltas y la venda crece', () => {
  const rig = fakeRig();
  frame(rig, healing('bandage', 0.05));
  assert.ok(rig.healLower > 0 && rig.healLower < 1 && !rig.healHide, 'el arma bajando, aún se ve');
  const wrap = phase('bandage', 'wrap');
  let last = 0;
  const camQ = new THREE.Quaternion();
  for (let i = 0; i <= 30; i++) {
    const t = (wrap.from + ((wrap.to - wrap.from) * i) / 30) * DUR;
    frame(rig, healing('bandage', t));
    const hp = rig._healProps;
    assert.ok(rig.healHide, 'manos de curarse');
    assert.ok(hp.roll.visible, 'rollo en la mano');
    // El rollo, en los dedos (donde lo pone la mano resuelta) y delante: nunca pegado a la cámara
    assert.ok(hp.roll.position.z < -0.25, `rollo lejos de los ojos (${hp.roll.position.z.toFixed(3)})`);
    // La mano llega: el rollo a menos de 3 cm de la venda (no flota lejos del antebrazo)
    const lead = new THREE.Vector3();
    hp.geo.userData.lead(rig._healSmp.wound, lead).applyQuaternion(hp.wrapGroup.quaternion).applyMatrix4(hp.fore.matrixWorld);
    rig.camera.worldToLocal(lead);
    assert.ok(lead.distanceTo(hp.roll.position) < 0.09, `rollo junto al antebrazo (${lead.distanceTo(hp.roll.position).toFixed(3)} m)`);
    assert.ok(hp.wrap.userData.amount >= last, 'la venda solo crece');
    last = hp.wrap.userData.amount;
    // Cara interna del antebrazo (la palma) hacia arriba y hacia la cámara
    const palm = arms.palmDir('Left', new THREE.Vector3()).applyQuaternion(rig.camera.getWorldQuaternion(camQ).invert());
    assert.ok(palm.y > 0.3, `palma izquierda hacia arriba (${palm.y.toFixed(2)})`);
  }
  assert.ok(last > 0.99, 'venda entera al acabar las vueltas');
});

test('venda: al terminar queda puesta (con esparadrapo) y el arma vuelve; al morir se quita', () => {
  const rig = fakeRig();
  for (let t = 0; t < DUR; t += 1 / 60) frame(rig, healing('bandage', t));
  frame(rig, idle()); // el servidor la dio por curada
  const hp = rig._healProps;
  assert.equal(rig.healHide, false);
  assert.equal(rig.healLower, 0);
  assert.equal(rig.equipBlend, 0, 'el arma se vuelve a sacar');
  assert.equal(rig.activePack.equips, 1, 'con el clip de sacar del pack');
  assert.equal(hp.roll.visible, false);
  assert.equal(hp.tail.visible, false);
  assert.equal(hp.wrap.userData.amount, 1, 'venda puesta');
  assert.equal(hp.tapeEnd.visible, true);
  assert.ok(Math.abs(hp.keepLeft - BANDAGE_KEEP_S) < 0.1);
  for (let i = 0; i < 30; i++) frame(rig, idle());
  assert.equal(hp.wrap.userData.amount, 1, 'sigue puesta con el arma en la mano');
  frame(rig, idle({ alive: false, visible: false }));
  assert.equal(hp.wrap.userData.amount, 0, 'al morir se quita');
  assert.equal(hp.tapeEnd.visible, false);
});

test('cancelar a mitad: los brazos bajan HEAL_EXIT_S y no queda nada (ni la venda a medias); el arma vuelve', () => {
  for (const item of ['bandage', 'medkit']) {
    const rig = fakeRig();
    for (let t = 0; t < 1.1; t += 1 / 60) frame(rig, healing(item, t));
    const hp = rig._healProps;
    assert.ok(item === 'medkit' ? hp.kit.visible : hp.roll.visible);
    frame(rig, idle());
    assert.ok(rig.healHide, 'salida corta: aún se ven bajando');
    const y0 = arms.root.position.y;
    for (let i = 0; i < Math.ceil(HEAL_EXIT_S * 60) - 2; i++) frame(rig, idle());
    assert.ok(arms.root.position.y < y0 - 0.1, 'bajan fuera de la vista');
    for (let i = 0; i < 4; i++) frame(rig, idle());
    assert.equal(rig.healHide, false);
    for (const k of ['roll', 'tail', 'kit', 'injector']) assert.equal(hp[k].visible, false, `${item}: ${k} oculto`);
    assert.equal(hp.wrap.userData.amount, 0, 'sin venda a medias');
    assert.equal(rig.equipBlend, 0);
    assert.equal(rig.activePack.equips, 1);
  }
});

test('subir a un vehículo a mitad: se corta en el acto, sin sacar el arma (las manos van a los mandos)', () => {
  const rig = fakeRig();
  for (let t = 0; t < 0.8; t += 1 / 60) frame(rig, healing('medkit', t));
  frame(rig, healing('medkit', 0.82, { driving: 'hummer' }));
  assert.equal(rig.healHide, false);
  assert.equal(rig._healProps.kit.visible, false);
  assert.equal(rig.activePack.equips, 0);
});

test('botiquín: el estuche en la palma, la tapa se abre, el inyector sale en la mano y se clava', () => {
  const rig = fakeRig();
  const ph = Object.fromEntries(HEAL_PHASES.medkit.map((p) => [p.name, p]));
  frame(rig, healing('medkit', ph.open.from * DUR));
  const hp = rig._healProps;
  assert.ok(hp.kit.visible);
  frame(rig, healing('medkit', ph.grab.from * DUR + 0.01));
  assert.ok(hp.kit.userData.parts.hinge.rotation.z > 1.5, 'tapa abierta');
  frame(rig, healing('medkit', (ph.inject.from + (ph.inject.to - ph.inject.from) * 0.6) * DUR));
  assert.ok(hp.injector.visible, 'inyector en la mano');
  assert.equal(hp.kit.userData.parts.slot.visible, false, 'ya no está en su goma');
  assert.ok(hp.injector.userData.parts.needle.visible, 'aguja fuera (émbolo apretado)');
  // La punta del inyector toca el antebrazo izquierdo (a menos de 4 cm de su eje + radio)
  const tip = new THREE.Vector3(0, 0.074, 0).applyQuaternion(hp.injector.quaternion).add(hp.injector.position);
  const e = rig.camera.worldToLocal(new THREE.Vector3().setFromMatrixPosition(hp.fore.matrixWorld));
  const w = rig.camera.worldToLocal(arms.leftHand.getWorldPosition(new THREE.Vector3()));
  const ax = w.clone().sub(e).normalize();
  const rel = tip.clone().sub(e);
  const dist = rel.addScaledVector(ax, -rel.dot(ax)).length();
  assert.ok(dist < 0.1, `punta junto al antebrazo (${dist.toFixed(3)} m del eje)`);
  frame(rig, healing('medkit', ph.close.to * DUR));
  assert.equal(hp.injector.visible, false, 'devuelto');
  assert.ok(Math.abs(hp.kit.userData.parts.hinge.rotation.z) < 0.05, 'tapa cerrada');
});

test('avisos de sonido: cada uno una vez y en orden mientras se cura', () => {
  const rig = fakeRig();
  const got = [];
  rig.onHealCue = (c, item) => got.push(`${item}:${c.event}`);
  for (let t = 0; t <= DUR; t += 1 / 60) frame(rig, healing('medkit', Math.min(t, DUR - 1e-3)));
  assert.deepEqual(got, ['holster', 'take', 'open', 'grab', 'inject', 'close', 'stow'].map((e) => `medkit:${e}`));
});

test('giro de la muñeca repartido en el antebrazo: continuo en toda la vuelta y la mano acaba donde debe', () => {
  const root = new THREE.Bone();
  const fore = new THREE.Bone();
  const hand = new THREE.Bone();
  hand.position.set(0, 1, 0);
  root.add(fore);
  fore.add(hand);
  root.updateMatrixWorld(true);
  const rest = hand.quaternion.clone();
  const axis = new THREE.Vector3(0, 1, 0);
  let prev = 0;
  const want = new THREE.Quaternion();
  const got = new THREE.Quaternion();
  for (let i = 0; i <= 72; i++) {
    const a = -Math.PI + (i / 72) * Math.PI * 2;
    fore.quaternion.identity();
    root.updateMatrixWorld(true);
    want.setFromAxisAngle(axis, a);
    const tw = twistToForearm(fore, rest, axis, want, 0.6);
    assert.ok(Math.abs(tw - prev) < 0.2, `sin saltos en ${a.toFixed(2)}: ${prev.toFixed(3)} -> ${tw.toFixed(3)}`);
    assert.ok(Math.abs(tw) <= 0.6 * Math.abs(a) + 1e-9, 'como mucho el 60 %');
    prev = tw;
    // Con la mano puesta en el mundo después, queda exactamente donde se quería
    fore.getWorldQuaternion(got).invert().multiply(want);
    hand.quaternion.copy(got);
    hand.updateMatrixWorld(true);
    assert.ok(hand.getWorldQuaternion(got).angleTo(want) < 1e-6);
  }
});

test('una venda nueva sustituye a la puesta (se ve enrollarse desde cero); el botiquín la deja', () => {
  const rig = fakeRig();
  for (let t = 0; t < DUR; t += 1 / 60) frame(rig, healing('bandage', t));
  frame(rig, idle());
  const hp = rig._healProps;
  assert.equal(hp.wrap.userData.amount, 1);
  for (let t = 0; t < 0.6; t += 1 / 60) frame(rig, healing('medkit', t));
  assert.equal(hp.wrap.userData.amount, 1, 'con el botiquín la venda sigue');
  frame(rig, idle());
  for (let i = 0; i < 20; i++) frame(rig, idle());
  const wrap = phase('bandage', 'wrap');
  for (let t = 0; t < (wrap.from + 0.05) * DUR; t += 1 / 60) frame(rig, healing('bandage', t));
  assert.ok(hp.wrap.userData.amount < 0.3, `empieza de cero (${hp.wrap.userData.amount})`);
});

test('botiquín legible: estuche, tapa, inyector y pinchazo a la vista; al abrir, sacar y cerrar el antebrazo derecho no tapa el estuche', () => {
  const rig = fakeRig();
  rig.camera.aspect = 16 / 9;
  rig.camera.updateProjectionMatrix();
  const ph = Object.fromEntries(HEAL_PHASES.medkit.map((p) => [p.name, p]));
  const ndc = (v) => v.clone().applyMatrix4(rig.camera.projectionMatrix);
  const inView = (v, m = 0.92) => { const p = ndc(v); return Math.abs(p.x) < m && Math.abs(p.y) < m; };
  let covered = 0;
  let n = 0;
  for (let t = ph.open.from * DUR; t < ph.close.to * DUR; t += 1 / 60) {
    frame(rig, healing('medkit', t));
    const hp = rig._healProps;
    const kit = ndc(hp.kit.position);
    assert.ok(inView(hp.kit.position, 0.8), `estuche a la vista en ${t.toFixed(2)} s (${kit.x.toFixed(2)}, ${kit.y.toFixed(2)})`);
    // El antebrazo derecho (codo → muñeca, en pantalla) no pasa por encima del estuche
    const wr = ndc(rig.camera.worldToLocal(arms.rightHand.getWorldPosition(new THREE.Vector3())));
    const el = ndc(rig.camera.worldToLocal(arms.bones.get('RightForeArm').getWorldPosition(new THREE.Vector3())));
    const seg = new THREE.Line3(new THREE.Vector3(el.x, el.y, 0), new THREE.Vector3(wr.x, wr.y, 0));
    const near = seg.closestPointToPoint(new THREE.Vector3(kit.x, kit.y, 0), true, new THREE.Vector3());
    if (rig._healSmp.phase === 'inject' && rig._healSmp.inject > 0.9) assert.ok(inView(hp.injector.position), `pinchazo a la vista en ${t.toFixed(2)} s`);
    // (al pincharse la mano va al antebrazo, bajo el estuche: ahí lo que cuenta es ver el pinchazo)
    if (rig._healSmp.phase === 'inject') continue;
    n++;
    if (Math.hypot(near.x - kit.x, (near.y - kit.y) * 9 / 16) < 0.12) covered++;
  }
  assert.ok(covered / n < 0.15, `la derecha cruza por delante del estuche en ${covered} de ${n} fotogramas`);
});

test('venda puesta en el brazo propio de cada pack de arma: se encuentra el antebrazo y la tira lo rodea', async () => {
  const { buildRigBandage } = await import('../client/js/player/fpHeal.js');
  const files = fs.readdirSync(FP_DIR).filter((f) => f.endsWith('.glb') && f !== 'arms.glb');
  const sinBrazo = [];
  for (const f of files) {
    const buf = fs.readFileSync(new URL(f, FP_DIR));
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
    const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    const camera = new THREE.PerspectiveCamera();
    const root = new THREE.Group();
    root.add(gltf.scene);
    camera.add(root);
    camera.updateMatrixWorld(true);
    const w = buildRigBandage(root, camera);
    if (!w) {
      sinBrazo.push(f);
      continue;
    }
    setWrapAmountFor(w);
    assert.ok(w.wrap.visible && w.tapeEnd.visible, f);
    // El centro de la tira, cerca de la recta del antebrazo (a menos de un tercio de su largo)
    root.updateMatrixWorld(true);
    const lead = w.wrap.geometry.userData.lead(0.5, new THREE.Vector3()).applyMatrix4(w.wrap.matrixWorld);
    let elbow = null;
    root.traverse((o) => { if (!elbow && o.isBone && /^(L_elbow|LeftForeArm|L_Forearm)/.test(o.name)) elbow = o; });
    const hand = elbow.children.find((c) => c.isBone && /^(L_wrist|LeftHand|L_Hand)/.test(c.name));
    const e = elbow.getWorldPosition(new THREE.Vector3());
    const h = hand.getWorldPosition(new THREE.Vector3());
    const len = e.distanceTo(h);
    const d = new THREE.Line3(e, h).closestPointToPoint(lead, true, new THREE.Vector3()).distanceTo(lead);
    assert.ok(d < len / 3, `${f}: venda a ${(d / len).toFixed(2)} del antebrazo`);
  }
  assert.deepEqual(sinBrazo, [], 'packs sin antebrazo usable');
});

function setWrapAmountFor(w) {
  w.wrap.userData.amount = 1;
  w.wrap.visible = true;
  w.tapeEnd.visible = true;
}

test('sin brazos del pack (arms.glb no cargó): al menos se ve el objeto, y al terminar desaparece', () => {
  const rig = fakeRig();
  rig.packArms = null;
  rig.armsStatus = () => 'failed';
  for (let t = 0; t < 1; t += 1 / 60) frame(rig, healing('medkit', t));
  const g = rig.camera.getObjectByName('heal_fallback');
  assert.ok(g?.visible && g.userData.kit.visible, 'el estuche a la vista');
  for (let t = 1; t < DUR; t += 1 / 60) frame(rig, healing('medkit', t));
  frame(rig, idle());
  assert.equal(g.visible, false);
});

test('curada según el servidor antes de guardar (reloj atrasado): los brazos bajan sin prisa y la venda queda puesta', () => {
  const rig = fakeRig();
  for (let t = 0; t < 1.5; t += 1 / 60) frame(rig, healing('bandage', t));
  frame(rig, idle({ healDone: true }));
  // No desaparecen de golpe: siguen a la vista y bajan durante unos 200-300 ms
  assert.equal(rig.healHide, true, 'los brazos siguen a la vista');
  assert.equal(rig.activePack.equips, 0, 'el arma aún no');
  const y0 = rig.packArms.root.position.y;
  let frames = 1;
  let prevY = y0;
  let maxStep = 0;
  while (rig.healHide && frames < 60) {
    frame(rig, idle());
    frames++;
    if (rig.healHide) {
      const y = rig.packArms.root.position.y;
      assert.ok(y <= prevY + 1e-9, 'solo bajan');
      maxStep = Math.max(maxStep, prevY - y);
      prevY = y;
    }
  }
  const ms = (frames * 1000) / 60;
  assert.ok(ms >= 200 && ms <= 320, `bajan en ${ms.toFixed(0)} ms`);
  assert.ok(y0 - prevY > 0.2, `bajan de verdad (${(y0 - prevY).toFixed(2)} m)`);
  assert.ok(maxStep < 0.05, `sin saltos (${maxStep.toFixed(3)} m por fotograma)`);
  assert.equal(rig.activePack.equips, 1, 'luego se saca el arma');
  assert.equal(rig._healProps.wrap.userData.amount, 1);
  assert.ok(rig._healProps.keepLeft > 0);
  assert.equal(rig._healProps.roll.visible, false);
});

test('curada al final (ya guardando): el arma sale en el acto, como siempre', () => {
  const rig = fakeRig();
  const stow = phase('bandage', 'stow');
  for (let t = 0; t < (stow.from + 0.05) * DUR; t += 1 / 60) frame(rig, healing('bandage', t));
  frame(rig, idle({ healDone: true }));
  assert.equal(rig.healHide, false);
  assert.equal(rig.activePack.equips, 1);
  assert.equal(rig._healProps.wrap.userData.amount, 1);
});

test('venda de los packs: sin pose no se vuelve a medir cada fotograma, y al descargar el rig se libera', async () => {
  const f = fs.readdirSync(FP_DIR).filter((n) => n.endsWith('.glb') && n !== 'arms.glb').sort()[0];
  const buf = fs.readFileSync(new URL(f, FP_DIR));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  const vm = fakeRig();
  const root = new THREE.Group();
  root.add(gltf.scene);
  vm.camera.add(root);
  const rig = { root };
  const realNow = performance.now;
  let now = 1000;
  performance.now = () => now;
  try {
    // Sin pose (matrices nulas): no hay venda y no se reintenta hasta pasado un rato
    root.scale.setScalar(0);
    assert.equal(vm.packBandageFor(rig), null);
    root.scale.setScalar(1);
    now += 16;
    assert.equal(vm.packBandageFor(rig), null, 'el fotograma siguiente no se vuelve a medir');
    now += 600;
    const w = vm.packBandageFor(rig);
    assert.ok(w, 'pasado el rato, ya con pose, se mide');
    assert.equal(vm.packBandageFor(rig), w, 'y se reutiliza');
    assert.ok(vm._packWraps.includes(w));
    // Al descargar el rig: la geometría y los dos materiales clonados se liberan y la entrada desaparece
    const freed = [];
    for (const x of [w.wrap.geometry, w.wrap.material, w.tapeEnd.material]) x.addEventListener('dispose', () => freed.push(x));
    vm.releasePackBandage(rig);
    assert.equal(freed.length, 3);
    assert.equal(w.group.parent, null);
    assert.equal(vm._packWraps.includes(w), false);
    vm.syncPackBandage(); // sin errores con la lista ya sin ella
  } finally {
    performance.now = realNow;
  }
});

test('brazos del pack recargados: fuera los objetos de los anteriores (y el respaldo, ya con brazos)', async () => {
  const rig = fakeRig();
  // Primero sin brazos (respaldo), luego llegan
  rig.packArms = null;
  rig.armsStatus = () => 'failed';
  for (let t = 0; t < 0.6; t += 1 / 60) frame(rig, healing('bandage', t));
  assert.ok(rig.camera.getObjectByName('heal_fallback'), 'respaldo a la vista');
  rig.packArms = arms;
  rig.armsStatus = () => 'ready';
  for (let t = 0.6; t < DUR; t += 1 / 60) frame(rig, healing('bandage', t));
  assert.equal(rig.camera.getObjectByName('heal_fallback'), undefined, 'el respaldo se quita');
  assert.equal(rig._healFallback, null);
  frame(rig, idle({ healDone: true }));
  const old = rig._healProps;
  let freed = 0;
  old.geo.addEventListener('dispose', () => freed++);
  // Otros brazos: en la siguiente curación se reconstruye todo sobre ellos
  rig.packArms = await loadArms();
  for (let t = 0; t < 1; t += 1 / 60) frame(rig, healing('medkit', t));
  assert.notEqual(rig._healProps, old);
  const count = (name) => rig.camera.children.filter((o) => o.name === name).length;
  for (const n of ['heal_roll', 'heal_tail', 'heal_medkit', 'heal_injector']) assert.equal(count(n), 1, `un solo ${n} en la cámara`);
  assert.equal(old.wrapGroup.parent, null, 'la venda de los brazos de antes, fuera');
  assert.equal(freed, 1, 'su geometría liberada');
  assert.equal(rig._healProps.wrap.userData.amount, 1, 'la venda puesta sigue en los nuevos');
  rig.packArms = arms;
});
