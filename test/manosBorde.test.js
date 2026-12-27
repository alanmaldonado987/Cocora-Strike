// Manos en el borde de verdad al saltar y al trepar (client/js/player/tpVault.js applyLedgeHands, shared/physics/vault.js
// findVaultLedge): el borde que se busca es el del obstáculo que elige el salto, la mano va a su punto más cercano al
// hombro y solo se apoya si el brazo llega.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';

const { generateCocoraMap, createPlayerKinematicState, stepPlayer, SIM_DT, PLAYER_STATE, PLAYER_INPUT_BUTTONS, MOVE_MODE, isVaultMoveMode } = await import('../shared/mapData.js');
const { findVaultableObstacle, findVaultLedge } = await import('../shared/physics/vault.js');
const { ledgeHandPoint, ledgeReachWeight, applyLedgeHands, createVaultPoseState, stepVaultPose, LEDGE_PALM_UP, LEDGE_REACH } = await import('../client/js/player/tpVault.js');
const create = await loadAvatars({ weapons: true });
const soldier = await import('../client/js/player/soldierAvatar.js');

const map = generateCocoraMap(7);
for (const d of map.doors.filter((d) => d.shutter && d.house === 0)) {
  d.isOpen = true;
  d.collider.enabled = false;
}

/** Un jugador de pie frente a la ventana `id` de la casa 0, pegado al muro por fuera. */
function atWindow(id) {
  const win = map.windows.find((w) => w.id === id);
  const h = map.destructibleHouses[win.house];
  const nx = win.axis === 'x' ? 1 : 0;
  const nz = win.axis === 'z' ? 1 : 0;
  const out = Math.sign((win.x - h.x) * nx + (win.z - h.z) * nz) || 1;
  const yaw = Math.atan2(-nx * out, -nz * out);
  const p = createPlayerKinematicState({ x: win.x + nx * out * 1.6, y: win.y + 1.2, z: win.z + nz * out * 1.6, onGround: false, state: PLAYER_STATE.GROUND });
  const still = { moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: 0 };
  for (let n = 0; n < 90; n++) stepPlayer(p, still, SIM_DT, map);
  for (let n = 0; n < 60; n++) stepPlayer(p, { ...still, moveX: -nx * out, moveZ: -nz * out }, SIM_DT, map);
  return { p, yaw, win };
}

test('el borde que se busca es el del obstáculo que elige el salto', () => {
  const { p, yaw } = atWindow('win_1');
  const v = findVaultableObstacle(map, p.x, p.y, p.z, yaw);
  const ledge = findVaultLedge(map, p.x, p.y, p.z, yaw);
  assert.ok(v && ledge);
  assert.equal(ledge.topY, v.obstacleTopY);
  // El alféizar queda delante, a menos de un paso
  const ahead = (Math.max(ledge.minX, Math.min(ledge.maxX, p.x)) - p.x) * Math.sin(yaw) + (Math.max(ledge.minZ, Math.min(ledge.maxZ, p.z)) - p.z) * Math.cos(yaw);
  assert.ok(ahead > 0 && ahead < 1.2, `borde a ${ahead.toFixed(2)} m`);
  // Ya empezado el salto (un avatar ajeno se ve unos pasos tarde), se encuentra el mismo
  const late = findVaultLedge(map, p.x + Math.sin(yaw) * 0.3, p.y, p.z + Math.cos(yaw) * 0.3, yaw);
  assert.equal(late?.topY, ledge.topY);
  // Sin nada delante, no hay borde
  assert.equal(findVaultLedge(map, p.x, p.y, p.z, yaw + Math.PI), null);
  assert.equal(findVaultLedge(null, 0, 0, 0, 0), null);
});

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

/** Salta la ventana con el avatar de verdad y mide el alto de la mano izquierda sobre el borde en cada paso. */
function vaultWindow(id, withLedge) {
  soldier.setSoldierGroundSampler((x, z, refY) => map.getGroundHeightAt?.(x, z, refY) ?? NaN);
  soldier.setSoldierLedgeFinder(withLedge ? (x, y, z, yaw) => findVaultLedge(map, x, y, z, yaw) : null);
  const { p, yaw } = atWindow(id);
  const top = findVaultableObstacle(map, p.x, p.y, p.z, yaw).obstacleTopY;
  const a = create('T', 0, false, null, 'base');
  let hand = null;
  a.root.traverse((o) => {
    if (o.isBone && o.name === 'LeftHand') hand ??= o;
  });
  const pos = new THREE.Vector3();
  const fwd = { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, pitch: 0, buttons: 0 };
  const put = (i) => {
    a.root.position.set(p.x, p.y, p.z);
    a.root.rotation.y = yaw;
    a.animate(i * 0.2, p.state, 'assault_rifle', 0, p.moveMode, SIM_DT, false, false, false, Math.hypot(p.vx || 0, p.vz || 0), -1, null);
    a.root.updateMatrixWorld(true);
  };
  for (let i = 0; i < 30; i++) {
    stepPlayer(p, { ...fwd, moveX: 0, moveZ: 0 }, SIM_DT, map);
    put(i);
  }
  const heights = [];
  for (let i = 0; i < 120; i++) {
    stepPlayer(p, { ...fwd, buttons: i < 3 ? PLAYER_INPUT_BUTTONS.JUMP : 0 }, SIM_DT, map);
    put(30 + i);
    if (!isVaultMoveMode(p.moveMode)) {
      if (heights.length) break;
      continue;
    }
    heights.push(hand.getWorldPosition(pos).y - top);
  }
  a.dispose?.();
  soldier.setSoldierLedgeFinder(null);
  return heights;
}

test('saltando una ventana, la mano izquierda se queda en el alféizar mientras se apoya', () => {
  const before = vaultWindow('win_1', false);
  const after = vaultWindow('win_1', true);
  assert.ok(after.length > 20, `${after.length} pasos de salto`);
  // Tramo de apoyo: del 25 % al 60 % del salto (el peso de la mano está arriba)
  const span = (h) => h.slice(Math.round(h.length * 0.25), Math.round(h.length * 0.6));
  const worst = (h) => Math.max(...span(h).map((y) => Math.abs(y - LEDGE_PALM_UP)));
  // (medido: sin el borde la mano pasa de 13 a 19 cm sobre el alféizar; con él, de 5 a 12. En lo más alto del salto el
  // brazo no llega del todo y va estirado hacia el borde)
  assert.ok(worst(after) < 0.09, `con el borde: hasta ${worst(after).toFixed(2)} m del alféizar`);
  assert.ok(worst(before) > worst(after) + 0.04, `sin el borde: ${worst(before).toFixed(2)} m; con él: ${worst(after).toFixed(2)} m`);
  // Nunca se mete en el muro mientras se apoya
  assert.ok(Math.min(...span(after)) > -0.02);
});
