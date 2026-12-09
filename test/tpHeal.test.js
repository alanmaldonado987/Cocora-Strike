// test/tpHeal.test.js
// Curarse en tercera persona (client/js/player/tpHeal.js, tarea 20) sobre un esqueleto de prueba con los huesos del
// soldado: el arma se guarda pasada la fase de guardarla, las manos van con IK (la derecha da las vueltas junto al
// antebrazo izquierdo), la venda queda puesta solo si se terminó y la muerte la quita; cancelar no deja nada.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTpHeal } from '../client/js/player/tpHeal.js';
import { measureFistGrip } from '../client/js/player/handGrip.js';
import { HEAL_PHASES, HEAL_EXIT_S } from '../client/js/player/healTimeline.js';

/** Soldado de prueba (m, mira a +Z): hombros, brazos colgando, manos con su primer hueso de dedos y pulgar. */
function makeSoldier() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const bones = new Map();
  const bone = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    (parent || body).add(b);
    bones.set(name, b);
    return b;
  };
  const spine = bone('Spine02', null, 0, 1.4, 0);
  for (const [side, s] of [['Left', 1], ['Right', -1]]) {
    const arm = bone(`${side}Arm`, spine, 0.19 * s, 0, 0);
    const fore = bone(`${side}ForeArm`, arm, 0, -0.28, 0);
    const hand = bone(`${side}Hand`, fore, 0, -0.26, 0);
    bone(`${side}HandFingers1`, hand, 0, -0.08, 0.01).quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    bone(`${side}HandThumb1`, hand, 0.03 * s, -0.04, 0.03);
  }
  // Antebrazo izquierdo con piel: un cilindro de 4 cm de radio a lo largo del hueso
  const pos = [];
  const si = [];
  const sw = [];
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j < 16; j++) {
      const a = (j / 16) * Math.PI * 2;
      pos.push(0.19 + 0.04 * Math.cos(a), 1.4 - 0.28 - (i / 10) * 0.26, 0.04 * Math.sin(a));
      si.push(2, 0, 0, 0);
      sw.push(1, 0, 0, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  const skin = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
  body.add(skin);
  root.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton([bones.get('Spine02'), bones.get('LeftArm'), bones.get('LeftForeArm'), bones.get('LeftHand')]));
  const fistR = measureFistGrip(bones.get('RightHand'), bones, 'Right');
  const fistL = measureFistGrip(bones.get('LeftHand'), bones, 'Left');
  return { root, body, bones, fistR, fistL };
}

const DUR = 2;
/** Desde que empieza a guardar (sin el apretón del esparadrapo, rápido a propósito). */
const STOW_FROM = Math.max(...Object.values(HEAL_PHASES).map((ph) => ph.find((p) => p.name === 'stow').from)) + 0.02;
const grips = { right: 'relaxed', left: 'relaxed' };
const run = (heal, sec, healing) => {
  let out = null;
  for (let i = 0; i < Math.round(sec * 60); i++) {
    heal.step(1 / 60, healing, false, DUR);
    out = heal.apply(false, grips);
  }
  return out;
};

test('tercera persona, venda: guarda el arma, la derecha da las vueltas junto al antebrazo y la venda queda puesta', () => {
  const s = makeSoldier();
  const heal = createTpHeal(s);
  heal.setItem('bandage');
  assert.equal(heal.busy(), false);
  run(heal, 0.05, true);
  assert.equal(heal.hidesWeapon(), false, 'aún con el arma (guardándola)');
  run(heal, 0.2, true);
  assert.equal(heal.hidesWeapon(), true);
  assert.equal(heal.busy(), true);
  // En las vueltas: el rollo cerca de la venda del antebrazo izquierdo
  const wrap = HEAL_PHASES.bandage.find((p) => p.name === 'wrap');
  const g = run(heal, (wrap.from + 0.25) * DUR - 0.25, true);
  assert.equal(g.right, 'cup');
  const roll = s.root.getObjectByName('heal_roll');
  assert.ok(roll.visible);
  const r = roll.getWorldPosition(new THREE.Vector3());
  const e = s.bones.get('LeftForeArm').getWorldPosition(new THREE.Vector3());
  const w = s.bones.get('LeftHand').getWorldPosition(new THREE.Vector3());
  const ax = w.clone().sub(e).normalize();
  const rel = r.clone().sub(e);
  const d = rel.addScaledVector(ax, -rel.dot(ax)).length();
  assert.ok(d < 0.12, `rollo junto al antebrazo (${d.toFixed(3)} m del eje)`);
  // Izquierda delante del pecho (no colgando)
  assert.ok(w.z > 0.15, `antebrazo izquierdo delante (${w.z.toFixed(2)})`);
  run(heal, DUR, true); // hasta el final
  run(heal, 0.25, false); // la salida (también al terminar: las manos vuelven suaves)
  assert.equal(heal.busy(), false);
  assert.equal(heal.hidesWeapon(), false);
  assert.equal(heal.apply(false, grips), null, 'sin curarse no toca los brazos');
  const wm = s.root.getObjectByName('heal_wrap');
  assert.equal(wm.userData.amount, 1, 'venda puesta');
  assert.equal(roll.visible, false);
  heal.step(1 / 60, false, true, DUR);
  assert.equal(wm.userData.amount, 0, 'muerto: sin venda');
});

