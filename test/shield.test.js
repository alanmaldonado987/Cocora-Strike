// test/shield.test.js
// Escudo antidisturbios (shared/shield.js): qué cubre según el arma, qué para, el daño en la partida, el botín, la
// caja al morir y los bots que sacan la pistola para usarlo.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PLAYER_STATE } from '../shared/config.js';
import { shieldRaisedWith, shieldCovers, shieldStopsSource, shieldPoseOf, absorbWithShield } from '../shared/shield.js';

test('escudo: levantado con pistola, revólver o machete; a la espalda con lo demás', () => {
  for (const w of ['pistol', 'revolver', 'fists', 'melee']) assert.equal(shieldRaisedWith(w), true, w);
  for (const w of ['assault_rifle', 'sniper', 'shotgun', 'rocket_launcher', 'throwable']) assert.equal(shieldRaisedWith(w), false, w);
});

test('escudo: cubre lo de delante levantado y lo de atrás a la espalda', () => {
  // Mira a +Z (yaw 0)
  const p = { x: 0, z: 0, yaw: 0, equipped: 'pistol' };
  assert.equal(shieldCovers(p, 0, 10), true, 'de frente');
  assert.equal(shieldCovers(p, 5, 10), true, 'de frente algo ladeado');
  assert.equal(shieldCovers(p, 10, 0), false, 'de lado');
  assert.equal(shieldCovers(p, 0, -10), false, 'por detrás');
  p.equipped = 'assault_rifle';
  assert.equal(shieldCovers(p, 0, 10), false, 'de frente con fusil');
  assert.equal(shieldCovers(p, 0, -10), true, 'por detrás con fusil');
  // Girado: mira a +X
  const q = { x: 0, z: 0, yaw: Math.PI / 2, equipped: 'pistol' };
  assert.equal(shieldCovers(q, 10, 0), true);
  assert.equal(shieldCovers(q, 0, 10), false);
});

test('escudo: dónde va en cada estado (lo que se ve y lo que cubre)', () => {
  const g = { equipped: 'pistol', state: PLAYER_STATE.GROUND };
  assert.equal(shieldPoseOf(g), 'front');
  assert.equal(shieldPoseOf({ ...g, equipped: 'sniper' }), 'back');
  // La izquierda ocupada o en el suelo: a la espalda también con la pistola
  for (const k of ['prone', 'swimming', 'healing', 'reviving', 'emote', 'drone']) assert.equal(shieldPoseOf({ ...g, [k]: true }), 'back', k);
  // Sentado en un vehículo, cayendo o en paracaídas no se lleva puesto: no cubre por ningún lado
  for (const state of [PLAYER_STATE.VEHICLE, PLAYER_STATE.SKYDIVING, PLAYER_STATE.PARACHUTING, PLAYER_STATE.PLANE]) assert.equal(shieldPoseOf({ ...g, state }), 'none', state);
  const p = { x: 0, z: 0, yaw: 0, equipped: 'pistol' };
  assert.equal(shieldCovers(p, 0, -10, 'back'), true);
  assert.equal(shieldCovers(p, 0, 10, 'back'), false);
  assert.equal(shieldCovers(p, 0, 10, 'none') || shieldCovers(p, 0, -10, 'none'), false);
});

test('escudo: para balas y machetazos, no explosiones, fuego, atropellos ni animales', () => {
  for (const s of ['pistol', 'assault_rifle', 'sniper', 'fists']) assert.equal(shieldStopsSource(s), true, s);
  for (const s of ['explosion', 'fire', 'runover', 'vehicle', 'storm', 'fall', 'bear', 'rocket_launcher']) {
    assert.equal(shieldStopsSource(s), false, s);
  }
  assert.deepEqual(absorbWithShield(100, 30, true), { shield: 70, damage: 0, absorbed: 30, broke: false });
  assert.deepEqual(absorbWithShield(20, 30, true), { shield: 0, damage: 10, absorbed: 20, broke: true });
  assert.deepEqual(absorbWithShield(100, 30, false), { shield: 100, damage: 30, absorbed: 0, broke: false });
});

test('escudo en el cliente: cuerpo, primera persona, HUD y modelo del suelo', () => {
  const read = (f) => fs.readFileSync(new URL(`../client/js/${f}`, import.meta.url), 'utf8');
  assert.match(read('net/network.js'), /syncShieldProp\(entry\.avatar/);
  assert.match(read('player/controller.js'), /shield: this\.shield > 0 && shieldPoseFor\(sh\) === 'front'/);
  assert.match(read('player/viewmodel.js'), /this\.solveShieldView\(info\)/);
  assert.match(read('ui/hud.js'), /shieldPoseFor\(/);
  assert.match(read('world/loot.js'), /type === 'shield'/);
  assert.match(fs.readFileSync(new URL('../client/index.html', import.meta.url), 'utf8'), /id="shield-bar"/);
});
