// Fase 1 de docs/DISENO_BALISTICA_Y_ARMAS.md: desenfunde, machete contra puertas y blindados, M2 contra los muros de las
// casas destructibles y crucero del RPG-7. (Zonas y chaleco: hitbox.test.js y armor.test.js.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../shared/config.js';
import { ROCKET_FLIGHT, rocketSpeedAt } from '../shared/heavyFlight.js';

test('desenfunde: cada arma tarda en salir, las pesadas más', () => {
  assert.equal(WEAPONS.pistol.drawMs, 260);
  assert.equal(WEAPONS.fists.drawMs, 240);
  assert.equal(WEAPONS.hmg_m2.drawMs, 950);
  assert.ok(WEAPONS.rocket_launcher.drawMs >= 850);
  assert.ok(WEAPONS.sniper.drawMs > WEAPONS.rifle.drawMs && WEAPONS.rifle.drawMs > WEAPONS.pistol.drawMs);
});

test('machete: 45 de daño a las puertas y nada a un tanque', () => {
  assert.equal(WEAPONS.fists.doorDamage, 45);
  assert.equal(WEAPONS.fists.armoredImmune, true);
  assert.equal(WEAPONS.fists.damage, 38);
});

test('RPG-7: crucero a 92 m/s', () => {
  assert.equal(ROCKET_FLIGHT.rocket.maxSpeed, 92);
  assert.equal(rocketSpeedAt(ROCKET_FLIGHT.rocket, 5), 92);
});