test('tercera persona, cancelar: salida corta, sin objetos ni venda a medias; botiquín con estuche e inyector', () => {
  const s = makeSoldier();
  const heal = createTpHeal(s);
  heal.setItem('medkit');
  const ph = HEAL_PHASES.medkit.find((p) => p.name === 'inject');
  run(heal, (ph.from + 0.1) * DUR, true);
  assert.ok(s.root.getObjectByName('heal_medkit').visible);
  assert.ok(s.root.getObjectByName('heal_injector').visible);
  run(heal, 1 / 60, false);
  assert.equal(heal.hidesWeapon(), true, 'bajando las manos');
  run(heal, HEAL_EXIT_S + 0.05, false);
  assert.equal(heal.busy(), false);
  for (const n of ['heal_medkit', 'heal_injector', 'heal_roll', 'heal_tail']) assert.equal(s.root.getObjectByName(n).visible, false, n);
  assert.equal(s.root.getObjectByName('heal_wrap').userData.amount, 0);
});

test('tercera persona, cancelar la venda a medias: al acabar la salida no queda venda', () => {
  const s = makeSoldier();
  const heal = createTpHeal(s);
  heal.setItem('bandage');
  run(heal, 1.1, true);
  const wm = s.root.getObjectByName('heal_wrap');
  assert.ok(wm.userData.amount > 0.2 && wm.userData.amount < 1, 'a medias');
  run(heal, HEAL_EXIT_S + 0.05, false);
  assert.equal(heal.busy(), false);
  assert.equal(wm.userData.amount, 0, 'sin venda a medias');
  assert.equal(s.root.getObjectByName('heal_tape_end').visible, false);
});

/** Como el mezclador del avatar: cada fotograma parte de la pose del clip (aquí, la de reposo). */
function runFromRest(s, heal, sec, healing, onFrame) {
  const rest = [...s.bones.values()].map((b) => [b, b.quaternion.clone(), b.position.clone()]);
  for (let i = 0; i < Math.round(sec * 60); i++) {
    for (const [b, q, p] of rest) {
      b.quaternion.copy(q);
      b.position.copy(p);
    }
    s.root.updateMatrixWorld(true);
    heal.step(1 / 60, healing, false, DUR);
    heal.apply(false, grips);
    s.root.updateMatrixWorld(true);
    onFrame?.();
  }
}

