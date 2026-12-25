// test/melee.test.js
// Cuerpo a cuerpo (shared/melee.js, server/room/melee.js): la cadena de tres golpes, ir a puños con la tecla 1 y lanzar
// el arma blanca de la mano.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { PLAYER_STATE, WEAPONS } from '../shared/config.js';
import { hasLineOfSight } from '../shared/mapData.js';
import { S2C, C2S } from '../shared/protocol.js';
import { sanitizers } from '../server/validation.js';
const sanitizePayload = (ev, p) => sanitizers[ev](p);
import { BLOCKED_WHILE_DOWNED } from '../server/connections.js';
import { WEAPON_VARIANTS, sanitizeWeaponSkins } from '../shared/weaponVariants.js';
import {
  MELEE_HANDS, MELEE_COMBO, MELEE_PROFILES, MELEE_THROW, isUnarmed, nextComboStep, meleeSwing, noteMeleeSwing,
  thrownBladeAt, thrownBladeVelocity, thrownDamage
} from '../shared/melee.js';

function makeRoom(humans = 2) {
  const sent = [];
  const io = { emit: (ev, data) => sent.push({ ev, data }), to: () => ({ emit() {} }) };
  const room = new GameRoom(io);
  for (let i = 1; i <= humans; i++) room.addHumanPlayer({ id: `p${i}`, emit() {} }, `J${i}`);
  room.startGame({ autoFillBots: false, botCount: 0 });
  clearInterval(room.tickInterval);
  const ps = [...room.players.values()].filter((p) => !p.isBot);
  for (const p of ps) {
    Object.assign(p, { state: PLAYER_STATE.GROUND, onGround: true, alive: true, hp: 100, armor: 0, equipped: 'fists', weaponReadyAt: 0, lastShotAt: 0 });
  }
  return { room, ps, sent };
}

/** Pone a `b` a `dist` metros delante de `a` (mirando a +Z) en terreno abierto y devuelve origen y dirección del golpe. */
function faceOff(room, a, b, dist) {
  // Un sitio despejado: se busca uno donde nada tape la línea
  for (let i = 0; i < 400; i++) {
    const x = -150 + (i % 20) * 15;
    const z = -150 + Math.floor(i / 20) * 15;
    const y = room.map.getGroundHeightAt(x, z, 200);
    const y2 = room.map.getGroundHeightAt(x, z + dist, 200);
    if (Math.abs(y - y2) > 0.3 || y < (room.map.waterLevel ?? 12.4) + 1) continue;
    Object.assign(a, { x, y, z, yaw: 0, vx: 0, vz: 0 });
    Object.assign(b, { x, y: y2, z: z + dist, yaw: Math.PI, vx: 0, vz: 0 });
    const origin = { x, y: y + room.getParticipantEyeHeight(a), z };
    const dir = { x: 0, y: (y2 + 1.1 - origin.y) / dist, z: 1 };
    const l = Math.hypot(dir.y, 1);
    dir.y /= l;
    dir.z /= l;
    // Línea limpia entre los dos
    const before = b.hp;
    b.hp = 1000;
    room.executeAuthoritativeShot(a, origin, dir, 'fists');
    const hit = b.hp < 1000;
    b.hp = before;
    a.lastShotAt = 0;
    a.comboStep = null;
    if (hit || (dist > 3 && hasLineOfSight(room.map, origin, { x, y: y2 + 1.1, z: z + dist }, 0.3))) return { origin, dir };
  }
  throw new Error('sin sitio despejado');
}

test('cadena: sube un paso dentro de la ventana y vuelve al primero fuera o tras el remate', () => {
  assert.equal(nextComboStep(null, null, 1000), 0);
  assert.equal(nextComboStep(0, 1000, 1000 + MELEE_COMBO.windowMs), 1);
  assert.equal(nextComboStep(1, 1000, 1500), 2);
  assert.equal(nextComboStep(2, 1000, 1500), 0, 'tras el remate');
  assert.equal(nextComboStep(0, 1000, 1001 + MELEE_COMBO.windowMs), 0, 'fuera de la ventana');
});

