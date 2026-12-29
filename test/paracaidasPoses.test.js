// test/paracaidasPoses.test.js
// Las posturas en el aire (client/js/player/airPose.js y soldierAvatar.js): caída libre, apertura, colgado, sombrilla y
// aterrizaje. Con el avatar de verdad se miran los huesos, no solo los números. Solo dibujo: no toca la simulación.
import { loadAvatars } from '../tools/lib/avatarNode.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { HITBOX_POSES, hitboxPoseOf } from '../shared/hitbox.js';
import { PLAYER_STATE } from '../shared/config.js';
import { AIR_LEGS, CHUTE_OPEN, createChuteOpening, sampleChuteOpening, landingWeight } from '../client/js/player/airPose.js';

test('apertura: primero el gesto con la tela recogida, después el tirón endereza el cuerpo y la infla', () => {
  const o = createChuteOpening();
  sampleChuteOpening(o, 0.25, true);
  assert.ok(o.reach > 0.9 && o.upright === 0 && o.canopy === 0 && !o.done, 'mano atrás, aún en caída');
  sampleChuteOpening(o, CHUTE_OPEN.pilotSec + CHUTE_OPEN.jerkSec / 2, true);
  assert.ok(o.upright > 0.4 && o.upright < 0.6 && o.canopy > 0.5 && o.reach === 0 && o.legKick > 0.4, 'el tirón');
  sampleChuteOpening(o, CHUTE_OPEN.pilotSec + CHUTE_OPEN.jerkSec + 0.01, true);
  assert.ok(o.done && o.upright === 1 && o.canopy === 1 && Math.abs(o.legKick) < 1e-9);
  // Sombrilla, globos y bicicleta: sin gesto de piloto
  sampleChuteOpening(o, 0.25, false);
  assert.ok(o.reach === 0 && o.upright > 0);
});

test('aterrizaje: lejos del suelo no cambia nada; cerca, piernas por delante y juntas', () => {
  assert.equal(landingWeight(40), 0);
  assert.equal(landingWeight(NaN), 0);
  assert.equal(landingWeight(1), 1);
  assert.ok(AIR_LEGS.land.thigh > AIR_LEGS.hang.thigh && AIR_LEGS.land.halfX < AIR_LEGS.hang.halfX);
});

test('en el personaje: arco en caída, sentado al planear, talones juntos con la sombrilla y bolso en la mano', async () => {
  const create = await loadAvatars();
  const scene = new THREE.Scene();
  const make = (chute) => {
    const a = create('p', 0, false, null, 'base', chute);
    scene.add(a.root);
    a.root.position.set(0, 100, 0);
    return a;
  };
  const air = { vy: -6, moveFwd: 0, moveSide: 0 };
  const run = (a, state, secs) => {
    for (let i = 0; i < secs * 30; i++) a.animate(0, state, 'assault_rifle', -0.1, 'fall', 1 / 30, false, false, false, 0, -1, air);
    a.root.updateMatrixWorld(true);
  };
  const at = (a, name) => a.root.getObjectByName(name).getWorldPosition(new THREE.Vector3());

  const tela = make('parachute_military');
  run(tela, 'skydiving', 2);
  assert.ok(at(tela, 'Hips').y < at(tela, 'Head').y - 0.15, 'la cadera abajo, la cabeza levantada');
  for (const s of ['Left', 'Right']) {
    assert.ok(at(tela, `${s}Foot`).y > at(tela, `${s}Leg`).y, 'pies hacia arriba');
    assert.ok(Math.abs(at(tela, `${s}Hand`).x) > 0.3, 'brazos abiertos');
  }
  run(tela, 'parachuting', 0.3);
  assert.ok(at(tela, 'RightHand').z < at(tela, 'LeftHand').z - 0.4, 'la derecha atrás, hacia la mochila; la izquierda por delante de la cabeza');
  assert.ok(Math.abs(at(tela, 'Head').y - at(tela, 'Hips').y) < 0.6, 'todavía tendido');
  run(tela, 'parachuting', 5);
  assert.ok(at(tela, 'Head').y - at(tela, 'Hips').y > 0.5, 'colgado, vertical');
  for (const s of ['Left', 'Right']) {
    assert.ok(at(tela, `${s}Leg`).z > at(tela, `${s}UpLeg`).z + 0.1, 'sentado: rodillas delante');
    assert.ok(at(tela, `${s}Hand`).y > at(tela, 'neck').y + 0.1, 'manos en los mandos, arriba');
  }

  const sombrilla = make('parachute_umbrella');
  run(sombrilla, 'skydiving', 1);
  run(sombrilla, 'parachuting', 5);
  const [l, r] = [at(sombrilla, 'LeftFoot'), at(sombrilla, 'RightFoot')];
  assert.ok(Math.abs(l.x - r.x) < 0.16, `talones juntos (${Math.abs(l.x - r.x).toFixed(2)} m)`);
  const toeL = at(sombrilla, 'LeftToeBase').sub(l);
  const toeR = at(sombrilla, 'RightToeBase').sub(r);
  assert.ok(toeL.x > 0.04 && toeR.x < -0.04, 'puntas abiertas hacia los lados');
  const bag = sombrilla.root.getObjectByName('funCarpetBag');
  assert.ok(bag?.visible, 'lleva el bolso');
  assert.ok(bag.position.distanceTo(sombrilla.root.worldToLocal(at(sombrilla, 'LeftHand'))) < 0.1, 'en la mano izquierda');
  run(sombrilla, 'ground', 1);
  assert.equal(bag.visible, false, 'en tierra ya no se ve');
});

