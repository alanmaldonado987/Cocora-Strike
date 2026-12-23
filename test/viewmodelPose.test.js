// test/viewmodelPose.test.js
// Postura de cadera del arma en primera persona (client/js/player/viewmodelPose.js): abajo a la derecha, cañón casi
// horizontal girado hacia la mira y sin cruzar el centro de la pantalla.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FP_HIP_POSE, hipPose, hipRotation, packReloadPose } from '../client/js/player/viewmodelPose.js';
import { FIREARM_SLOTS } from '../shared/config.js';

// Armas ajustadas en primera persona (las emplazadas conservan la postura anterior: ver último test)
const SLOTS = [...FIREARM_SLOTS, 'lmg_m60', 'rocket_launcher', 'javelin'];
/** Cámara del arma (viewmodel.js): 60° de campo vertical; pantalla 16:9. */
const TAN_V = Math.tan((60 * Math.PI) / 360);
const ASPECT = 16 / 9;
const ndc = (p) => ({ x: p.x / -p.z / (TAN_V * ASPECT), y: p.y / -p.z / TAN_V });

/** Punto del eje del arma a `d` m del pivote (hacia la boca) en el espacio de la cámara, con la postura de cadera. */
function alongBarrel(pose, d) {
  const [rx, ry, rz] = pose.rot;
  return new THREE.Vector3(0, 0, -d).applyEuler(new THREE.Euler(rx, ry, rz)).add(new THREE.Vector3(...pose.pos));
}

test('cada arma de fuego tiene postura de cadera abajo a la derecha y delante de la cámara', () => {
  for (const slot of SLOTS) {
    const { pos } = hipPose(slot);
    assert.ok(pos[0] > 0.1, `${slot}: a la derecha`);
    assert.ok(pos[1] < -0.15, `${slot}: por debajo de la vista`);
    assert.ok(pos[2] < -0.15, `${slot}: delante de la cámara`);
  }
});

test('el cañón queda casi horizontal y girado hacia la mira (se ve el arma de lado, no de culata)', () => {
  for (const slot of SLOTS) {
    const [pitch, yaw] = hipPose(slot).rot;
    assert.ok(Math.abs(pitch) <= 0.05, `${slot}: cabeceo ${pitch}`);
    assert.ok(yaw >= 0.12 && yaw <= 0.3, `${slot}: guiñada ${yaw}`);
  }
});

test('a lo largo del cañón (hasta 1.2 m del pivote) el arma no cruza la mira: queda abajo y a la derecha', () => {
  for (const slot of SLOTS) {
    const pose = hipPose(slot);
    // Armas cortas: su largo desde el pivote (la recortada y la pistola rápida, algo más largas)
    const len = slot === 'sawed_off' ? 0.42 : slot === 'rapid_pistol' ? 0.3 : ['pistol', 'revolver', 'burst_pistol'].includes(slot) ? 0.25 : 1.2;
    for (let d = 0; d <= len; d += 0.05) {
      const s = ndc(alongBarrel(pose, d));
      assert.ok(s.y < -0.2, `${slot} a ${d.toFixed(2)} m: por debajo de la mira (y ${s.y.toFixed(3)})`);
      assert.ok(s.x > 0.02, `${slot} a ${d.toFixed(2)} m: a la derecha de la mira (x ${s.x.toFixed(3)})`);
    }
  }
});

test('pistola y revólver a medio brazo (las manos lejos del ojo) y con la misma postura', () => {
  assert.equal(hipPose('revolver'), hipPose('pistol'));
  assert.ok(hipPose('pistol').pos[2] <= -0.45);
});

test('armas emplazadas con la postura anterior; arma blanca y explosivo sin posición propia y con su giro', () => {
  for (const id of ['hmg_m2']) assert.equal(hipPose(id), FP_HIP_POSE.legacy, id);
  assert.deepEqual(FP_HIP_POSE.legacy, { pos: [0.15, -0.19, -0.34], rot: [0, -0.035, 0] });
  assert.equal(hipPose('un_arma_nueva'), FP_HIP_POSE.long);
  for (const id of ['fists', 'throwable']) {
    assert.equal(hipPose(id).pos, null, id);
    assert.deepEqual(hipPose(id).rot, [0, -0.035, 0], id);
  }
});

test('el giro de cadera es entero sin apuntar, a medias en la transición y nulo al apuntar (mira centrada)', () => {
  const out = [9, 9, 9];
  for (const id of [...SLOTS, 'hmg_m2', 'fists']) {
    const r = hipPose(id).rot;
    assert.deepEqual(hipRotation(id, 0, out), r, id);
    hipRotation(id, 0.5, out);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(out[i] - r[i] / 2) < 1e-12, id);
    assert.ok(hipRotation(id, 1, out).every((v) => v === 0), id);
    assert.ok(hipRotation(id, 1.3, out).every((v) => v === 0), `${id}: adsBlend fuera de rango`);
  }
  assert.equal(hipRotation('rifle', 0, out), out, 'escribe en el array dado');
});

test('packReloadPose: la postura de recarga del pack (AKM) entra con la mezcla y vuelve a cero al resetearla', () => {
  const ak = [-0.05, 0.06, -0.1, 0.15, 0.05, 0.05];
  const out = [9, 9, 9, 9, 9, 9];
  assert.deepEqual(packReloadPose(ak, 1, out), ak);
  assert.ok(Math.abs(packReloadPose(ak, 0.5, out)[1] - 0.03) < 1e-12);
  // Al cambiar de arma la mezcla vuelve a 0 (viewmodel.setWeapon): nada de la postura del arma anterior
  assert.deepEqual(packReloadPose(ak, 0, out), [0, 0, 0, 0, 0, 0]);
  // Packs sin postura de recarga: nada
  assert.deepEqual(packReloadPose(undefined, 1, out), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(packReloadPose(null, 0.7, out), [0, 0, 0, 0, 0, 0]);
});