test('cadena: el remate pega más y deja más espera; los puños son más rápidos y más flojos', () => {
  for (const pr of Object.values(MELEE_PROFILES)) {
    assert.equal(pr.steps.length, MELEE_COMBO.steps);
    assert.ok(pr.steps[2].mult > pr.steps[1].mult && pr.steps[2].recoverMs > pr.steps[0].recoverMs, pr.kind);
    // La espera de cada golpe cabe en la ventana: la cadena se puede seguir
    for (const s of pr.steps.slice(0, 2)) assert.ok(s.recoverMs < MELEE_COMBO.windowMs);
  }
  const { blade, hands } = MELEE_PROFILES;
  assert.equal(blade.damage, WEAPONS.fists.damage);
  assert.ok(hands.damage < blade.damage && hands.steps[0].recoverMs < blade.steps[0].recoverMs && hands.range < blade.range);

  const s = {};
  const a = meleeSwing('cafetero', s, 1000);
  assert.deepEqual([a.step, a.finisher, a.spec.damage, a.spec.range], [0, false, blade.damage, blade.range]);
  noteMeleeSwing(s, a.step, 1000);
  const b = meleeSwing('cafetero', s, 1500);
  assert.equal(b.step, 1);
  noteMeleeSwing(s, b.step, 1500);
  const c = meleeSwing('cafetero', s, 2000);
  assert.deepEqual([c.step, c.finisher], [2, true]);
  noteMeleeSwing(s, c.step, 2000);
  // Tras el remate, la cadencia del siguiente golpe es la espera larga
  assert.equal(meleeSwing('cafetero', s, 2700).spec.fireRateMs, blade.steps[2].recoverMs);
  assert.equal(meleeSwing(MELEE_HANDS, {}, 0).spec.damage, hands.damage);
});

test('puños: no están en el catálogo (ni botín, ni armería, ni bots)', () => {
  assert.ok(!WEAPON_VARIANTS.fists.some((v) => v.id === MELEE_HANDS));
  assert.notEqual(sanitizeWeaponSkins({ fists: MELEE_HANDS }).fists, MELEE_HANDS);
  assert.equal(isUnarmed({ fists: MELEE_HANDS }), true);
  assert.equal(isUnarmed({ fists: 'cafetero' }), false);
});

test('servidor: tres golpes seguidos suben el daño y el cuarto vuelve a empezar', () => {
  const { room, ps, sent } = makeRoom();
  const [a, b] = ps;
  const { origin, dir } = faceOff(room, a, b, 1.6);
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  try {
    const dealt = [];
    for (let i = 0; i < 4; i++) {
      b.hp = 1000;
      b.alive = true;
      room.executeAuthoritativeShot(a, origin, dir, 'fists');
      dealt.push(1000 - b.hp);
      now += i === 2 ? 720 : 440;
    }
    const base = WEAPONS.fists.damage;
    assert.deepEqual(dealt, [base, Math.round(base * 1.1), Math.round(base * 1.6), base]);
    const combos = sent.filter((m) => m.ev === S2C.SHOT_FIRED && m.data.shooterId === a.id).slice(-4).map((m) => m.data.combo);
    assert.deepEqual(combos, [0, 1, 2, 0]);

    // Demasiado pronto tras el remate: no sale
    now += 2000;
    a.comboStep = 2;
    a.comboAt = now;
    a.lastShotAt = now;
    now += 450;
    b.hp = 1000;
    room.executeAuthoritativeShot(a, origin, dir, 'fists');
    assert.equal(b.hp, 1000, 'la espera del remate es más larga que la de un golpe');
  } finally {
    Date.now = real;
  }
});

test('servidor: la tecla 1 guarda el arma (puños) y la vuelve a sacar; a puños pega menos', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const blade = a.weaponSkins.fists;
  const { origin, dir } = faceOff(room, a, b, 1.4);
  assert.equal(room.handleMeleeHands(a.id, true), true);
  assert.equal(a.weaponSkins.fists, MELEE_HANDS);
  assert.equal(a.sheathed, blade);
  assert.equal(room.handleMeleeHands(a.id, true), false, 'repetido no cambia nada');

  a.weaponReadyAt = 0;
  b.hp = 1000;
  room.executeAuthoritativeShot(a, origin, dir, 'fists');
  assert.equal(1000 - b.hp, MELEE_PROFILES.hands.damage);

  assert.equal(room.handleMeleeHands(a.id, false), true);
  assert.equal(a.weaponSkins.fists, blade);
  assert.equal(a.sheathed, null);
});