test('tercera persona: al terminar, las manos vuelven a la pose del clip sin saltos y la izquierda nunca entra en el cuerpo', () => {
  for (const item of ['bandage', 'medkit']) {
    const s = makeSoldier();
    const heal = createTpHeal(s);
    heal.setItem(item);
    const prevL = new THREE.Vector3();
    const prevR = new THREE.Vector3();
    const l = new THREE.Vector3();
    const r = new THREE.Vector3();
    let first = true;
    let maxJump = 0;
    let frameN = 0;
    let endJump = 0;
    let lastJump = 0;
    let inside = 0;
    const check = () => {
      s.bones.get('LeftHand').getWorldPosition(l);
      s.bones.get('RightHand').getWorldPosition(r);
      frameN++;
      const jump = first ? 0 : Math.max(l.distanceTo(prevL), r.distanceTo(prevR));
      maxJump = Math.max(maxJump, jump);
      // Al acabar (guardar, terminar, volver a la pose del clip): sin tirones (la velocidad no cambia de golpe)
      if (frameN > STOW_FROM * DUR * 60) endJump = Math.max(endJump, Math.abs(jump - lastJump));
      lastJump = jump;
      first = false;
      prevL.copy(l);
      prevR.copy(r);
      // Tronco de prueba: entre caderas (y 0.9) y hombros (1.4), 17 cm a cada lado, hasta 12 cm por delante
      if (Math.abs(l.x) < 0.17 && l.z < 0.12 && l.z > -0.15 && l.y > 0.9 && l.y < 1.4) inside++;
    };
    runFromRest(s, heal, DUR, true, check);
    runFromRest(s, heal, 0.5, false, check);
    assert.ok(maxJump < 0.08, `${item}: salto máximo de una mano por fotograma ${maxJump.toFixed(3)} m`);
    assert.ok(endJump < 0.025, `${item}: al terminar, tirón de ${endJump.toFixed(3)} m por fotograma`);
    assert.equal(inside, 0, `${item}: la mano izquierda dentro del cuerpo en ${inside} fotogramas`);
    if (item === 'bandage') assert.equal(s.root.getObjectByName('heal_wrap').userData.amount, 1, 'la venda sigue puesta');
  }
});

test('cuerpo sin dedos: sin IK, pero el arma se guarda y el objeto se ve en la mano izquierda', () => {
  const s = makeSoldier();
  const heal = createTpHeal({ ...s, fistR: null, fistL: null });
  heal.setItem('medkit');
  run(heal, 0.6, true);
  assert.equal(heal.hidesWeapon(), true);
  const g = s.root.getObjectByName('heal_simple');
  assert.ok(g?.visible && g.userData.kit.visible, 'el estuche en la mano');
  run(heal, DUR, true);
  run(heal, 0.3, false);
  assert.equal(g.visible, false);
});

test('cuerpo sin dedos, reanimando: el estuche sigue en la mano aunque apply corra cada fotograma', () => {
  const s = makeSoldier();
  const heal = createTpHeal({ ...s, fistR: null, fistL: null });
  heal.setRevive(true);
  run(heal, 0.5, false); // como el avatar: step y apply en cada fotograma, sin curarse
  const g = s.root.getObjectByName('heal_simple');
  assert.ok(g?.visible && g.userData.kit.visible, 'el estuche en la mano mientras reanima');
  heal.setRevive(false);
  run(heal, 1 / 60, false);
  assert.equal(g.visible, false, 'al dejar de reanimar se guarda');
});

test('tercera persona: manda el aviso del servidor al cortarse (curó con el reloj atrasado; cortada al 97 % sin gastar)', () => {
  // Curó aunque el reloj del avatar empezó tarde (lo vio curándose 1.5 s de 2): la venda queda puesta
  const a = makeSoldier();
  const ha = createTpHeal(a);
  ha.setItem('bandage');
  run(ha, 1.5, true);
  ha.setServerDone(true);
  run(ha, HEAL_EXIT_S + 0.05, false);
  assert.equal(ha.busy(), false);
  assert.equal(a.root.getObjectByName('heal_wrap').userData.amount, 1, 'curó: venda puesta');
  assert.equal(a.root.getObjectByName('heal_tape_end').visible, true);
  // Cortada al 97 % sin gastar el objeto: cancelación, sin venda
  const b = makeSoldier();
  const hb = createTpHeal(b);
  hb.setItem('bandage');
  run(hb, 0.97 * DUR, true);
  hb.setServerDone(false);
  run(hb, HEAL_EXIT_S + 0.05, false);
  assert.equal(b.root.getObjectByName('heal_wrap').userData.amount, 0, 'cancelada: sin venda');
  // Un aviso viejo no cuenta para la siguiente curación (se descarta sin curarse)
  hb.setServerDone(true);
  run(hb, 1 / 60, false);
  run(hb, 0.94 * DUR, true);
  run(hb, HEAL_EXIT_S + 0.05, false);
  assert.equal(b.root.getObjectByName('heal_wrap').userData.amount, 0, 'cancelada al 94 % sin aviso: sin venda');
});

