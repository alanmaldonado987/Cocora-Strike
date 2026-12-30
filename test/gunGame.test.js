// Modo Carrera de armas (shared/gunGameMode.js y rust/cocora-sala/src/carrera.rs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUN_GAME_WEAPON_IDS, buildGunGameOrder, gunGameWeaponAt, isGunGameWinningKill, gunGameStandings } from '../shared/gunGameMode.js';

test('carrera de armas: el orden tiene todas las armas menos el Javelin, sin repetir, y el machete al final', () => {
  let s = 1;
  const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const order = buildGunGameOrder(rng);
  assert.ok(!order.includes('javelin'));
  assert.ok(!order.includes('hmg_m2'), 'la M2 solo dispara emplazada');
  assert.equal(order.at(-1), 'fists');
  assert.equal(order.length, GUN_GAME_WEAPON_IDS.length + 1);
  assert.equal(new Set(order).size, order.length);
  for (const id of ['pistol', 'assault_rifle', 'sniper', 'rocket_launcher', 'lmg_m60', 'heavy_sniper', 'sawed_off']) {
    assert.ok(order.includes(id), id);
  }
  const other = buildGunGameOrder(() => 0.5);
  assert.notDeepEqual(order, other, 'otro azar, otro orden');
  assert.equal(gunGameWeaponAt(order, 99), 'fists');
  assert.equal(gunGameWeaponAt(order, -1), order[0]);
});

test('carrera de armas: solo gana una baja con el machete en el último nivel', () => {
  const order = ['pistol', 'smg', 'fists'];
  assert.equal(isGunGameWinningKill(order, 2, 'fists'), true);
  assert.equal(isGunGameWinningKill(order, 2, 'explosion'), false);
  assert.equal(isGunGameWinningKill(order, 1, 'fists'), false);
});

test('carrera de armas: clasificación por nivel, bajas y menos muertes', () => {
  const rows = [
    { id: 'a', level: 3, kills: 3, deaths: 5 },
    { id: 'b', level: 5, kills: 5, deaths: 9 },
    { id: 'c', level: 3, kills: 4, deaths: 1 },
    { id: 'd', level: 3, kills: 4, deaths: 0 }
  ];
  assert.deepEqual(gunGameStandings(rows).map((r) => r.id), ['b', 'd', 'c', 'a']);
});

test('carrera de armas: arriba se ve el arma que llevas y la siguiente; en el machete, que una baja gana', async () => {
  const { gunGameLadderText } = await import('../client/js/ui/gunGameText.js');
  const order = ['pistol', 'smg', 'fists'];
  assert.deepEqual(gunGameLadderText(order, 0), {
    level: 0,
    total: 3,
    step: '1 / 3',
    currentId: 'pistol',
    current: 'Pistola Makarov PM',
    nextId: 'smg',
    next: 'Subfusil HK MP5',
    final: false
  });
  assert.equal(gunGameLadderText(order, 1).next, 'Machete');
  const last = gunGameLadderText(order, 2);
  assert.equal(last.current, 'Machete');
  assert.equal(last.final, true);
  assert.equal(last.nextId, null, 'tras el machete no hay arma: se gana');
  assert.match(last.next, /ganas/);
  assert.equal(gunGameLadderText(order, 9).step, '3 / 3', 'pasado el último, el último');
  assert.equal(gunGameLadderText([], 0), null, 'sin orden (otro modo): nada');
});
