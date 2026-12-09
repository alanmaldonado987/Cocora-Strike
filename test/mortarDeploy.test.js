// Mortero y tatuco emplazados: el jugador se arrodilla y planta el arma (simulación compartida cliente/servidor), el
// servidor solo deja disparar con el montaje hecho y hacia un punto dentro del alcance, y la granada cae donde se
// apuntó siguiendo la parábola que dibuja el cliente (shared/ballistics.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, EXPLOSIVES, MOVE_MODE, DEPLOY_CONFIG, PLAYER_INPUT_BUTTONS, SIM_DT, getWaterDepthAt } from '../shared/mapData.js';
import { stepPlayer, createPlayerKinematicState } from '../shared/physics/playerController.js';
import { solveLobVelocity, lobPointAt, clampLobTarget } from '../shared/ballistics.js';
import { GameRoom } from '../server/gameRoom.js';
import { sanitizeDeployTarget } from '../server/room/combat.js';
import { sampleDeployHands, AMMO_POUCH, sampleTripodReload, TRIPOD_RELOAD } from '../client/js/player/deployHands.js';

function makeRoom() {
  const io = { emit() {}, to: () => ({ emit() {} }) };
  const room = new GameRoom(io);
  room.addHumanPlayer({ id: 'p1', emit() {} }, 'Artillero');
  room.startGame({ autoFillBots: false, botCount: 0 });
  return { room, p: room.players.get('p1') };
}

/**
 * Punto de salida y de impacto `len` m hacia +Z en terreno seco y sin construcciones alrededor (la granada vuela alto:
 * basta con que la salida y la caída estén despejadas).
 */
function findClearing(room, len) {
  const clearAt = (x, z) => {
    const h = room.map.getTerrainHeightAt(x, z);
    if (getWaterDepthAt(room.map, x, z) > 0 || Math.abs(room.map.getFloorBelowY(x, h + 40, z) - h) > 0.3) return false;
    return !room.map.colliders.querySegmentXZ(x - 3, z - 3, x + 3, z + 3).some((c) => c.enabled !== false) &&
      !room.map.colliders.querySegmentXZ(x + 3, z - 3, x - 3, z + 3).some((c) => c.enabled !== false);
  };
  for (let x = -160; x <= 160; x += 7) {
    for (let z = -160; z <= 160 - len; z += 7) {
      if (clearAt(x, z) && clearAt(x - 0.3, z + len)) return { x, z };
    }
  }
  throw new Error('no hay claro');
}

function groundState(room, x, z, equipped) {
  return createPlayerKinematicState({ x, z, y: room.map.getTerrainHeightAt(x, z), onGround: true, equipped });
}

