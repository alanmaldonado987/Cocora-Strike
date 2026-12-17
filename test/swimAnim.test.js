// test/swimAnim.test.js
// Animación de nadar: la brazada de primera persona (fpSwim.js) y el cuerpo en el agua y la trepada de tercera persona
// (tpSwim.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MOVE_MODE } from '../shared/config.js';
import { strokePoint, climbPoint } from '../client/js/player/fpSwim.js';
import { createTpSwim, SWIM_CRAWL_SINK, SWIM_CLIMB_TP_S } from '../client/js/player/tpSwim.js';
import { SOLDIER_NODES } from '../client/js/player/soldierClips.js';

test('brazada de primera persona: ciclo cerrado, izquierda reflejada y la mano delante al entrar', () => {
  const a = strokePoint('Right', 0, new THREE.Vector3());
  const b = strokePoint('Right', 1, new THREE.Vector3());
  assert.ok(a.distanceTo(b) < 1e-6, 'el ciclo vuelve al principio');
  const l = strokePoint('Left', 0.3, new THREE.Vector3());
  const r = strokePoint('Right', 0.3, new THREE.Vector3());
  assert.ok(Math.abs(l.x + r.x) < 1e-6 && Math.abs(l.y - r.y) < 1e-6 && Math.abs(l.z - r.z) < 1e-6);
  // Entra delante (−z) y a la altura de la vista; tirando, pasa por debajo
  assert.ok(a.z < -0.4 && a.y > -0.15);
  let minY = Infinity;
  for (let u = 0; u < 1; u += 0.02) minY = Math.min(minY, strokePoint('Right', u, new THREE.Vector3()).y);
  assert.ok(minY < -0.6, 'el tirón sale por abajo de la vista');
});

test('trepada de primera persona: las manos suben a la orilla y salen por abajo al final', () => {
  const up = climbPoint('Right', 0.22, new THREE.Vector3());
  const end = climbPoint('Right', 1, new THREE.Vector3());
  assert.ok(up.y > -0.15, 'apoyadas a la vista');
  assert.ok(end.y < up.y - 0.4, 'al final, fuera de la vista');
  assert.ok(climbPoint('Left', 0.5, new THREE.Vector3()).x < 0);
});

test('tercera persona: a crol se hunde a ras, flotando se mece y al salir del agua trepando hay trepada', () => {
  const swim = createTpSwim({ root: new THREE.Object3D(), bones: new Map() });
  let y = 0;
  for (let i = 0; i < 120; i++) y = swim.step(1 / 60, SOLDIER_NODES.swimFwd, MOVE_MODE.SWIM);
  assert.ok(y < -SWIM_CRAWL_SINK * 0.8 && y > -SWIM_CRAWL_SINK - 0.03);
  assert.equal(swim.climbing(), false);
  // Del agua a saltar el borde
  swim.step(1 / 60, SOLDIER_NODES.jump, MOVE_MODE.VAULT);
  assert.equal(swim.climbing(), true);
  for (let t = 0; t < SWIM_CLIMB_TP_S + 0.1; t += 1 / 60) swim.step(1 / 60, SOLDIER_NODES.jump, MOVE_MODE.VAULT);
  assert.equal(swim.climbing(), false, 'acaba sola');
  // Un salto de obstáculos en tierra no es trepada
  const land = createTpSwim({ root: new THREE.Object3D(), bones: new Map() });
  land.step(1 / 60, SOLDIER_NODES.loco, MOVE_MODE.RUN);
  land.step(1 / 60, SOLDIER_NODES.jump, MOVE_MODE.VAULT);
  assert.equal(land.climbing(), false);
  // Flotando quieto: sube y baja poco, sin hundirse
  const fl = createTpSwim({ root: new THREE.Object3D(), bones: new Map() });
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < 400; i++) {
    const v = fl.step(1 / 60, SOLDIER_NODES.swim, MOVE_MODE.SWIM_IDLE);
    if (i > 60) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  assert.ok(hi - lo > 0.03 && hi < 0.06 && lo > -0.06);
});
