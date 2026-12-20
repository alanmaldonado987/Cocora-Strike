// Fase 4 de docs/DISENO_BALISTICA_Y_ARMAS.md: bloom del fuego sostenido, dispersión de cadera de fusiles y
// ametralladoras, patrón circular de la escopeta (y su cierre al apuntar) y retroceso cuerpo a tierra y en movimiento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shotSpread, bloomAfterShot, decayBloom, pelletOffset, BLOOM_DECAY_S, PELLET_INNER } from '../shared/spread.js';
import { computeRecoilKick, RECOIL_PRONE_MULT, RECOIL_MOVE_MULT } from '../shared/recoil.js';
import { WEAPONS, RECOIL_PATTERNS } from '../shared/config.js';

test('bloom: la ráfaga abre el cono hasta un tope y se recupera al soltar', () => {
  const dt = WEAPONS.assault_rifle.fireRateMs / 1000;
  let b = 0;
  const seq = [];
  for (let i = 0; i < 40; i++) {
    b = bloomAfterShot('assault_rifle', b, dt);
    seq.push(b);
  }
  assert.ok(seq[1] > seq[0] && seq[5] > seq[1], 'crece con cada disparo');
  assert.ok(seq[39] <= 0.026 + 1e-9, 'tiene tope');
  const still = shotSpread('assault_rifle', WEAPONS.assault_rifle, {});
  assert.ok(shotSpread('assault_rifle', WEAPONS.assault_rifle, { bloom: b }) > still * 1.5, 'una ráfaga larga de cadera se abre');
  assert.ok(Math.abs(decayBloom(b, BLOOM_DECAY_S) - b / Math.E) < 1e-9, 'recuperación exponencial');
  assert.ok(decayBloom(b, BLOOM_DECAY_S * 4) < b * 0.02, 'en ~1 s vuelve casi a cero');
  assert.equal(bloomAfterShot('sniper', 0.02, 0), 0, 'el francotirador no acumula');
  assert.equal(bloomAfterShot('shotgun', 0.02, 0), 0);
  // Apuntando pesa menos
  const hip = shotSpread('assault_rifle', WEAPONS.assault_rifle, { bloom: b }) - still;
  const adsStill = shotSpread('assault_rifle', WEAPONS.assault_rifle, { ads: true });
  const ads = shotSpread('assault_rifle', WEAPONS.assault_rifle, { ads: true, bloom: b }) - adsStill;
  assert.ok(ads < hip * 0.5);
});

test('cadera: el M4, el AK y la M60 ya no son un láser a 25 m', () => {
  const at = (w, s = {}) => shotSpread(w, WEAPONS[w], s);
  // Media desviación (rad) × 25 m: más de un palmo
  assert.ok(at('assault_rifle') / 2 * 25 > 0.3, `M4 ${(at('assault_rifle') / 2 * 25).toFixed(2)} m`);
  assert.ok(at('rifle') > at('assault_rifle') && at('lmg_m60') > at('rifle'), 'M4 < AK < M60');
  assert.ok(Math.abs(at('assault_rifle') - at('assault_rifle', { ads: true }) - (WEAPONS.assault_rifle.spread * 0.65 + 0.018)) < 1e-9, '+0,018 de cadera en el M4');
  assert.ok(at('assault_rifle', { ads: true }) < at('assault_rifle') / 3, 'apuntando, preciso');
});

test('escopeta: 9 perdigones en patrón circular, 2 dentro y 7 fuera, sin huecos en el centro', () => {
  const out = { u: 0, v: 0 };
  const cone = 0.1;
  const radii = [];
  const angles = [];
  for (let i = 0; i < 9; i++) {
    pelletOffset(i, 9, cone, 0, 0, 0, out);
    radii.push(Math.hypot(out.u, out.v));
    angles.push(Math.atan2(out.v, out.u));
  }
  assert.equal(PELLET_INNER, 2);
  assert.ok(radii.slice(0, 2).every((r) => r < cone * 0.3), 'anillo interior cerca del centro');
  assert.ok(radii.slice(2).every((r) => r > cone * 0.5 && r < cone * 0.75), 'anillo exterior');
  // Los 7 de fuera, repartidos a 360°/7
  const outer = angles.slice(2).map((a) => (a + Math.PI * 2) % (Math.PI * 2)).sort((a, b) => a - b);
  for (let i = 1; i < outer.length; i++) assert.ok(Math.abs(outer[i] - outer[i - 1] - (Math.PI * 2) / 7) < 1e-9);
  // Con el juego al máximo sigue sin salirse del cono
  for (let i = 0; i < 9; i++) {
    pelletOffset(i, 9, cone, 1.3, 1, 1, out);
    assert.ok(Math.hypot(out.u, out.v) <= cone * 0.6 * 1.15 + 1e-12);
  }
  // Apuntando se cierra
  const hip = shotSpread('shotgun', WEAPONS.shotgun, {});
  const ads = shotSpread('shotgun', WEAPONS.shotgun, { ads: true });
  assert.ok(ads < hip * 0.5);
  assert.equal(WEAPONS.shotgun.pellets, 9);
});

test('retroceso: cuerpo a tierra mejor que agachado, con bípode aún más; moviéndose, peor', () => {
  const out = { pitch: 0, yaw: 0 };
  const kick = (w, crouch, prone, moving) => computeRecoilKick(RECOIL_PATTERNS[w], 3, false, crouch, 0, out, prone, moving).pitch;
  for (const w of ['assault_rifle', 'rifle', 'lmg_m60', 'sniper', 'smg']) {
    const stand = kick(w, false, false, false);
    const crouch = kick(w, true, false, false);
    const prone = kick(w, false, true, false);
    assert.ok(prone < crouch && crouch < stand, w);
    assert.ok(Math.abs(kick(w, false, false, true) - stand * RECOIL_MOVE_MULT) < 1e-12, `${w}: ×1,22 moviéndose`);
  }
  assert.ok(Math.abs(kick('assault_rifle', false, true, false) / kick('assault_rifle', false, false, false) - RECOIL_PRONE_MULT) < 1e-12, 'fusil 0,52');
  assert.ok(Math.abs(kick('lmg_m60', false, true, false) / kick('lmg_m60', false, false, false) - 0.38) < 1e-12, 'M60 con bípode 0,38');
  assert.ok(Math.abs(kick('sniper', false, true, false) / kick('sniper', false, false, false) - 0.38) < 1e-12, 'francotirador con bípode 0,38');
  // Sin los parámetros nuevos, como antes
  assert.equal(computeRecoilKick(RECOIL_PATTERNS.rifle, 3, false, true, 0, out).pitch, kick('rifle', true, false, false));
});
