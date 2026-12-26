// test/melee.test.js
// Cuerpo a cuerpo (shared/melee.js): la cadena de tres golpes, los puños, el vuelo del arma lanzada y el empujón del
// remate. Las reglas de la sala se prueban en rust/cocora-sala/src/pruebas/melee.rs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLAT_TEST_MAP_SEED, PLAYER_STATE, SIM_DT, WEAPONS } from '../shared/config.js';
import { generateMap } from '../shared/mapData.js';
import { TEST_FIELD_SPAWN } from '../shared/map/flatMap.js';
import { stepPlayer } from '../shared/physics/playerController.js';
import { resimulateFromServer, capturePredictionCarry } from '../shared/physics/reconcile.js';
import { WEAPON_VARIANTS, sanitizeWeaponSkins } from '../shared/weaponVariants.js';
import {
  MELEE_HANDS, MELEE_COMBO, MELEE_PROFILES, MELEE_THROW, isUnarmed, nextComboStep, meleeSwing, noteMeleeSwing,
  thrownBladeAt, thrownBladeVelocity, thrownDamage
} from '../shared/melee.js';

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

test('vuelo: parábola, más daño el machete y la velocidad sigue la mira', () => {
  const v = thrownBladeVelocity({ x: 0, y: 0, z: 1 });
  assert.ok(Math.abs(Math.hypot(v.x, v.y, v.z) - MELEE_THROW.speed) < 1e-6);
  assert.ok(v.y > 0 && v.z > 26);
  const p = thrownBladeAt({ x: 0, y: 10, z: 0, vx: 0, vy: 0, vz: 20 }, 1, { x: 0, y: 0, z: 0 });
  assert.ok(Math.abs(p.z - 20) < 1e-9 && Math.abs(p.y - (10 - MELEE_THROW.gravity / 2)) < 1e-9);
  assert.ok(thrownDamage('cafetero') > thrownDamage('glb:knife_tactical'));
});

test('remate: el empujón desliza algo más de un metro, y el cliente del golpeado llega al mismo sitio al reconciliar', () => {
  const map = generateMap(FLAT_TEST_MAP_SEED);
  const target = { ...TEST_FIELD_SPAWN, y: map.getGroundHeightAt(TEST_FIELD_SPAWN.x, TEST_FIELD_SPAWN.z, 200), vx: 0, vy: 0, vz: 0, onGround: true, state: PLAYER_STATE.GROUND };
  const idle = (seq) => ({ seq, moveX: 0, moveZ: 0, yaw: target.yaw, pitch: 0, buttons: 0 });
  stepPlayer(target, idle(1), SIM_DT, map, {});
  const carry = capturePredictionCarry(target);
  target.vz += MELEE_PROFILES.blade.knockback;
  // Lo que viaja en la instantánea tras el empuje, confirmado el paso 1
  const { x, y, z, vx, vy, vz, yaw, state, moveMode } = target;
  const snap = { x, y, z, vx, vy, vz, yaw, pitch: 0, onGround: true, state, moveMode, lastSeq: 1 };
  const steps = [];
  for (let s = 2; s < 62; s++) {
    steps.push(idle(s));
    stepPlayer(target, idle(s), SIM_DT, map, {});
  }
  const moved = target.z - z;
  assert.ok(moved > 0.8 && moved < 1.8, `se desplazó ${moved.toFixed(2)} m`);
  assert.ok(Math.hypot(target.vx, target.vz) < 0.05, 'y queda quieto');
  const probe = resimulateFromServer({}, snap, carry, { ...snap, equipped: 'fists' }, steps, map, {});
  assert.ok(Math.hypot(probe.x - target.x, probe.z - target.z) < 0.02, 'misma posición que el servidor');
});