test('emplazar: con el mortero y el clic derecho el jugador queda quieto y arrodillado; el montaje tarda', () => {
  const { room } = makeRoom();
  try {
    const { x, z } = findClearing(room, 0);
    const s = groundState(room, x, z, 'mortar_60mm');
    const cmd = { moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: PLAYER_INPUT_BUTTONS.ADS | PLAYER_INPUT_BUTTONS.JUMP, equipped: 'mortar_60mm' };
    for (let i = 0; i < 5; i++) stepPlayer(s, cmd, SIM_DT, room.map);
    assert.equal(s.moveMode, MOVE_MODE.DEPLOYED);
    assert.ok(Math.abs(s.x - x) < 1e-6 && Math.abs(s.z - z) < 1e-6, 'no se mueve ni salta emplazado');
    assert.ok(s.deployTimer > 0 && s.deployTimer < DEPLOY_CONFIG.setupSec, 'montando');
    for (let i = 0; i < Math.ceil(DEPLOY_CONFIG.setupSec / SIM_DT); i++) stepPlayer(s, cmd, SIM_DT, room.map);
    assert.equal(s.deployTimer, DEPLOY_CONFIG.setupSec, 'montaje completo');
    // Soltar el clic derecho lo recoge; con otra arma el clic derecho es solo mirilla
    stepPlayer(s, { ...cmd, buttons: 0 }, SIM_DT, room.map);
    assert.equal(s.deployTimer, 0);
    assert.notEqual(s.moveMode, MOVE_MODE.DEPLOYED);
    const r = groundState(room, x, z, 'assault_rifle');
    for (let i = 0; i < 5; i++) stepPlayer(r, { ...cmd, equipped: 'assault_rifle' }, SIM_DT, room.map);
    assert.notEqual(r.moveMode, MOVE_MODE.DEPLOYED);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('servidor: el mortero solo dispara emplazado, al alcance, y la granada cae en el punto pedido', () => {
  const { room, p } = makeRoom();
  try {
    const { x, z } = findClearing(room, 45);
    Object.assign(p, { x, z, y: room.map.getTerrainHeightAt(x, z), state: 'ground', onGround: true });
    room.applyLootToPlayer(p, room.createLootItem('mortar_60mm', p.x, p.y, p.z, false));
    room.handleSwitchWeapon('p1', 'mortar_60mm');
    const muzzle = { x: x - 0.3, y: p.y + 0.7, z: z + 0.4 };
    const target = { x: x - 0.3, y: room.map.getTerrainHeightAt(x - 0.3, z + 45), z: z + 45 };
    const shoot = (t = target) => {
      p.lastShotAt = 0;
      room.handleShoot('p1', { origin: muzzle, dir: { x: 0, y: 0.6, z: 0.8 }, target: t });
    };

    shoot();
    assert.equal(room.projectiles.size, 0, 'sin emplazar no dispara');
    p.moveMode = MOVE_MODE.DEPLOYED;
    p.deployTimer = 0.1;
    shoot();
    assert.equal(room.projectiles.size, 0, 'a medio montar no dispara');
    p.deployTimer = DEPLOY_CONFIG.setupSec;
    shoot({ ...target, z: z + WEAPONS.mortar_60mm.range + 30 });
    assert.equal(room.projectiles.size, 0, 'fuera de alcance no dispara');
    shoot({ ...target, z: z + 3 });
    assert.equal(room.projectiles.size, 0, 'por debajo del alcance mínimo no dispara');

    shoot();
    assert.equal(room.projectiles.size, 1, 'emplazado y al alcance: sale la granada');
    const pr = [...room.projectiles.values()][0];
    assert.ok(Math.hypot(pr.x - muzzle.x, pr.y - muzzle.y, pr.z - muzzle.z) < 1e-6, 'sale de la boca del tubo');
    let boom = null;
    const detonate = room.detonate.bind(room);
    room.detonate = (q, now) => {
      boom ??= { x: q.x, y: q.y, z: q.z };
      return detonate(q, now);
    };
    let now = Date.now();
    for (let i = 0; i < 400 && !boom; i++) {
      now += 50;
      room.updateExplosives(0.05, now);
    }
    assert.ok(boom, 'la granada detona');
    const miss = Math.hypot(boom.x - target.x, boom.z - target.z);
    assert.ok(miss < 1.5, `cae a ${miss.toFixed(2)} m del punto pedido`);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('servidor: el punto pedido se acota al alcance del arma', () => {
  const o = { x: 0, y: 0, z: 0 };
  const w = WEAPONS.tatuco;
  assert.equal(sanitizeDeployTarget(o, null, w), null);
  assert.equal(sanitizeDeployTarget(o, { x: 0, y: 0, z: w.minRange * 0.5 }, w), null);
  assert.equal(sanitizeDeployTarget(o, { x: 0, y: 0, z: w.range * 1.2 }, w), null);
  assert.deepEqual(sanitizeDeployTarget(o, { x: 0, y: 2, z: 60 }, w), { x: 0, y: 2, z: 60 });
});

test('balística: la curva del cliente pasa por el objetivo y el objetivo se lleva al alcance', () => {
  const from = { x: 1, y: 0.7, z: 2 };
  const to = { x: 40, y: -3, z: 70 };
  const v = solveLobVelocity(from, to, EXPLOSIVES.mortar.launchAngleDeg);
  const t = Math.hypot(to.x - from.x, to.z - from.z) / Math.hypot(v.x, v.z);
  const p = lobPointAt(from, v, t);
  assert.ok(Math.hypot(p.x - to.x, p.y - to.y, p.z - to.z) < 0.01);
  const far = clampLobTarget(from, { x: 1, y: 0, z: 900 }, 15, 170);
  assert.equal(far.dist, 170);
  assert.ok(far.clamped);
  const near = clampLobTarget(from, { x: 1, y: 0, z: 4 }, 15, 170);
  assert.equal(near.dist, 15);
});

test('manos: con granada la sostienen sobre la boca; al soltarla entra al tubo; al recargar van a la caja', () => {
  const mouth = { x: -0.3, y: 0.7, z: 0.4 };
  const axis = { x: 0, y: 0.88, z: 0.47 };
  const restR = { x: -0.15, y: 0.5, z: 0.2 };
  const restL = { x: 0.15, y: 0.55, z: 0.3 };
  const out = () => ({ right: { x: 0, y: 0, z: 0 }, left: { x: 0, y: 0, z: 0 }, round: { x: 0, y: 0, z: 0 } });
  const ready = sampleDeployHands({ mouth, axis, restR, restL, dropT: -1, reloadP: -1, loaded: true }, out());
  assert.ok(ready.roundVisible && ready.right.y > mouth.y, 'granada en mano sobre la boca');
  const dropped = sampleDeployHands({ mouth, axis, restR, restL, dropT: DEPLOY_CONFIG.dropSec * 0.999, reloadP: -1, loaded: true }, out());
  assert.ok(dropped.roundIn > 0.95 && dropped.round.y < mouth.y, 'la granada entra por la boca');
  const flinch = sampleDeployHands({ mouth, axis, restR, restL, dropT: DEPLOY_CONFIG.dropSec + 0.3, reloadP: -1, loaded: true }, out());
  assert.ok(flinch.flinch > 0.5 && !flinch.roundVisible, 'al salir: cabeza agachada y sin granada');
  const reach = sampleDeployHands({ mouth, axis, restR, restL, dropT: -1, reloadP: 0.3, loaded: false }, out());
  assert.ok(Math.hypot(reach.right.x - AMMO_POUCH.x, reach.right.y - AMMO_POUCH.y, reach.right.z - AMMO_POUCH.z) < 1e-6, 'mano en la caja');
  const empty = sampleDeployHands({ mouth, axis, restR, restL, dropT: -1, reloadP: -1, loaded: false }, out());
  assert.ok(!empty.roundVisible && empty.right.y === restR.y, 'sin granadas: manos en reposo');
});

test('M2 emplazada: la recarga abre la tapa, pone la cinta, cierra y monta; las manos vuelven a las empuñaduras', () => {
  // Marco de la cuna (+Z cañón, +Y arriba, +X izquierda del tirador)
  const gripR = { x: 0, y: 0.08, z: -0.4 };
  const gripL = { x: 0.03, y: 0.04, z: -0.68 };
  const o = { right: { x: 0, y: 0, z: 0 }, left: { x: 0, y: 0, z: 0 }, cover: 0, belt: false };
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  let prevR = null;
  let prevL = null;
  let worst = 0;
  let maxCover = 0;
  let beltSeen = false;
  let pulled = 0;
  const atLever = [];
  for (let i = 0; i <= 1000; i++) {
    sampleTripodReload(i / 1000, gripR, gripL, o);
    if (prevR) worst = Math.max(worst, d(prevR, o.right), d(prevL, o.left));
    prevR = { ...o.right };
    prevL = { ...o.left };
    maxCover = Math.max(maxCover, o.cover);
    beltSeen ||= o.belt;
    if (i / 1000 >= TRIPOD_RELOAD.charge) atLever.push({ ...o.right });
  }
  // La derecha en la palanca (lo más a su lado del cajón) tira de ella hacia atrás: el recorrido con la mano allí
  const minX = Math.min(...atLever.map((r) => r.x));
  const zs = atLever.filter((r) => r.x < minX + 1e-9).map((r) => r.z);
  pulled = Math.max(...zs) - Math.min(...zs);
  assert.ok(worst < 0.01, `salto de ${worst.toFixed(4)} m`);
  // cover queda reservado (la tapa no es pieza aparte en el modelo): se comprueba la fase, no se dibuja
  assert.ok(maxCover > 0.95, 'la tapa se abre del todo');
  assert.ok(beltSeen, 'se ve la cinta nueva');
  assert.ok(pulled > 0.08, `la palanca de montar va atrás (${pulled.toFixed(3)} m)`);
  for (const p of [0, 1]) {
    sampleTripodReload(p, gripR, gripL, o);
    assert.ok(d(o.right, gripR) < 1e-9 && d(o.left, gripL) < 1e-9 && o.cover === 0, `p=${p}: en las empuñaduras y tapa cerrada`);
  }
  assert.ok(TRIPOD_RELOAD.coverOpen < TRIPOD_RELOAD.coverClose && TRIPOD_RELOAD.coverClose < TRIPOD_RELOAD.charge);
});

test('servidor: la M2 .50 solo dispara emplazada en su trípode (tiro directo, sin punto de caída)', () => {
  const { room, p } = makeRoom();
  try {
    const { x, z } = findClearing(room, 0);
    Object.assign(p, { x, z, y: room.map.getTerrainHeightAt(x, z), state: 'ground', onGround: true });
    room.applyLootToPlayer(p, room.createLootItem('hmg_m2', p.x, p.y, p.z, false));
    room.handleSwitchWeapon('p1', 'hmg_m2');
    assert.equal(WEAPONS.hmg_m2.deploy, 'tripod');
    const fired = () => {
      p.lastShotAt = 0;
      room.handleShoot('p1', { origin: { x, y: p.y + 1.1, z }, dir: { x: 0, y: 0, z: 1 } });
      return p.lastShotAt > 0;
    };
    assert.equal(fired(), false, 'en la mano no dispara');
    p.moveMode = MOVE_MODE.DEPLOYED;
    p.deployTimer = 0.1;
    assert.equal(fired(), false, 'a medio montar no dispara');
    p.deployTimer = DEPLOY_CONFIG.setupSec;
    assert.equal(fired(), true, 'emplazada dispara hacia donde mira');
  } finally {
    clearInterval(room.tickInterval);
  }
});
