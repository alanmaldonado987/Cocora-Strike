import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lootContents } from './helpers/lootContents.js';
import { ARMOR_MAX, absorbWithArmor, isBulletSource } from '../shared/armor.js';
import { LOOT_TYPES } from '../shared/config.js';
import { DEFAULT_TEAM_CONFIG } from '../shared/teamMode.js';
import { GameRoom } from '../server/gameRoom.js';

function createFakeIo() {
  const events = [];
  const io = { events, emit(name, data) { events.push({ name, data }); }, to() { return io; } };
  return io;
}

/** Sala en partida (modo equipos, sin avión ni bots) con dos jugadores en tierra. */
function playingRoom() {
  const io = createFakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.addHumanPlayer({ id: 'a', emit() {} }, 'Ana');
  room.addHumanPlayer({ id: 'b', emit() {} }, 'Beto');
  room.setPlayerTeam('a', 'A');
  room.setPlayerTeam('b', 'B');
  room.setTeamConfig({ ...DEFAULT_TEAM_CONFIG, fillBots: false, planeDrop: false });
  room.startGame({ teams: true });
  return { io, room, a: room.players.get('a'), b: room.players.get('b') };
}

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

test('blindaje: el chaleco del suelo lo sube a 100 y protege el cuerpo en partida', () => {
  assert.equal(LOOT_TYPES.armor.autoPickup, true);
  const { io, room, a, b } = playingRoom();
  assert.equal(b.armor, 0, 'se empieza sin blindaje');

  const vest = room.createLootItem('armor', b.x, b.y, b.z);
  assert.equal(room.applyLootToPlayer(b, vest), true);
  assert.equal(b.armor, ARMOR_MAX);
  assert.ok(!room.loot.has(vest.id));
  const extra = room.createLootItem('armor', b.x, b.y, b.z);
  assert.equal(room.applyLootToPlayer(b, extra), false, 'con el blindaje lleno el chaleco se queda en el suelo');

  // M4 (armorPen 0,38): de 40, 25 los para el chaleco y 15 lo atraviesan
  room.damagePlayer(b, 40, a, 'assault_rifle', false, null, null, 'chest');
  assert.equal(b.hp, 85, 'la bala al pecho la frena casi toda el blindaje');
  assert.equal(b.armor, 75);
  const hit = io.events.filter((e) => e.name === 'player_damaged').at(-1).data;
  assert.equal(hit.armorDamage, 25);
  assert.equal(hit.armor, 75);

  room.damagePlayer(b, 25, a, 'assault_rifle', true, null, null, 'head');
  assert.equal(b.hp, 60, 'el tiro a la cabeza va directo a la salud');
  assert.equal(b.armor, 75);

  room.damagePlayer(b, 10, a, 'assault_rifle', false, null, null, 'leg');
  assert.equal(b.hp, 50, 'la pierna no la cubre');
  assert.equal(b.armor, 75);

  room.damagePlayer(b, 10, a, 'explosion', false);
  assert.equal(b.hp, 40, 'la explosión no la cubre');

  b.armor = 20;
  room.damagePlayer(b, 60, a, 'rifle', false, null, null, 'chest');
  assert.equal(b.armor, 0);
  assert.equal(b.hp, 0, 'lo que el blindaje no alcanza a frenar pasa a la salud');
});

test('blindaje: hay chalecos repartidos por el mapa y le llega a su dueño (no a toda la sala)', () => {
  const { room, b } = playingRoom();
  const vests = lootContents(room).filter((it) => it.type === 'armor');
  assert.ok(vests.length >= 25, `muchos chalecos en el mapa (${vests.length})`);
  b.armor = 55;
  assert.equal(room.serializePlayers().b.armor, undefined, 'no va en el tick común');
  assert.equal(room.nearStateOf(b)[b.id][2], 55, 'va con la vida, a quien lo ve de cerca');
});

test('botín: cambia de sitio entre partidas (no sale de la semilla del mapa)', () => {
  const { room } = playingRoom();
  const where = () => new Set(lootContents(room).map((it) => `${it.type}|${it.variant}@${it.x.toFixed(1)},${it.z.toFixed(1)}`));
  room.spawnInitialLoot();
  const first = where();
  room.spawnInitialLoot();
  const second = where();
  const same = [...first].filter((k) => second.has(k)).length;
  assert.ok(same < first.size * 0.5, `la mayoría del botín cambia (${same} de ${first.size} repetidos)`);
  assert.ok(lootContents(room).length > 200, `sigue habiendo mucho botín (${lootContents(room).length} objetos)`);
});
