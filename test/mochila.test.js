// Mochila (client/js/ui/backpackModel.js, backpackPanel.js): el panel con todo lo que lleva el jugador, por grupos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildBackpack, buildWheel, wheelFootnote, wheelSectorAt } from '../client/js/ui/backpackModel.js';
import { createWeaponInventory } from '../shared/weapons.js';
import { DRINK_IDS } from '../shared/drinks.js';
import { KEY_ACTIONS } from '../client/js/core/settings.js';

function player(over = {}) {
  return {
    weapons: createWeaponInventory(),
    weaponSkins: {},
    equipped: 'fists',
    reserveAmmo: 0,
    throwables: {},
    medkits: 0,
    bandages: 1,
    drinks: [],
    drinkSel: '',
    armor: 0,
    shield: 0,
    sights: {},
    suppressorOwned: false,
    ...over
  };
}
const group = (groups, id) => groups.find((g) => g.id === id).items;
const item = (groups, gid, id) => group(groups, gid).find((i) => i.id === id);

test('recién caído: cuatro grupos, el arma blanca en la mano y lo que falta, apagado', () => {
  const g = buildBackpack(player());
  assert.deepEqual(g.map((x) => x.id), ['weapons', 'throwables', 'heal', 'gear']);
  const fists = item(g, 'weapons', 'fists');
  assert.equal(fists.active, true);
  assert.deepEqual(fists.action, { type: 'weapon', id: 'fists' });
  assert.equal(item(g, 'weapons', 'ammo').empty, true);
  assert.equal(group(g, 'throwables')[0].empty, true, 'sin arrojadizas: una línea apagada');
  assert.equal(item(g, 'heal', 'medkit').empty, true);
  assert.equal(item(g, 'heal', 'bandage').empty, false);
  for (const id of DRINK_IDS) assert.equal(item(g, 'heal', id).empty, true, `${id}: no la lleva`);
  assert.equal(item(g, 'gear', 'armor').empty, true);
  assert.equal(item(g, 'gear', 'drone_atlas').empty, true);
  // Nada se sale del formato que dibuja el panel
  for (const grp of g) for (const it of grp.items) assert.ok(it.id && it.icon && it.label, JSON.stringify(it));
});

test('con equipo: armas con su munición, arrojadiza y bebida elegidas, drones y accesorios', () => {
  const p = player({ reserveAmmo: 90, equipped: 'rifle', medkits: 2, armor: 60.2, drinks: ['chicha', 'lulada'], drinkSel: 'lulada' });
  p.weapons.rifle.unlocked = true;
  p.weapons.rifle.mag = 30;
  p.weapons.pistol.unlocked = true;
  p.weapons.pistol.mag = 12;
  p.throwables = { 'v2:molotov': 1, 'v2:granada-fragmentacion': 2, 'v2:granada-humo': 0 };
  p.weaponSkins = { throwable: 'v2:molotov' };
  p.sights = { red_dot: true, iron: true };
  p.suppressorOwned = true;
  const g = buildBackpack(p, { items: { atlas: 1, halcon: 0 }, active: { halcon: 'd7' } });

  const rifle = item(g, 'weapons', 'rifle');
  assert.equal(rifle.active, true);
  assert.equal(rifle.count, '30 / 90');
  assert.equal(item(g, 'weapons', 'pistol').count, '12 / 90');
  assert.equal(item(g, 'weapons', 'fists').active, false);
  assert.equal(item(g, 'weapons', 'shotgun'), undefined, 'el arma que no lleva no sale');

  const bombs = group(g, 'throwables');
  assert.deepEqual(bombs.map((b) => b.id), ['v2:granada-fragmentacion', 'v2:molotov'], 'solo las que lleva');
  assert.equal(item(g, 'throwables', 'v2:molotov').active, true);
  assert.equal(item(g, 'throwables', 'v2:molotov').icon, 'flame');
  assert.equal(item(g, 'throwables', 'v2:granada-fragmentacion').count, '2 / 4');

  assert.equal(item(g, 'heal', 'medkit').count, '2');
  assert.equal(item(g, 'heal', 'lulada').active, true, 'la elegida con la tecla 6');
  assert.equal(item(g, 'heal', 'chicha').active, false);
  assert.equal(item(g, 'heal', 'chicha').empty, false);
  assert.equal(item(g, 'heal', 'aguapanela').empty, true);
  assert.deepEqual(item(g, 'heal', 'chicha').action, { type: 'drink', id: 'chicha' });

  assert.equal(item(g, 'gear', 'armor').count, '61 / 100');
  assert.equal(item(g, 'gear', 'drone_atlas').count, '1');
  assert.equal(item(g, 'gear', 'drone_halcon').count, 'volando');
  assert.ok(item(g, 'gear', 'sight_red_dot'));
  assert.equal(item(g, 'gear', 'sight_iron'), undefined, 'la mira de hierro no es un accesorio');
  assert.ok(item(g, 'gear', 'suppressor'));
});

