import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absorbWithArmor, isBulletSource } from '../shared/armor.js';

test('blindaje: solo las balas al cuerpo lo gastan', () => {
  assert.ok(isBulletSource('assault_rifle'));
  assert.ok(isBulletSource('pistol'));
  assert.ok(!isBulletSource('fists'), 'el machete no es bala');
  assert.ok(!isBulletSource('rocket_launcher'), 'el cohete es explosivo');
  assert.ok(!isBulletSource('explosion'));
  assert.ok(!isBulletSource('storm'));

  // AK (armorPen 0,46): el 46 % atraviesa el chaleco, el 54 % lo gasta
  assert.deepEqual(absorbWithArmor(100, 30, 'rifle', false), { armor: 84, damage: 14, absorbed: 16 });
  assert.deepEqual(absorbWithArmor(100, 30, 'rifle', false, 'stomach'), { armor: 84, damage: 14, absorbed: 16 }, 'el faldón cubre el abdomen');
  assert.deepEqual(absorbWithArmor(10, 30, 'rifle', false), { armor: 0, damage: 20, absorbed: 10 }, 'lo que sobra pasa a la salud');
  assert.deepEqual(absorbWithArmor(100, 30, 'pistol', false, 'chest'), { armor: 74, damage: 4, absorbed: 26 }, 'la 9 mm casi no lo atraviesa');
  assert.deepEqual(absorbWithArmor(100, 30, 'rifle', false, 'leg'), { armor: 100, damage: 30, absorbed: 0 }, 'las piernas no las cubre');
  assert.deepEqual(absorbWithArmor(100, 30, 'rifle', false, 'arm'), { armor: 100, damage: 30, absorbed: 0 }, 'los brazos tampoco');
  assert.deepEqual(absorbWithArmor(100, 30, 'rifle', true), { armor: 100, damage: 30, absorbed: 0 }, 'la cabeza no la cubre');
  assert.deepEqual(absorbWithArmor(100, 30, 'explosion', false), { armor: 100, damage: 30, absorbed: 0 });
  assert.deepEqual(absorbWithArmor(0, 30, 'rifle', false), { armor: 0, damage: 30, absorbed: 0 });
});
