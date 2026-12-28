// La mano izquierda va a lo que se toca de verdad con la tecla E en tercera persona (client/js/player/tpInteract.js): la
// manija de la puerta, la tapa de la caja o el objeto. El tronco se inclina lo que le falte al brazo; lo que queda
// detrás o lejos no cuenta y la mano va a su punto de siempre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';

const { TP_INTERACT, TP_INTERACT_REACH_M, tpInteractTargetUsable, tpInteractLean } = await import('../client/js/player/tpInteract.js');
const { PLAYER_STATE, MOVE_MODE } = await import('../shared/config.js');
const create = await loadAvatars({ weapons: true });

test('lo que se toca cuenta si está delante y al alcance', () => {
  const shoulder = { x: 0, z: 0 };
  const fwd = { x: 0, z: 1 };
  assert.equal(tpInteractTargetUsable({ x: 0.2, z: 0.8 }, shoulder, fwd), true);
  // De lado, a 80° del frente: no
  assert.equal(tpInteractTargetUsable({ x: 1, z: 0.1 }, shoulder, fwd), false);
  // Detrás: no; pegado a los pies, sí (el objeto bajo el cuerpo)
  assert.equal(tpInteractTargetUsable({ x: 0, z: -0.8 }, shoulder, fwd), false);
  assert.equal(tpInteractTargetUsable({ x: 0, z: -0.2 }, shoulder, fwd), true);
  // Lejos (el aviso llegó con el jugador ya en otra parte): no
  assert.equal(tpInteractTargetUsable({ x: 0, z: TP_INTERACT_REACH_M + 0.1 }, shoulder, fwd), false);
  assert.equal(tpInteractTargetUsable({ x: NaN, z: 1 }, shoulder, fwd), false);
});

test('el tronco se inclina solo lo que le falta al brazo, con tope', () => {
  assert.equal(tpInteractLean(0.4, 0.46, 0.35), 0);
  const some = tpInteractLean(0.55, 0.46, 0.35);
  assert.ok(some > 0.1 && some < 0.35, `${some}`);
  assert.equal(tpInteractLean(1.5, 0.46, 0.35), 0.35);
  for (const g of Object.values(TP_INTERACT)) assert.ok(g.lean > 0 && g.lean <= 0.6);
});

/** Lo más cerca (m) que pasa la mano izquierda del punto durante el gesto, y cuánto se mueve la cabeza. */
function reach(kind, point, withTarget) {
  const a = create('T', 0, false, null, 'base');
  const bones = {};
  a.root.traverse((o) => {
    if (o.isBone && (o.name === 'LeftHand' || o.name === 'Head')) bones[o.name] ??= o;
  });
  const p = new THREE.Vector3();
  const step = (i) => {
    a.animate(i * 0.01, PLAYER_STATE.GROUND, 'assault_rifle', 0, MOVE_MODE.IDLE, 1 / 60, false, false, false, 0, -1, null);
    a.root.updateMatrixWorld(true);
  };
  for (let i = 0; i < 40; i++) step(i);
  const head0 = bones.Head.getWorldPosition(p).clone();
  a.playInteract(kind, withTarget ? point : null);
  let min = Infinity;
  let head = 0;
  for (let i = 0; i < 60; i++) {
    step(40 + i);
    bones.LeftHand.getWorldPosition(p);
    min = Math.min(min, Math.hypot(p.x - point.x, p.y - point.y, p.z - point.z));
    head = Math.max(head, bones.Head.getWorldPosition(p).distanceTo(head0));
  }
  a.dispose?.();
  return { min, head };
}

test('abriendo una puerta de cerca, la mano llega a la manija', () => {
  const handle = { x: 0.2, y: 1.05, z: 0.55 };
  const before = reach('door', handle, false);
  const after = reach('door', handle, true);
  assert.ok(after.min < 0.08, `con la manija: a ${after.min.toFixed(2)} m`);
  assert.ok(before.min > after.min + 0.1, `sin ella: a ${before.min.toFixed(2)} m`);
});

test('más lejos no llega, pero se acerca; y lo que queda detrás no cambia nada', () => {
  const far = { x: 0.2, y: 1.05, z: 0.8 };
  assert.ok(reach('door', far, false).min - reach('door', far, true).min > 0.1);
  // La tapa de una caja a 60 cm: el tronco se inclina hacia ella
  const lid = { x: 0.1, y: 0.45, z: 0.6 };
  const lidBefore = reach('crate', lid, false);
  const lidAfter = reach('crate', lid, true);
  assert.ok(lidBefore.min - lidAfter.min > 0.15, `caja: de ${lidBefore.min.toFixed(2)} a ${lidAfter.min.toFixed(2)} m`);
  assert.ok(lidAfter.head > lidBefore.head + 0.1, 'el tronco se inclina');
  const behind = { x: 0, y: 0.08, z: -0.8 };
  assert.ok(Math.abs(reach('loot', behind, true).min - reach('loot', behind, false).min) < 1e-6);
});