test('bebida elegida que ya se tomó: la elegida pasa a la primera que quede', () => {
  const g = buildBackpack(player({ drinks: ['chicha'], drinkSel: 'lulada' }));
  assert.equal(item(g, 'heal', 'chicha').active, true);
});

test('tecla y conexiones: I abre la mochila y no deja abrir el menú de pausa', () => {
  assert.equal(KEY_ACTIONS.find((a) => a.id === 'backpack')?.code, 'KeyI');
  const main = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');
  assert.match(main, /mapKey\(e\.code\) !== 'KeyI'/);
  assert.match(main, /!backpackPanel\.isOpen\(\) && !devConsole\.isOpen\(\)[^\n]*gameMenu\.open\(\)/, 'soltar el ratón con la mochila abierta no abre la pausa');
  const panel = fs.readFileSync(new URL('../client/js/ui/backpackPanel.js', import.meta.url), 'utf8');
  assert.match(panel, /wheelSectorAt\(dx, dy, sectors\.length/, 'el ratón apunta por dirección');
  assert.match(panel, /if \(k === sel\) confirm\(\);/, 'el mismo número otra vez usa lo apuntado');
  assert.match(panel, /'wheel'/, 'la rueda del ratón cambia de opción');
});

test('rueda: ocho sectores con número, lo que se lleva y qué hace cada cosa', () => {
  const empty = buildWheel(player());
  assert.deepEqual(empty.map((s) => s.key), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(empty.map((s) => s.id), ['melee', 'oneHand', 'primaryA', 'primaryB', 'throwables', 'heal', 'drinks', 'drones']);
  const by = (w, id) => w.find((s) => s.id === id);
  assert.equal(by(empty, 'melee').options.length, 1);
  assert.match(by(empty, 'melee').options[0].detail, /38 de daño por golpe/);
  for (const id of ['oneHand', 'primaryA', 'primaryB', 'throwables', 'drinks', 'drones']) {
    assert.equal(by(empty, id).options.length, 0, id);
    assert.ok(by(empty, id).emptyText, `${id}: dice que está vacío`);
  }
  assert.deepEqual(by(empty, 'heal').options.map((o) => o.id), ['bandage'], 'solo la venda con que se empieza');

  const p = player({ reserveAmmo: 90, equipped: 'rifle', medkits: 2, bandages: 3, armor: 60, drinks: ['chicha', 'lulada'], drinkSel: 'lulada', primaries: ['shotgun', 'rifle'] });
  for (const id of ['rifle', 'shotgun', 'pistol']) p.weapons[id].unlocked = true;
  p.weapons.rifle.mag = 30;
  p.throwables = { 'v2:molotov': 1, 'v2:granada-fragmentacion': 2, 'v2:granada-aturdidora': 1, 'v2:granada-humo': 1 };
  p.weaponSkins = { throwable: 'v2:molotov' };
  p.sights = { red_dot: true };
  const w = buildWheel(p, { items: { atlas: 1 }, active: { halcon: 'd1' } });

  assert.deepEqual(by(w, 'oneHand').options.map((o) => o.id), ['pistol']);
  assert.match(by(w, 'oneHand').options[0].detail, /27 de daño por bala · cabeza ×1,85 · cargador de 15/);
  // Las dos principales, cada una en su sector y en el orden en que se recogieron
  assert.deepEqual(by(w, 'primaryA').options.map((o) => o.id), ['shotgun']);
  assert.deepEqual(by(w, 'primaryB').options.map((o) => o.id), ['rifle']);
  assert.match(by(w, 'primaryA').options[0].detail, /perdigones de/);
  assert.equal(by(w, 'primaryB').options[0].count, '30 / 90');

  const bombs = by(w, 'throwables');
  assert.equal(bombs.options.length, 4);
  assert.equal(bombs.options[bombs.index].id, 'v2:molotov', 'abre en la elegida');
  const detail = (id) => bombs.options.find((o) => o.id === id).detail;
  assert.match(detail('v2:granada-fragmentacion'), /Explota a los 3 s: hasta 110 de daño en 6,5 m/);
  assert.match(detail('v2:granada-aturdidora'), /Aturde 3,2 s/);
  assert.match(detail('v2:granada-humo'), /Humo de 7,5 m durante 16 s/);
  assert.match(detail('v2:molotov'), /14 de daño por segundo durante 7 s/);

  const heal = by(w, 'heal');
  assert.deepEqual(heal.options.map((o) => o.id), ['medkit', 'bandage']);
  assert.match(heal.options[0].detail, /Cura 50 de vida en 4 s/);
  assert.match(heal.options[1].detail, /Cura 20 de vida en 3 s/);
  assert.deepEqual(heal.options[0].action, { type: 'heal', id: 'medkit' });

  const drinks = by(w, 'drinks');
  assert.equal(drinks.options[drinks.index].id, 'lulada', 'abre en la elegida con la tecla 6');
  assert.match(drinks.options.find((o) => o.id === 'chicha').detail, /Recibes 35 % menos daño durante 15 s/);
  assert.match(drinks.options.find((o) => o.id === 'lulada').detail, /Cura 5 de vida por segundo durante 12 s/);

  const drones = by(w, 'drones');
  assert.deepEqual(drones.options.map((o) => [o.id, o.count]), [['atlas', '1'], ['halcon', 'volando']]);
  assert.deepEqual(drones.options[0].action, { type: 'drone', id: 'atlas' });
  for (const s of w) for (const o of s.options) assert.ok(o.label && o.detail && o.use && o.action, `${s.id}/${o.id}`);

  assert.equal(wheelFootnote(p), 'Munición de reserva 90 · Chaleco 60 / 100 · Miras: Punto rojo');
});

test('rueda: el ratón apunta por dirección (1 arriba, en el sentido del reloj) y el centro no apunta', () => {
  assert.equal(wheelSectorAt(0, -100, 8, 40), 0, 'arriba');
  assert.equal(wheelSectorAt(100, -100, 8, 40), 1, 'arriba a la derecha');
  assert.equal(wheelSectorAt(100, 0, 8, 40), 2, 'derecha');
  assert.equal(wheelSectorAt(0, 100, 8, 40), 4, 'abajo');
  assert.equal(wheelSectorAt(-100, 0, 8, 40), 6, 'izquierda');
  assert.equal(wheelSectorAt(-100, -100, 8, 40), 7, 'arriba a la izquierda');
  assert.equal(wheelSectorAt(-5, -100, 8, 40), 0, 'un poco a la izquierda de arriba sigue siendo el 1');
  assert.equal(wheelSectorAt(10, 10, 8, 40), -1, 'dentro del centro');
});
