// Fase 1 de docs/DISENO_BALISTICA_Y_ARMAS.md: desenfunde, machete contra puertas y blindados, M2 contra los muros de las
// casas destructibles y crucero del RPG-7. (Zonas y chaleco: hitbox.test.js y armor.test.js.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../shared/config.js';
import { ROCKET_FLIGHT, rocketSpeedAt } from '../shared/heavyFlight.js';
import { GameRoom } from '../server/gameRoom.js';

test('desenfunde: cada arma tarda en salir, las pesadas más', () => {
  assert.equal(WEAPONS.pistol.drawMs, 260);
  assert.equal(WEAPONS.fists.drawMs, 240);
  assert.equal(WEAPONS.hmg_m2.drawMs, 950);
  assert.ok(WEAPONS.rocket_launcher.drawMs >= 850);
  assert.ok(WEAPONS.sniper.drawMs > WEAPONS.rifle.drawMs && WEAPONS.rifle.drawMs > WEAPONS.pistol.drawMs);
});

test('desenfunde: el servidor marca cuándo queda lista el arma al cambiarla', () => {
  const room = new GameRoom({ emit() {}, to() { return { emit() {} }; } });
  clearInterval(room.tickInterval);
  room.addHumanPlayer({ id: 'p', emit() {} }, 'p');
  const p = room.players.get('p');
  p.weapons.pistol = { unlocked: true, mag: 12 };
  const before = Date.now();
  room.handleSwitchWeapon('p', 'pistol');
  assert.ok(p.weaponReadyAt >= before + WEAPONS.pistol.drawMs, 'sin cambio y disparo instantáneo');
  const ready = p.weaponReadyAt;
  room.handleSwitchWeapon('p', 'pistol');
  assert.equal(p.weaponReadyAt, ready, 'volver a elegir la misma no reinicia el tiempo');
});

test('machete: 45 de daño a las puertas y nada a un tanque', () => {
  assert.equal(WEAPONS.fists.doorDamage, 45);
  assert.equal(WEAPONS.fists.armoredImmune, true);
  assert.equal(WEAPONS.fists.damage, 38);
});

test('M2 .50: cada tiro erosiona el fragmento de casa y al llegar a 0 cae', () => {
  const cell = { c: 'k', hp: 30, destroyed: false };
  const house = { id: 3, cells: new Map([['k', cell]]) };
  const broken = [];
  const room = { map: { destructibleHouses: [house] }, breakHouseCells: (h, cells) => broken.push(...cells) };
  const erode = GameRoom.prototype.erodeHouseChunk;
  const at = { x: 0, y: 1, z: 0 };
  erode.call(room, { house: 3, cell: 'k' }, WEAPONS.hmg_m2.houseChunkDamage, at);
  assert.equal(cell.hp, 30 - 14);
  assert.deepEqual(broken, []);
  erode.call(room, { house: 3, cell: 'k' }, 14, at);
  erode.call(room, { house: 3, cell: 'k' }, 14, at);
  assert.deepEqual(broken, ['k'], 'se rompe al pasar de 0');
  erode.call(room, { house: 9, cell: 'x' }, 14, at); // otra casa o un fragmento que no existe: no pasa nada
  assert.equal(WEAPONS.assault_rifle.houseChunkDamage, undefined, 'las demás balas solo dejan agujeros');
});

test('RPG-7: crucero a 92 m/s', () => {
  assert.equal(ROCKET_FLIGHT.rocket.maxSpeed, 92);
  assert.equal(rocketSpeedAt(ROCKET_FLIGHT.rocket, 5), 92);
});
