import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { actionOffset, actionParts, kickAction, updateActionParts, ACTION_BACK_S, ACTION_RETURN_S } from '../client/js/player/actionParts.js';

function pistol(partName = 'slide') {
  const weapon = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.18));
  const part = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.2));
  part.name = partName;
  part.position.set(0, 0.06, 0.02);
  weapon.add(body, part);
  return { weapon, part };
}

test('el ciclo va atrás y vuelve en menos de 80 ms', () => {
  assert.equal(actionOffset(-1), 0);
  assert.equal(actionOffset(0), 0);
  assert.equal(actionOffset(ACTION_BACK_S), 1);
  assert.ok(actionOffset(ACTION_BACK_S + ACTION_RETURN_S / 2) > 0);
  assert.equal(actionOffset(ACTION_BACK_S + ACTION_RETURN_S), 0);
  assert.ok(ACTION_BACK_S + ACTION_RETURN_S <= 0.08);
});

test('la corredera retrocede (−Z) y vuelve a su sitio sin moverse de lugar en el arma', () => {
  const { weapon, part } = pistol();
  const parts = actionParts(weapon);
  assert.ok(parts);
  assert.equal(actionParts(weapon), parts, 'una vez por modelo');
  assert.equal(part.parent, parts.holder);
  assert.ok(Math.abs(parts.distance - 0.2 * 0.3) < 1e-6);
  kickAction(parts, 10);
  updateActionParts(parts, 10 + ACTION_BACK_S);
  assert.ok(Math.abs(parts.holder.position.z + parts.distance) < 1e-9);
  updateActionParts(parts, 10.2);
  assert.equal(parts.holder.position.z, 0);
  weapon.updateMatrixWorld(true);
  const p = part.getWorldPosition(new THREE.Vector3());
  assert.ok(p.distanceTo(new THREE.Vector3(0, 0.06, 0.02)) < 1e-6);
});

test('con el cargador vacío se queda atrás', () => {
  const { weapon } = pistol('bolt');
  const parts = actionParts(weapon);
  kickAction(parts, 1);
  updateActionParts(parts, 3, true);
  assert.ok(parts.holder.position.z < 0);
  updateActionParts(parts, 3, false);
  assert.equal(parts.holder.position.z, 0);
});

test('un arma sin pieza móvil no hace nada', () => {
  const weapon = new THREE.Group();
  weapon.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
  assert.equal(actionParts(weapon), null);
});
