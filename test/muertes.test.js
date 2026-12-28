// Muertes según de dónde viene el tiro (soldierClips.js deathNodeFor; clips mx_death_* del paquete de Mixamo en
// soldier_loco8.anim.glb): de frente, por la espalda, de lado y a la cabeza, cada una con su caída.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';

const { deathNodeFor, DEATH_NODE_CLIP, SOLDIER_CLIPS, SOLDIER_NODES, DERIVED_CLIPS, pickSoldierClip } = await import('../client/js/player/soldierClips.js');
const { PLAYER_STATE, MOVE_MODE } = await import('../shared/config.js');

test('muerte: de frente, por la espalda y de cada lado; a la cabeza y agachado tienen la suya', () => {
  const deg = (d) => (d * Math.PI) / 180;
  assert.equal(deathNodeFor(0, false, false), 'deadFront');
  assert.equal(deathNodeFor(deg(40), false, false), 'deadFront');
  assert.equal(deathNodeFor(deg(180), false, false), 'deadBack');
  assert.equal(deathNodeFor(deg(-150), false, false), 'deadBack');
  assert.equal(deathNodeFor(deg(90), false, false), 'deadLeft', 'el golpe vino de su izquierda');
  assert.equal(deathNodeFor(deg(-90), false, false), 'deadRight');
  assert.equal(deathNodeFor(deg(10), true, false), 'deadHeadFront');
  assert.equal(deathNodeFor(deg(10), true, true), 'deadCrouchHead');
  assert.equal(deathNodeFor(deg(170), true, false), 'deadHeadBack');
  assert.equal(deathNodeFor(deg(90), true, true), 'deadLeft', 'de lado no hay una de cabeza');
  assert.equal(deathNodeFor(deg(360 + 20), false, false), 'deadFront', 'el ángulo da la vuelta');
  for (const node of Object.keys(DEATH_NODE_CLIP)) assert.ok(SOLDIER_NODES[node], node);
  assert.ok(DERIVED_CLIPS.has(SOLDIER_CLIPS.deathLeft), 'la de la izquierda se saca en espejo');
});

test('muerte: el clip elegido sigue siendo dead para el resto del avatar; solo cambia el nodo', () => {
  const plain = pickSoldierClip({}, PLAYER_STATE.DEAD, MOVE_MODE.IDLE, {});
  assert.equal(plain.clip, SOLDIER_CLIPS.dead);
  assert.equal(plain.node, SOLDIER_NODES.dead);
  const front = pickSoldierClip({}, PLAYER_STATE.DEAD, MOVE_MODE.IDLE, { deathNode: 'deadFront' });
  assert.equal(front.clip, SOLDIER_CLIPS.dead);
  assert.equal(front.node, 'deadFront');
  assert.equal(front.loop, false);
});

const create = await loadAvatars({ weapons: true });
const G = PLAYER_STATE.GROUND;

/** Pone a un soldado de pie mirando a +Z, le da un golpe desde (fx, fz) y lo mata; devuelve el nodo y dónde acaba la cadera. */
function die(fx, fz, { head = false, crouch = false, hit = true, id = 'base' } = {}) {
  const a = create('T', 0, false, null, id);
  const live = (i) => a.animate(i * 0.2, G, 'assault_rifle', -0.05, crouch ? MOVE_MODE.CROUCH_IDLE : MOVE_MODE.IDLE, 1 / 30, false, crouch, false, 0, -1, null);
  for (let i = 0; i < 20; i++) live(i);
  if (hit) a.setDeathHit(fx, fz, head);
  let hips = null;
  a.root.traverse((o) => { if (!hips && o.isBone && o.name === 'Hips') hips = o; });
  for (let i = 0; i < 150; i++) a.animate(0, PLAYER_STATE.DEAD, 'assault_rifle', 0, MOVE_MODE.IDLE, 1 / 30, false, false, false, 0, -1, null);
  a.root.updateMatrixWorld(true);
  const p = hips.getWorldPosition(new THREE.Vector3());
  const out = { node: a.animGraph.node, x: p.x, y: p.y, z: p.z };
  a.dispose?.();
  return out;
}

test('avatar de verdad: cae hacia donde lo lleva el golpe y acaba tendido', () => {
  const front = die(0, 10);
  assert.equal(front.node, 'deadFront');
  assert.ok(front.y < 0.45, `tendido: cadera a ${front.y.toFixed(2)} m`);
  const back = die(0, -10);
  assert.equal(back.node, 'deadBack');
  assert.ok(back.z > 0.5 && back.y < 0.45, `por la espalda cae hacia delante (${back.z.toFixed(2)} m)`);
  // El golpe desde su derecha (-X) lo tira a su izquierda; desde su izquierda, al revés (en espejo)
  const right = die(-10, 0);
  const left = die(10, 0);
  assert.equal(right.node, 'deadRight');
  assert.equal(left.node, 'deadLeft');
  assert.ok(right.x > 0.4, `cae a su izquierda (${right.x.toFixed(2)} m)`);
  assert.ok(left.x < -0.4, `cae a su derecha (${left.x.toFixed(2)} m)`);
  assert.ok(Math.abs(right.x + left.x) < 0.15, 'la de la izquierda es el espejo de la de la derecha');
  assert.equal(die(0, 10, { head: true }).node, 'deadHeadFront');
  assert.equal(die(0, -10, { head: true }).node, 'deadHeadBack');
  assert.equal(die(0, 10, { head: true, crouch: true }).node, 'deadCrouchHead');
});

test('avatar de verdad: sin golpe reciente (caída, tormenta) muere con el clip de siempre', () => {
  assert.equal(die(0, 10, { hit: false }).node, SOLDIER_NODES.dead);
});