/**
 * Tronco de prueba: entre caderas (y 0.9) y hombros (1.4), hasta 12 cm por delante; 17 cm a cada lado en el pecho y 15 en
 * la cintura y la cadera (por debajo de y 1.15, donde está el bolsillo).
 */
const inTorso = (v) => Math.abs(v.x) < (v.y > 1.15 ? 0.17 : 0.15) && v.z < 0.12 && v.z > -0.15 && v.y > 0.9 && v.y < 1.4;

test('tercera persona, con dedos: el arma se guarda al llegar la mano a la cadera y reaparece ahí antes de subir', () => {
  for (const item of ['bandage', 'medkit']) {
    for (const armed of [false, true]) {
      const s = makeSoldier();
      if (armed) {
        // Pose del clip con el arma por delante del pecho (la mano derecha delante, algo hacia el centro)
        s.bones.get('RightArm').quaternion.setFromEuler(new THREE.Euler(-1.0, 0, 0.35));
        s.bones.get('RightForeArm').quaternion.setFromEuler(new THREE.Euler(-0.5, 0, 0.45));
      }
      const heal = createTpHeal(s);
      heal.setItem(item);
      const tag = `${item}${armed ? ' (con el arma por delante)' : ''}`;
      const r = new THREE.Vector3();
      const hideAt = new THREE.Vector3();
      const showAt = new THREE.Vector3();
      let hidden = false;
      let switches = 0;
      let inside = 0;
      let wAtShow = -1;
      let lifting = 0;
      let prevW = 1;
      const check = () => {
        s.bones.get('RightHand').getWorldPosition(r);
        const R = heal.right();
        // (de camino a la cadera o de vuelta, y subiendo con el arma; lo que hace en medio lo mira la prueba de arriba)
        if ((R.pk > 0.02 || R.gun) && inTorso(r)) inside++;
        const h = heal.hidesWeapon();
        if (h !== hidden) {
          switches++;
          if (h) {
            hideAt.copy(r);
            assert.ok(R.pk >= 0.999 && R.w >= 0.99, `${tag}: se guarda con la mano en la cadera (pk ${R.pk.toFixed(2)}, w ${R.w.toFixed(2)})`);
          } else if (heal.busy()) {
            showAt.copy(r);
            wAtShow = R.w;
            assert.ok(R.pk >= 0.999, `${tag}: reaparece con la mano en la cadera (pk ${R.pk.toFixed(2)})`);
          }
          hidden = h;
        }
        if (wAtShow >= 0 && heal.busy() && R.w < prevW - 1e-6) lifting++;
        prevW = R.w;
      };
      runFromRest(s, heal, DUR, true, check);
      runFromRest(s, heal, 0.5, false, check);
      assert.equal(switches, 2, `${tag}: se guarda y se saca una vez (sin parpadeos)`);
      assert.ok(wAtShow > 0.9, `${tag}: reaparece antes de que la mano suba (peso ${wAtShow.toFixed(2)})`);
      assert.ok(lifting > 3, `${tag}: luego sube con el arma`);
      assert.ok(hideAt.distanceTo(showAt) < 0.05, `${tag}: se guarda y se saca en el mismo sitio (${hideAt.distanceTo(showAt).toFixed(3)} m)`);
      assert.equal(inside, 0, `${tag}: la mano derecha dentro del cuerpo en ${inside} fotogramas`);
    }
  }
});

test('tercera persona, cancelar con el arma guardada: en la salida la mano vuelve a la cadera, saca el arma y sube', () => {
  const s = makeSoldier();
  const heal = createTpHeal(s);
  heal.setItem('bandage');
  run(heal, 1.0, true); // dando vueltas
  assert.equal(heal.hidesWeapon(), true);
  run(heal, (HEAL_EXIT_S * 0.4), false);
  assert.equal(heal.hidesWeapon(), true, 'aún bajando a la cadera');
  run(heal, (HEAL_EXIT_S * 0.2), false);
  assert.equal(heal.hidesWeapon(), false, 'en la cadera: el arma en la mano');
  assert.ok(heal.busy() && heal.right().w > 0.5, 'y todavía sube con ella');
  assert.equal(s.root.getObjectByName('heal_roll').visible, false, 'el rollo ya guardado');
});
