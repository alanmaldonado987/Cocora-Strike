// Manos en el borde de verdad al saltar y al trepar (client/js/player/tpVault.js applyLedgeHands, shared/physics/vault.js
// findVaultLedge): el borde que se busca es el del obstáculo que elige el salto, la mano va a su punto más cercano al
// hombro y solo se apoya si el brazo llega.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
// (registra la resolución de "/shared/…" que usan los módulos del cliente)
import '../tools/lib/avatarNode.mjs';

const { MOVE_MODE } = await import('../shared/mapData.js');
const { ledgeHandPoint, ledgeReachWeight, applyLedgeHands, createVaultPoseState, stepVaultPose, LEDGE_PALM_UP, LEDGE_REACH } = await import('../client/js/player/tpVault.js');
// Las pruebas con una ventana del valle (el borde que se busca y la mano en el alféizar) entran con las casas de la rama:
// en main las ventanas todavía no se saltan así.

test('la mano va al punto del borde más cercano a su hombro y solo si el brazo llega', () => {
  const ledge = { topY: 1, minX: -2, maxX: 2, minZ: 1, maxZ: 1.2 };
  const out = new THREE.Vector3();
  // Hombro delante del muro: el punto del borde de enfrente
  assert.deepEqual(ledgeHandPoint(ledge, { x: 0.3, z: 0.4 }, out).toArray(), [0.3, 1 + LEDGE_PALM_UP, 1]);
  // Hombro ya encima: justo debajo
  assert.deepEqual(ledgeHandPoint(ledge, { x: 0.3, z: 1.1 }, out).toArray(), [0.3, 1 + LEDGE_PALM_UP, 1.1]);
  // Pasado el extremo del muro: su esquina
  assert.deepEqual(ledgeHandPoint(ledge, { x: 3, z: 0.4 }, out).toArray(), [2, 1 + LEDGE_PALM_UP, 1]);
  assert.equal(ledgeReachWeight(0.4, 0.6), 1);
  assert.equal(ledgeReachWeight(0.6 * LEDGE_REACH.none, 0.6), 0);
  const mid = ledgeReachWeight(0.6 * (LEDGE_REACH.full + LEDGE_REACH.none) / 2, 0.6);
  assert.ok(mid > 0.4 && mid < 0.6);
});

test('sin borde o fuera del salto no se toca ninguna mano', () => {
  const s = stepVaultPose(createVaultPoseState(), MOVE_MODE.VAULT, 0.1);
  let calls = 0;
  const ik = () => calls++;
  assert.equal(applyLedgeHands(new Map(), ik, s, null), 0);
  assert.equal(applyLedgeHands(new Map(), ik, createVaultPoseState(), { topY: 1, minX: 0, maxX: 1, minZ: 0, maxZ: 1 }), 0);
  assert.equal(calls, 0);
});