/** Distancia (m) de un punto a la superficie de la cápsula más cercana de esa postura (negativa: dentro). */
function outside(pose, p) {
  let best = Infinity;
  for (const [, ax, ay, az, bx, by, bz, r] of HITBOX_POSES[pose]) {
    const d = [bx - ax, by - ay, bz - az];
    const q = [p.x - ax, p.y - ay, p.z - az];
    const t = Math.max(0, Math.min(1, (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
    best = Math.min(best, Math.hypot(q[0] - t * d[0], q[1] - t * d[1], q[2] - t * d[2]) - r);
  }
  return best;
}

test('zonas de impacto: cabeza, codos, manos, rodillas y pies dibujados quedan dentro, cayendo y colgado', async () => {
  const create = await loadAvatars();
  const bones = ['Head', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
  // Caída tendido, en picada (avanzando) y colgado de la tela y de la sombrilla (a una mano: solo cabeza y piernas)
  const cases = [
    ['dive', 'parachute_military', 'skydiving', 0, bones],
    ['diveHead', 'parachute_military', 'skydiving', 1, bones],
    ['chute', 'parachute_military', 'parachuting', 0, bones],
    ['chute', 'parachute_umbrella', 'parachuting', 0, ['Head', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot']]
  ];
  for (const [pose, chute, state, fwd, names] of cases) {
    const a = create('z', 0, false, null, 'base', chute);
    new THREE.Scene().add(a.root);
    for (let i = 0; i < 150; i++) a.animate(0, state, 'assault_rifle', -0.1, 'fall', 1 / 30, false, false, false, 0, -1, { vy: -6, moveFwd: fwd, moveSide: 0 });
    a.root.updateMatrixWorld(true);
    for (const n of names) {
      const d = outside(pose, a.root.getObjectByName(n).getWorldPosition(new THREE.Vector3()));
      assert.ok(d < 0.02, `${pose} ${chute}: ${n} queda ${(d * 100).toFixed(0)} cm fuera`);
    }
  }
});

test('zonas de impacto: tendido o en picada según cómo cae', () => {
  const fall = (vz, pitch) => hitboxPoseOf({ state: PLAYER_STATE.SKYDIVING, vx: 0, vz, yaw: 0, pitch });
  assert.equal(fall(8.9, 0), 'dive', 'el planeo sin teclas');
  assert.equal(fall(23, 0), 'diveHead', 'avanzando con W');
  assert.equal(fall(7, -1), 'diveHead', 'mirando muy abajo');
  assert.equal(fall(2, -1), 'dive', 'frenando');
  assert.equal(hitboxPoseOf({ state: PLAYER_STATE.SKYDIVING, vx: 23, vz: 0, yaw: Math.PI / 2 }), 'diveHead', 'con cualquier rumbo');
});
