// test/packCasing.test.js
// Vainas sincronizadas con los packs animados de primera persona (client/js/player/packCasing.js): la escopeta suelta el
// cartucho al bombear, el francotirador al echar atrás el cerrojo, la pistola cuando acaba la vaina que anima su propio
// clip (sin dos vainas a la vez) y el revólver deja caer los casquillos cuando el extractor los empuja.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PACK_EJECT, PACK_NO_CASING, packCasingDelay, packCasingDropProgress, packFireSpeed } from '../client/js/player/packCasing.js';
import { packFire, packEquip, createPackState, reloadPhases } from '../client/js/player/fpPackState.js';
import { planReload } from '../shared/reloadPlan.js';
import { WEAPONS } from '../shared/config.js';

/** Duraciones de los clips (s) de los packs de DJMaesen. */
const SHOTGUN = { draw: 0.7, idle: 1, fire: 0.867, reload: 1.533, holster: 0.333, reload_start: 0.266, reload_insert: 1.067, reload_end: 0.2, reload_pump: 0.634 };
const SNIPER = { draw: 1.7, idle: 1, fire: 2, reload: 1.5, reload_empty: 3.133, holster: 0.3 };
const PISTOL = { draw: 1.6, idle: 1, fire: 0.4, reload: 2.367, reload_empty: 2.7, holster: 0.333 };
const REVOLVER = { draw: 1.2, idle: 1, fire: 0.467, reload: 6.933, holster: 0.4, reload_insert: 0.766, reload_open: 1.2, reload_close: 1.133 };

test('vainas: la velocidad del clip de disparo es la de fpPackState.packFire', () => {
  for (const [clips, cycle] of [[SHOTGUN, 0.78], [SNIPER, 1.15], [PISTOL, 0]]) {
    const s = createPackState();
    packEquip(s, 'x', { ...clips, draw: 0 });
    packFire(s, clips, cycle);
    assert.ok(Math.abs(packFireSpeed(clips, cycle) - s.speed) < 1e-12);
  }
});

test('vainas: escopeta y francotirador las sueltan al bombear / al echar atrás el cerrojo del clip acelerado', () => {
  const sg = packCasingDelay('shotgun', SHOTGUN, WEAPONS.shotgun.fireRateMs / 1000);
  // Corredera atrás entre 0.433 y 0.499 s del clip, que va ×(0.867 / 0.78)
  assert.ok(Math.abs(sg - PACK_EJECT.shotgun.at / (0.867 / 0.78)) < 1e-9, String(sg));
  assert.ok(sg > 0.39 && sg < 0.45, `escopeta ${sg}`);
  const snRate = WEAPONS.sniper.fireRateMs / 1000;
  const sn = packCasingDelay('sniper', SNIPER, snRate);
  // Cerrojo atrás entre 1.0 y 1.1 s del clip, que va ×(2 / cadencia)
  assert.ok(sn > 1.0 / (2 / snRate) && sn < 1.1 / (2 / snRate) + 1e-9, `francotirador ${sn}`);
  // Antes del siguiente tiro
  assert.ok(sg < WEAPONS.shotgun.fireRateMs / 1000 && sn < WEAPONS.sniper.fireRateMs / 1000);
});

test('vainas: la pistola espera a que acabe la vaina animada del pack (0.13-0.23 s) y no se dobla', () => {
  const d = packCasingDelay('pistol', PISTOL, 0);
  assert.ok(d >= 0.22 && d <= 0.25, String(d));
});

test('vainas: sin pack o en una ranura sin instante medido, null (la demora de siempre)', () => {
  assert.equal(packCasingDelay('smg', { fire: 0.233 }, 0), null);
  assert.equal(packCasingDelay('shotgun', { idle: 1 }, 0.78), null, 'pack sin clip de disparo');
  assert.equal(packCasingDelay('lmg_m60', null, 0), null);
});

test('revólver: los casquillos caen con el extractor de reload_open, no a 0.36 de la recarga', () => {
  for (const mag of [0, 3, 5]) {
    const plan = planReload('revolver', mag, 6 - mag);
    const phases = reloadPhases(plan, REVOLVER, 'revolver');
    const p = packCasingDropProgress('revolver', phases, REVOLVER);
    assert.equal(phases[0].clip, 'reload_open');
    // Extractor entre 0.54 y 0.75 s del clip de abrir (1.2 s), en el tramo de abrir que los contiene (el clip de abrir
    // puede ir en varios tramos, sin sus esperas quietas: PACK_TIMING.revolver.open)
    const open = phases.find((ph) => ph.clip === 'reload_open' && ph.t0 <= 0.54 && ph.t1 >= 0.75);
    assert.ok(open, 'un tramo de abrir con el extractor');
    const at = (t) => open.from + (open.to - open.from) * ((t - open.t0) / (open.t1 - open.t0));
    const lo = at(0.54);
    const hi = at(0.75);
    assert.ok(p > lo && p < hi, `mag ${mag}: ${p} fuera de [${lo}, ${hi}]`);
    assert.ok(p < 0.36);
  }
  assert.equal(packCasingDropProgress('revolver', null, REVOLVER), null, 'sin fases (sin pack)');
  assert.equal(packCasingDropProgress('pistol', [], PISTOL), null);
});

test('vainas: si el pack no llegó a reproducir el disparo (aún sacando el arma), sin vaina (-1)', () => {
  assert.equal(packCasingDelay('shotgun', SHOTGUN, 0.78, false), PACK_NO_CASING);
  assert.equal(packCasingDelay('pistol', PISTOL, 0, false), PACK_NO_CASING);
  assert.ok(PACK_NO_CASING < 0);
  // Ranura sin instante medido: lo de siempre aunque no haya clip
  assert.equal(packCasingDelay('smg', { fire: 0.233 }, 0, false), null);
});