test('servidor: lanzar el arma deja a puños, hiere a quien da y queda como botín que se recoge', () => {
  const { room, ps, sent } = makeRoom();
  const [a, b] = ps;
  const { dir } = faceOff(room, a, b, 8);
  const blade = a.weaponSkins.fists;
  b.hp = 100;
  const thrown = room.handleThrowMelee(a.id, { dir });
  assert.ok(thrown);
  assert.equal(a.weaponSkins.fists, MELEE_HANDS);
  assert.equal(a.sheathed, null);
  assert.equal(room.handleMeleeHands(a.id, false), false, 'no hay arma que sacar');
  assert.equal(room.handleThrowMelee(a.id, { dir }), null, 'a puños no se lanza nada');
  assert.ok(sent.some((m) => m.ev === S2C.MELEE_THROWN && m.data.id === thrown.id && m.data.variant === blade));

  let now = Date.now();
  for (let i = 0; i < 40 && room.thrownBlades.size; i++) room.updateThrownBlades(0.05, (now += 50));
  assert.equal(room.thrownBlades.size, 0);
  assert.equal(100 - b.hp, thrownDamage(blade));
  const landed = sent.find((m) => m.ev === S2C.MELEE_LANDED && m.data.id === thrown.id);
  assert.equal(landed.data.hit, 'body');
  const item = room.loot.get(landed.data.lootId);
  assert.deepEqual([item.type, item.variant], ['melee', blade]);

  // Quien va a puños por haberla lanzado la recupera al recogerla
  assert.notEqual(room.applyLootToPlayer(a, item, true), false);
  assert.equal(a.weaponSkins.fists, blade);
});

test('servidor: el arma lanzada que no da en nadie cae y queda en el suelo', () => {
  const { room, ps, sent } = makeRoom();
  const [a, b] = ps;
  faceOff(room, a, b, 8);
  b.x += 40; // fuera de la línea
  const thrown = room.handleThrowMelee(a.id, { dir: { x: 0, y: 0, z: 1 } });
  let now = Date.now();
  for (let i = 0; i < 120 && room.thrownBlades.size; i++) room.updateThrownBlades(0.05, (now += 50));
  const landed = sent.find((m) => m.ev === S2C.MELEE_LANDED && m.data.id === thrown.id);
  assert.equal(landed.data.hit, 'world');
  assert.ok(room.loot.has(landed.data.lootId));
  assert.equal(b.hp, 100);
});

test('servidor: partida nueva devuelve el arma blanca a quien la guardó o la lanzó', () => {
  const { room, ps } = makeRoom();
  const [a] = ps;
  const blade = a.weaponSkins.fists;
  room.handleMeleeHands(a.id, true);
  room.restoreMeleeBlade(a);
  assert.equal(a.weaponSkins.fists, blade);
  a.weaponSkins = { ...a.weaponSkins, fists: MELEE_HANDS };
  a.sheathed = null;
  room.restoreMeleeBlade(a);
  assert.notEqual(a.weaponSkins.fists, MELEE_HANDS);
});

test('vuelo: parábola, más daño el machete y la velocidad sigue la mira', () => {
  const v = thrownBladeVelocity({ x: 0, y: 0, z: 1 });
  assert.ok(Math.abs(Math.hypot(v.x, v.y, v.z) - MELEE_THROW.speed) < 1e-6);
  assert.ok(v.y > 0 && v.z > 26);
  const p = thrownBladeAt({ x: 0, y: 10, z: 0, vx: 0, vy: 0, vz: 20 }, 1, { x: 0, y: 0, z: 0 });
  assert.ok(Math.abs(p.z - 20) < 1e-9 && Math.abs(p.y - (10 - MELEE_THROW.gravity / 2)) < 1e-9);
  assert.ok(thrownDamage('cafetero') > thrownDamage('glb:knife_tactical'));
});

test('red: los mensajes nuevos se limpian y un abatido no puede usarlos', () => {
  assert.deepEqual(sanitizePayload(C2S.PLAYER_MELEE_HANDS, { hands: true }), { hands: true });
  assert.deepEqual(sanitizePayload(C2S.PLAYER_MELEE_HANDS, { hands: 'si' }), { hands: false });
  assert.equal(sanitizePayload(C2S.PLAYER_THROW_MELEE, { dir: { x: 0, y: 0, z: 0 } }), null);
  const t = sanitizePayload(C2S.PLAYER_THROW_MELEE, { dir: { x: 0, y: 0, z: 5 } });
  assert.deepEqual(t.dir, { x: 0, y: 0, z: 1 });
  assert.ok(BLOCKED_WHILE_DOWNED.has(C2S.PLAYER_MELEE_HANDS) && BLOCKED_WHILE_DOWNED.has(C2S.PLAYER_THROW_MELEE));
});

test('remate: empuja al golpeado; los golpes anteriores no', async () => {
  const { stepPlayer } = await import('../shared/physics/playerController.js');
  const { SIM_DT } = await import('../shared/config.js');
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const { origin, dir } = faceOff(room, a, b, 1.6);
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  try {
    const pushes = [];
    for (let i = 0; i < 3; i++) {
      Object.assign(b, { hp: 1000, vx: 0, vz: 0 });
      room.executeAuthoritativeShot(a, origin, dir, 'fists');
      pushes.push(Math.hypot(b.vx, b.vz));
      now += 440;
    }
    assert.deepEqual(pushes.slice(0, 2), [0, 0]);
    assert.ok(Math.abs(pushes[2] - MELEE_PROFILES.blade.knockback) < 1e-6);
    assert.ok(b.vz > 0 && Math.abs(b.vx) < 1e-6, 'alejándolo de quien golpea');
    assert.equal(room._meleeKnock, null);

    // Sin tocar nada, la física compartida lo desliza y lo frena: algo más de un metro
    const z0 = b.z;
    const idle = { seq: 1, moveX: 0, moveZ: 0, yaw: b.yaw, pitch: 0, buttons: 0 };
    for (let i = 0; i < 60; i++) stepPlayer(b, idle, SIM_DT, room.map, {});
    const moved = b.z - z0;
    assert.ok(moved > 0.8 && moved < 1.8, `se desplazó ${moved.toFixed(2)} m`);
    assert.ok(Math.hypot(b.vx, b.vz) < 0.05, 'y queda quieto');
  } finally {
    Date.now = real;
  }
});

test('remate: el cliente del golpeado llega al mismo sitio al reconciliar con la instantánea', async () => {
  const { stepPlayer } = await import('../shared/physics/playerController.js');
  const { resimulateFromServer, capturePredictionCarry } = await import('../shared/physics/reconcile.js');
  const { SIM_DT } = await import('../shared/config.js');
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  faceOff(room, a, b, 1.6);
  const idle = (seq) => ({ seq, moveX: 0, moveZ: 0, yaw: b.yaw, pitch: 0, buttons: 0 });
  stepPlayer(b, idle(1), SIM_DT, room.map, {});
  const carry = capturePredictionCarry(b);
  assert.equal(room.knockBack(b, a, MELEE_PROFILES.blade.knockback), true);
  // Lo que viaja en la instantánea tras el empuje, confirmado el paso 1
  const snap = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, yaw: b.yaw, pitch: 0, onGround: true, state: b.state, moveMode: b.moveMode, lastSeq: 1 };
  const steps = [];
  for (let s = 2; s < 40; s++) {
    steps.push(idle(s));
    stepPlayer(b, idle(s), SIM_DT, room.map, {});
  }
  const probe = resimulateFromServer({}, snap, carry, { ...snap, equipped: 'fists' }, steps, room.map, {});
  assert.ok(Math.hypot(probe.x - b.x, probe.z - b.z) < 0.02, 'misma posición que el servidor');
});

test('remate: a los bots los desliza el servidor, sin empujar a abatidos ni a quien va cuerpo a tierra', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  faceOff(room, a, b, 1.6);
  b.isBot = true;
  const z0 = b.z;
  assert.equal(room.knockBack(b, a, MELEE_PROFILES.hands.knockback), true);
  for (let i = 0; i < 30; i++) room.updateKnockbacks(0.05);
  const moved = b.z - z0;
  assert.ok(moved > 0.5 && moved < 1.4, `se desplazó ${moved.toFixed(2)} m`);
  assert.equal(room.knocked.size, 0, 'al pararse deja de moverlo');
  assert.ok(MELEE_PROFILES.hands.knockback < MELEE_PROFILES.blade.knockback);

  b.isBot = false;
  b.isProne = true;
  assert.equal(room.knockBack(b, a, 10), false);
  b.isProne = false;
  b.downed = 1;
  assert.equal(room.knockBack(b, a, 10), false);
});

test('remate: también empuja al muñeco de práctica, que recupera la vida al instante', () => {
  const { room, ps } = makeRoom();
  const [a, b] = ps;
  const { origin, dir } = faceOff(room, a, b, 1.6);
  Object.assign(b, { isBot: true, isDummy: true, maxHp: 100, hp: 100 });
  a.comboStep = 1;
  a.comboAt = Date.now();
  a.lastShotAt = Date.now() - 500;
  const z0 = b.z;
  room.executeAuthoritativeShot(a, origin, dir, 'fists');
  assert.equal(b.hp, 100);
  for (let i = 0; i < 30; i++) room.updateKnockbacks(0.05);
  assert.ok(b.z - z0 > 0.8, `se desplazó ${(b.z - z0).toFixed(2)} m`);
});
